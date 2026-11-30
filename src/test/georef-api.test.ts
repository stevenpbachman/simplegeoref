import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { apiJson, apiQuerySchema, cacheKey, emptyResponse, resultResponse } from "@/lib/georef-api";
import { handleGeoref, hashIp } from "@/lib/georef-api.server";
import type { Candidate } from "@/lib/gazetteer";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: mocks.rpc, from: () => ({ insert: mocks.insert }) } }));
const candidate: Candidate = { name: "Mulanje, Malawi", lat: -15.93, lng: 35.60, country: "Malawi", type: "place/town", osmUrl: "https://www.openstreetmap.org/way/123", recordId: "way/123", bbox: [-15.94, -15.92, 35.59, 35.61], query: "Mulanje" };
const query = { locality: "Mulanje", country: "Malawi" };
const request = (search = "locality=Mulanje&country=Malawi") => new Request(`https://simplegeoref.lovable.app/georef?${search}`, { headers: { "cf-connecting-ip": "192.0.2.1" } });
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only-hash-salt");
  mocks.insert.mockResolvedValue({ error: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("public gazetteer API contract", () => {
  it("requires locality and accepts at most 300 characters", () => {
    expect(apiQuerySchema.safeParse({ locality: "" }).success).toBe(false);
    expect(apiQuerySchema.safeParse({ locality: "a".repeat(300) }).success).toBe(true);
    expect(apiQuerySchema.safeParse({ locality: "a".repeat(301) }).success).toBe(false);
  });
  it("normalises cache keys by trimming and lowercasing both values", () => {
    expect(cacheKey({ locality: "  MULANJE ", country: " Malawi " })).toEqual({ locality: "mulanje", country: "malawi" });
  });
  it("puts the best coordinates at top level and limits further candidates to three", () => {
    const result = resultResponse(query, Array.from({ length: 5 }, (_, i) => ({ ...candidate, recordId: `way/${i}` })));
    expect(result.decimalLatitude).toBe(-15.93);
    expect(result.decimalLongitude).toBe(35.60);
    expect(result.alternatives).toHaveLength(3);
    expect(result.geodeticDatum).toBe("WGS84");
    expect(result.georeferenceSources).toContain("way/0");
    expect(result.coordinateUncertaintyInMeters).toBe(1543);
    expect(result.score).toBe(100);
  });
  it("returns null coordinate and match fields when no match exists", () => {
    expect(resultResponse(query, [])).toMatchObject({ status: "no_match", decimalLatitude: null, decimalLongitude: null, coordinateUncertaintyInMeters: null, matchedName: null, matchedCountry: null, georeferenceSources: null, score: null, alternatives: [] });
  });
  it.each(["ok", "no_match", "error", "rate_limited"] as const)("always returns HTTP 200 JSON and all-origin CORS for %s", (status) => {
    const response = apiJson(emptyResponse(query, status));
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("content-type")).toContain("application/json");
  });
  it("hashes IPs to deterministic salted SHA-256 rather than retaining the raw IP", async () => {
    const hash = await hashIp("192.0.2.1", "salt");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(await hashIp("192.0.2.1", "salt"));
    expect(hash).not.toBe(await hashIp("192.0.2.1", "other-salt"));
  });
});

describe("API orchestration", () => {
  it("exempts cache hits from IP allowance and upstream requests", async () => {
    mocks.rpc.mockResolvedValue({ data: { state: "cached", response: resultResponse(query, [candidate]) }, error: null });
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const response = await handleGeoref(request());
    expect((await response.json()).decimalLatitude).toBe(-15.93);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc.mock.calls[0]?.[0]).toBe("georef_acquire");
    expect(fetcher).not.toHaveBeenCalled();
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ ip_hash: expect.stringMatching(/^[a-f0-9]{64}$/), status: "ok" }));
  });
  it("returns retryAfterSeconds without an outgoing call when the IP window is full", async () => {
    mocks.rpc.mockImplementation(async (name) => ({ data: name === "georef_acquire" ? { state: "acquired", searchUrl: "https://gazetteer.example/search" } : name === "georef_upstream_slot" ? 0 : name === "georef_take_limit" ? { allowed: false, retryAfterSeconds: 42 } : null, error: null }));
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const response = await handleGeoref(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "rate_limited", retryAfterSeconds: 42, decimalLatitude: null });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("calls only the configured gazetteer, constrains country, and caches the result", async () => {
    mocks.rpc.mockImplementation(async (name) => ({ data: name === "georef_acquire" ? { state: "acquired", searchUrl: "https://gazetteer.example/search" } : name === "georef_upstream_slot" ? 0 : name === "georef_take_limit" ? { allowed: true, retryAfterSeconds: 0 } : null, error: null }));
    const fetcher = vi.fn().mockResolvedValue(Response.json([{ display_name: candidate.name, lat: "-15.93", lon: "35.60", type: "town", osm_type: "way", osm_id: 123, boundingbox: candidate.bbox.map(String), address: { country: "Malawi", country_code: "mw" } }]));
    vi.stubGlobal("fetch", fetcher);
    const response = await handleGeoref(request());
    expect(await response.json()).toMatchObject({ status: "ok", decimalLatitude: -15.93, matchedCountry: "Malawi" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin).toBe("https://gazetteer.example");
    expect(url.searchParams.get("countrycodes")).toBe("mw");
    expect(mocks.rpc).toHaveBeenCalledWith("georef_release", expect.objectContaining({ p_response: expect.objectContaining({ status: "ok" }) }));
  });
  it("keeps upstream 429s out of the cache and propagates a retry delay", async () => {
    mocks.rpc.mockImplementation(async (name) => ({ data: name === "georef_acquire" ? { state: "acquired", searchUrl: "https://gazetteer.example/search" } : name === "georef_upstream_slot" ? 0 : name === "georef_take_limit" ? { allowed: true, retryAfterSeconds: 0 } : null, error: null }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("limited", { status: 429, headers: { "Retry-After": "90" } })));
    const response = await handleGeoref(request());
    expect(await response.json()).toMatchObject({ status: "rate_limited", retryAfterSeconds: 90 });
    const release = mocks.rpc.mock.calls.find((call) => call[0] === "georef_release");
    expect(release?.[1]).toMatchObject({ p_retry: 90 });
    expect(release?.[1]).not.toHaveProperty("p_response");
  });
  it("rejects invalid countries before consuming limits or searching", async () => {
    const response = await handleGeoref(request("locality=Mulanje&country=not-a-country"));
    expect(await response.json()).toMatchObject({ status: "error" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});