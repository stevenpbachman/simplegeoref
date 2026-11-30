import { z } from "zod";
import { findCountry } from "./countries";
import { fallbackQueries, GazetteerError, searchGeoNames, GEONAMES_URL, type Candidate } from "./gazetteer";
import { apiJson, apiQuerySchema, cacheKey, CORS_HEADERS, emptyResponse, resultResponse, type ApiQuery, type ApiResponse } from "./georef-api";
import type { Json } from "@/integrations/supabase/types";

const leaseSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("cached"), response: z.custom<ApiResponse & { candidates?: Candidate[] }>((v) => !!v && typeof v === "object" && "status" in v) }),
  z.object({ state: z.literal("acquired"), searchUrl: z.string().url(), username: z.string().min(1) }),
  z.object({ state: z.literal("busy"), retryAfterSeconds: z.number() }),
  z.object({ state: z.literal("unconfigured") }),
]);
const limitSchema = z.object({ allowed: z.boolean(), retryAfterSeconds: z.number() });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** SHA-256 HMAC prevents reversing small IP address spaces; raw IPs never reach storage. */
export async function hashIp(ip: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hash = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Public, read-only geocoding: only bounded system cache/monitoring writes are allowed. */
export async function handleGeoref(request: Request, candidatesOnly = false): Promise<Response> {
  let query: ApiQuery = { locality: "", country: "" };
  let response = emptyResponse(query, "error", "Unable to complete the gazetteer lookup.");
  let ipHash = "unavailable";
  let candidates: Candidate[] = [];
  try {
    const url = new URL(request.url);
    query = { locality: (url.searchParams.get("locality") ?? "").slice(0, 301), country: (url.searchParams.get("country") ?? "").slice(0, 101) };
    const parsed = apiQuerySchema.safeParse(query);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const salt = process.env['SUPABASE_SERVICE_ROLE_KEY'];
    if (!salt) throw new Error("Missing IP hashing secret");
    // Hosting supplies CF-Connecting-IP. Do not trust caller-supplied X-Forwarded-For.
    ipHash = await hashIp(request.headers.get("cf-connecting-ip") ?? "unknown", salt);
    if (!parsed.success) {
      response = emptyResponse(query, "error", "locality is required (1–300 characters); country must be at most 100 characters.");
    } else {
      query = parsed.data;
      const country = findCountry(query.country);
      if (query.country && !country) response = emptyResponse(query, "error", "country must be a recognised country name or ISO two-letter code.");
      else {
        const normalised = cacheKey(query);
        const key = { ...normalised, locality: `geonames:${candidatesOnly ? "exact" : "api"}:v1:${normalised.locality}` };
        const token = crypto.randomUUID();
        const started = Date.now();
        let acquired = false;
        let retry = 0;
        let cacheBody: Json | undefined;
        try {
          while (true) {
            const { data, error } = await db.rpc("georef_acquire", { p_locality: key.locality, p_country: key.country, p_token: token });
            if (error) throw error;
            const lease = leaseSchema.parse(data);
            if (lease.state === "cached") {
              const { candidates: cachedCandidates, ...cachedResponse } = lease.response;
              candidates = cachedCandidates ?? [];
              response = { ...cachedResponse, query }; break;
            }
            if (lease.state === "unconfigured") { response = emptyResponse(query, "error", "GeoNames is not configured yet. A GeoNames username with web services enabled is required."); break; }
            if (lease.state === "busy") {
              if (Date.now() - started > 15000) { response = { ...emptyResponse(query, "rate_limited", "Gazetteer is busy; retry shortly."), retryAfterSeconds: 2 }; break; }
              await pause(500); continue;
            }
            acquired = true;
            if (lease.searchUrl !== GEONAMES_URL) throw new Error("Invalid GeoNames service URL");
            let counted = false;
            for (const q of [query.locality, ...(candidatesOnly ? [] : fallbackQueries(query.locality))]) {
              const slot = await db.rpc("georef_upstream_slot", { p_token: token });
              if (slot.error) throw slot.error;
              const waitMs = slot.data ?? 0;
              if (waitMs > 15000) { response = { ...emptyResponse(query, "rate_limited"), retryAfterSeconds: Math.ceil(waitMs / 1000) }; break; }
              if (waitMs > 0) await pause(waitMs);
              // Atomically check shared GeoNames credits and the request's IP allowance.
              const allowance = await db.rpc("geonames_outgoing", { p_token: token, p_ip_hash: ipHash, p_count_ip: !counted });
              if (allowance.error) throw allowance.error;
              const limit = limitSchema.parse(allowance.data);
              if (!limit.allowed) { response = { ...emptyResponse(query, "rate_limited", "GeoNames request allowance reached."), retryAfterSeconds: limit.retryAfterSeconds }; break; }
              counted = true;
              candidates = await searchGeoNames(q, country, lease.username);
              if (candidates.length) break;
              // Bound work for long comma-separated strings.
              if (Date.now() - started > 20000) { response = { ...emptyResponse(query, "rate_limited"), retryAfterSeconds: 2 }; break; }
            }
            if (response.status !== "rate_limited") {
              response = resultResponse(query, candidates);
              cacheBody = JSON.parse(JSON.stringify({ ...response, candidates })) as Json;
            }
            break;
          }
        } catch (error) {
          if (error instanceof GazetteerError && error.retryAfterSeconds) {
            retry = error.retryAfterSeconds;
            response = { ...emptyResponse(query, "rate_limited", "Upstream gazetteer limit reached."), retryAfterSeconds: retry };
          } else {
            console.error("Georef API lookup failed", error instanceof Error ? error.message : "lookup error");
            response = emptyResponse(query, "error", error instanceof GazetteerError ? error.message : "Unable to complete the GeoNames lookup; retry later.");
          }
        } finally {
          if (acquired) {
            const released = await db.rpc("georef_release", { p_token: token, p_locality: key.locality, p_country: key.country, p_retry: retry, ...(cacheBody === undefined ? {} : { p_response: cacheBody }) });
            if (released.error) { console.error("Georef cache/lease update failed"); response = emptyResponse(query, "error", "Unable to save the gazetteer result; retry later."); }
          }
        }
      }
    }
    const logged = await db.from("georef_requests").insert({ ip_hash: ipHash, query, status: response.status });
    if (logged.error) console.error("Georef request monitoring unavailable");
  } catch {
    console.error("Georef API infrastructure unavailable");
    response = emptyResponse(query, "error", "The georeferencing service is temporarily unavailable.");
  }
  if (candidatesOnly) return Response.json({ status: response.status, candidates: response.status === "ok" ? candidates : [], ...(response.message ? { message: response.message } : {}), ...(response.retryAfterSeconds ? { retryAfterSeconds: response.retryAfterSeconds } : {}) }, { status: 200, headers: CORS_HEADERS });
  return apiJson(response);
}