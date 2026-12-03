import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { lookupNominatim, hashIp } from "@/lib/gazetteer.server";
import type { Candidate } from "@/lib/gazetteer";

vi.mock("@/lib/gazetteer.functions", () => ({ lookupGazetteer: vi.fn() }));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: mocks.rpc, from: () => ({ insert: mocks.insert }) } }));
const candidate: Candidate = { name: "Mulanje, Malawi", lat: -15.93, lng: 35.60, country: "Malawi", type: "place/town", recordUrl: "https://www.openstreetmap.org/node/925789", recordId: "node/925789", bbox: [-15.94, -15.92, 35.59, 35.61], query: "Mulanje" };
const acquired = { state: "acquired", searchUrl: "https://nominatim.openstreetmap.org/search" };
const query = { locality: "Mulanje", country: "Malawi" };
const request = new Request("https://simplegeoref.lovable.app/", { headers: { "cf-connecting-ip": "192.0.2.1" } });
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only-hash-salt");
  mocks.insert.mockResolvedValue({ error: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("web-only gazetteer orchestration", () => {
  it("keeps IPs hashed with salted SHA-256", async () => {
    const hash = await hashIp("192.0.2.1", "salt");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(await hashIp("192.0.2.1", "other-salt"));
  });
  it("serves repeated queries from the Nominatim cache without calling the gazetteer or limiter", async () => {
    mocks.rpc.mockResolvedValue({ data: { state: "cached", response: { status: "ok", candidates: [candidate] } }, error: null });
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect(await lookupNominatim(query, request)).toMatchObject({ status: "ok", candidates: [{ lat: -15.93 }] });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("web_gazetteer_acquire", expect.objectContaining({ p_locality: "nominatim:web:v1:mulanje", p_country: "mw" }));
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("takes the shared outgoing slot before calling Nominatim and caches its source records", async () => {
    mocks.rpc.mockImplementation(async (name) => ({ data: name === "web_gazetteer_acquire" ? acquired : name === "georef_upstream_slot" ? 0 : name === "georef_take_limit" ? { allowed: true, retryAfterSeconds: 0 } : null, error: null }));
    const fetcher = vi.fn().mockResolvedValue(Response.json([{ display_name: "Mulanje, Malawi", lat: "-15.93", lon: "35.60", type: "town", osm_type: "node", osm_id: 925789, boundingbox: [-15.94, -15.92, 35.59, 35.61], address: { country: "Malawi", country_code: "mw" } }]));
    vi.stubGlobal("fetch", fetcher);
    expect(await lookupNominatim(query, request)).toMatchObject({ status: "ok", candidates: [{ lat: -15.93, country: "Malawi" }] });
    expect(mocks.rpc).toHaveBeenCalledWith("georef_upstream_slot", expect.any(Object));
    expect(mocks.rpc.mock.invocationCallOrder[1]).toBeLessThan(fetcher.mock.invocationCallOrder[0] ?? 0);
    expect(mocks.rpc).toHaveBeenCalledWith("georef_release", expect.objectContaining({ p_response: expect.objectContaining({ status: "ok" }) }));
  });
  it("makes no outgoing call while the global upstream cooldown is active", async () => {
    mocks.rpc.mockImplementation(async (name) => ({ data: name === "web_gazetteer_acquire" ? acquired : name === "georef_upstream_slot" ? 90000 : null, error: null }));
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect(await lookupNominatim(query, request)).toMatchObject({ status: "rate_limited", retryAfterSeconds: 90 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("returns busy without polling, retrying or calling Nominatim", async () => {
    mocks.rpc.mockResolvedValue({ data: { state: "busy", retryAfterSeconds: 1 }, error: null });
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect(await lookupNominatim(query, request)).toMatchObject({ status: "rate_limited", retryAfterSeconds: 1 });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("normalizes trimmed lowercase locality and country aliases to the same cache key", async () => {
    mocks.rpc.mockResolvedValue({ data: { state: "cached", response: { status: "ok", candidates: [candidate] } }, error: null });
    await lookupNominatim({ locality: "  MULANJE  ", country: " MW " }, request);
    expect(mocks.rpc).toHaveBeenCalledWith("web_gazetteer_acquire", expect.objectContaining({ p_locality: "nominatim:web:v1:mulanje", p_country: "mw" }));
  });
  it("does not retry a failed upstream call", async () => {
    mocks.rpc.mockImplementation(async (name) => ({ data: name === "web_gazetteer_acquire" ? acquired : name === "georef_upstream_slot" ? 0 : name === "georef_take_limit" ? { allowed: true, retryAfterSeconds: 0 } : null, error: null }));
    const fetcher = vi.fn().mockResolvedValue(new Response("limited", { status: 429, headers: { "Retry-After": "90" } }));
    vi.stubGlobal("fetch", fetcher);
    expect(await lookupNominatim(query, request)).toMatchObject({ status: "rate_limited", retryAfterSeconds: 90 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects an unknown country before any upstream or cache work", async () => {
    expect(await lookupNominatim({ locality: "Mulanje", country: "not-a-country" }, request)).toMatchObject({ status: "error" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("namespaces reverse cache keys separately and reports cache hits", async () => {
    mocks.rpc.mockResolvedValue({ data: { state: "cached", response: { status: "ok", candidates: [candidate], cached: false } }, error: null });
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const result = await lookupNominatim({ locality: "Challenge reverse lookup", country: "", reverse: { lat: -15.93, lng: 35.6 } }, request);
    expect(result.cached).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("web_gazetteer_acquire", expect.objectContaining({ p_locality: "nominatim:web:reverse:v1:-15.930000,35.600000", p_country: "" }));
    expect(fetcher).not.toHaveBeenCalled();
  });
});