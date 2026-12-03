import { afterEach, describe, expect, it, vi } from "vitest";
import { candidateExtent, parseNominatim, searchNominatim, searchGazetteer } from "@/lib/gazetteer";
import { lookupGazetteer } from "@/lib/gazetteer.functions";
import { resolveLocality } from "@/lib/resolve";

vi.mock("@/lib/gazetteer.functions", () => ({ lookupGazetteer: vi.fn() }));
const row = { display_name: "Mulanje, Malawi", osm_type: "node", osm_id: 925789, lat: "-15.93", lon: "35.60", address: { country: "Malawi", country_code: "mw" }, category: "place", type: "town", boundingbox: ["-15.94", "-15.92", "35.59", "35.61"] };
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

describe("Nominatim web gazetteer", () => {
  it("returns Nominatim coordinates and OSM source IDs within the selected country", () => {
    const candidates = parseNominatim([row, { ...row, address: { country_code: "tz" } }], "Mulanje", { code: "mw", name: "Malawi" });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ lat: -15.93, lng: 35.60, recordId: "node/925789", recordUrl: "https://www.openstreetmap.org/node/925789" });
  });
  it("rejects candidates without country evidence when a country is selected", () => {
    expect(parseNominatim([{ ...row, address: {} }], "Mulanje", { code: "mw", name: "Malawi" })).toEqual([]);
  });
  it("uses the gazetteer bounding box for point-radius extent", () => {
    const candidate = parseNominatim([row], "Mulanje", null)[0];
    if (!candidate) throw new Error("Missing candidate");
    expect(candidate.bbox).toEqual([-15.94, -15.92, 35.59, 35.61]);
    expect(Math.round(candidateExtent(candidate) ?? 0)).toBe(1543);
  });
  it("uses HTTPS Nominatim with country constraint, boundaries, and app identification", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json([row])); vi.stubGlobal("fetch", fetcher);
    await searchNominatim("Mulanje", { code: "mw", name: "Malawi" }, "https://nominatim.openstreetmap.org/search");
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin).toBe("https://nominatim.openstreetmap.org");
    expect(url.searchParams.get("countrycodes")).toBe("mw");
    expect(url.searchParams.get("polygon_geojson")).toBe("1");
    expect(fetcher.mock.calls[0]?.[1]?.headers["User-Agent"]).toBe("SimpleGeoRef/1.0 (s.bachman@kew.org)");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("keeps upstream rate limiting explicit", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("limited", { status: 429, headers: { "Retry-After": "90" } })));
    await expect(searchNominatim("Mulanje", null, "https://nominatim.openstreetmap.org/search")).rejects.toMatchObject({ retryAfterSeconds: 90 });
  });
  it("sends web searches through the app-internal lookup without model keys", async () => {
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: [] });
    await searchGazetteer("Mulanje", { code: "mw", name: "Malawi" });
    expect(lookupGazetteer).toHaveBeenCalledWith({ data: { locality: "Mulanje", country: "mw" } });
  });
  it("keeps missing extents and WKT unknown, rather than inventing uncertainty", async () => {
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: parseNominatim([{ ...row, boundingbox: null }], "Mulanje", null) });
    const result = await resolveLocality("Mulanje", null);
    expect(result.point).toEqual({ lat: -15.93, lng: 35.60 });
    expect(result.radius).toBeNull();
    expect(result.wkt).toBe("");
  });
  it("derives reverse lookup from the configured endpoint and keeps country disagreements", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ ...row, address: { country: "Tanzania", country_code: "tz", state: "Kilimanjaro" } }));
    vi.stubGlobal("fetch", fetcher);
    const candidates = await searchNominatim("Challenge", { code: "mw", name: "Malawi" }, "https://places.example.org/nominatim/search", { lat: -3.35, lng: 37.34 });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe("/nominatim/reverse");
    expect(url.origin).toBe("https://places.example.org");
    expect(url.searchParams.get("lat")).toBe("-3.35");
    expect(url.searchParams.has("countrycodes")).toBe(false);
    expect(candidates[0]).toMatchObject({ countryCode: "tz", stateProvince: "Kilimanjaro" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});