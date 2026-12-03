import { z } from "zod";
import { findCountry } from "./countries";
import { GazetteerError, searchNominatim, type Candidate } from "./gazetteer";
import type { WebQuery } from "./gazetteer.functions";
import type { Json } from "@/integrations/supabase/types";

export type WebLookup = { status: "ok" | "no_match" | "error" | "rate_limited"; candidates: Candidate[]; message?: string; retryAfterSeconds?: number; cached?: boolean };
const leaseSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("cached"), response: z.custom<WebLookup>((v) => !!v && typeof v === "object" && "status" in v && "candidates" in v) }),
  z.object({ state: z.literal("acquired"), searchUrl: z.string().url() }),
  z.object({ state: z.literal("busy"), retryAfterSeconds: z.number() }),
  z.object({ state: z.literal("unconfigured") }),
]);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function hashIp(ip: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hash = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// One lookup per explicit search. The browser owns AI interpretation;
// the server only caches and throttles gazetteer calls, never models or AI keys.
export async function lookupNominatim(query: WebQuery, request: Request): Promise<WebLookup> {
  const country = findCountry(query.country);
  if (!query.locality.trim() || query.locality.length > 300 || query.country.length > 100 || (query.country && !country)) return { status: "error", candidates: [], message: "Enter a locality of up to 300 characters and a recognised country, or leave Country blank." };
  let result: WebLookup = { status: "error", candidates: [], message: "Unable to complete the Nominatim lookup; retry later." };
  try {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const salt = process.env['SUPABASE_SERVICE_ROLE_KEY'];
    if (!salt) throw new Error("Missing IP hashing secret");
    const ipHash = await hashIp(request.headers.get("cf-connecting-ip") ?? "unknown", salt);
    const key = { locality: query.reverse ? `nominatim:web:reverse:v1:${query.reverse.lat.toFixed(6)},${query.reverse.lng.toFixed(6)}` : `nominatim:web:v1:${query.locality.trim().toLowerCase()}`, country: country?.code ?? "" };
    const token = crypto.randomUUID();
    let acquired = false;
    let retry = 0;
    let cacheBody: Json | undefined;
    try {
      const { data, error } = await db.rpc("web_gazetteer_acquire", { p_locality: key.locality, p_country: key.country, p_token: token });
      if (error) throw error;
      const lease = leaseSchema.parse(data);
      if (lease.state === "cached") {
        result = { ...lease.response, cached: true, candidates: lease.response.candidates.map((c) => ({ ...c, query: query.locality })) };
      } else if (lease.state === "unconfigured") {
        result = { status: "error", candidates: [], message: "The Nominatim service is currently disabled." };
      } else if (lease.state === "busy") {
        // No polling or automatic retries: the visitor must click Find again.
        result = { status: "rate_limited", candidates: [], retryAfterSeconds: lease.retryAfterSeconds };
      } else {
        acquired = true;
        const slot = await db.rpc("georef_upstream_slot", { p_token: token });
        if (slot.error) throw slot.error;
        const waitMs = slot.data ?? 0;
        if (waitMs > 15000) {
          result = { status: "rate_limited", candidates: [], retryAfterSeconds: Math.ceil(waitMs / 1000) };
        } else {
          if (waitMs > 0) await pause(waitMs);
          const allowance = await db.rpc("georef_take_limit", { p_ip_hash: ipHash });
          if (allowance.error) throw allowance.error;
          const limit = z.object({ allowed: z.boolean(), retryAfterSeconds: z.number() }).parse(allowance.data);
          if (!limit.allowed) {
            result = { status: "rate_limited", candidates: [], retryAfterSeconds: limit.retryAfterSeconds };
          } else {
            const candidates = await searchNominatim(query.locality, country, lease.searchUrl, query.reverse);
            result = { status: candidates.length ? "ok" : "no_match", candidates, cached: false };
            cacheBody = JSON.parse(JSON.stringify(result)) as Json;
          }
        }
      }
    } catch (error) {
      if (error instanceof GazetteerError && error.retryAfterSeconds) {
        retry = error.retryAfterSeconds;
        result = { status: "rate_limited", candidates: [], retryAfterSeconds: retry };
      } else if (error instanceof GazetteerError) result = { status: "error", candidates: [], message: error.message };
      else console.error("Web gazetteer lookup unavailable");
    } finally {
      if (acquired) {
        const released = await db.rpc("georef_release", { p_token: token, p_locality: key.locality, p_country: key.country, p_retry: retry, ...(cacheBody === undefined ? {} : { p_response: cacheBody }) });
        if (released.error) result = { status: "error", candidates: [], message: "Unable to save the gazetteer result; retry later." };
      }
    }
    const logged = await db.from("georef_requests").insert({ ip_hash: ipHash, query, status: result.status });
    if (logged.error) console.error("Gazetteer request monitoring unavailable");
  } catch { console.error("Web gazetteer infrastructure unavailable"); }
  return result;
}