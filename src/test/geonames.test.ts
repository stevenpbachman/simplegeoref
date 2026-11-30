import { afterEach, describe, expect, it, vi } from "vitest";
import { candidateExtent, parseGeoNames, searchGeoNames, searchGazetteer } from "@/lib/gazetteer";
import { resolveLocality } from "@/lib/resolve";
const row = { name: "Mulanje", geonameId: 925789, lat: "-15.93", lng: "35.60", countryName: "Malawi", countryCode: "MW", fcl: "P", fcode: "PPL" };
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("GeoNames gazetteer", () => {
  it("uses real GeoNames IDs, coordinates and country restriction", () => {
    const candidates = parseGeoNames({ geonames: [row, { ...row, geonameId: 123, countryCode: "TZ" }] }, "Mulanje", { code: "mw", name: "Malawi" });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ lat: -15.93, lng: 35.60, recordId: "925789", recordUrl: "https://www.geonames.org/925789/", bbox: null });
  });
  it("does not invent place extent for point-only records", () => {
    const candidate = parseGeoNames({ geonames: [row] }, "Mulanje", null)[0];
    if (!candidate) throw new Error("Missing candidate");
    expect(candidateExtent(candidate)).toBeNull();
  });
  it("translates GeoNames bounds to point-radius extent", () => {
    const candidate = parseGeoNames({ geonames: [{ ...row, bbox: { south: -15.94, north: -15.92, west: 35.59, east: 35.61 } }] }, "Mulanje", null)[0];
    if (!candidate) throw new Error("Missing candidate");
    expect(candidate.bbox).toEqual([-15.94, -15.92, 35.59, 35.61]);
    expect(Math.round(candidateExtent(candidate) ?? 0)).toBe(1543);
  });
  it("calls only HTTPS GeoNames, with the selected country and registered username", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ geonames: [row] })); vi.stubGlobal("fetch", fetcher);
    await searchGeoNames("Mulanje", { code: "mw", name: "Malawi" }, "test-account");
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin).toBe("https://secure.geonames.org");
    expect(url.pathname).toBe("/searchJSON");
    expect(url.searchParams.get("country")).toBe("MW");
    expect(url.searchParams.get("username")).toBe("test-account");
    expect(url.searchParams.get("inclBbox")).toBe("true");
  });
  it("recognises GeoNames quota errors even when HTTP status is 200", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ status: { value: 19, message: "hourly limit" } })));
    await expect(searchGeoNames("Mulanje", null, "test-account")).rejects.toMatchObject({ retryAfterSeconds: expect.any(Number) });
  });
  it("explains account activation errors returned with HTTP 401", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ status: { value: 10, message: "user does not exist." } }, { status: 401 })));
    await expect(searchGeoNames("Mulanje", null, "test-account")).rejects.toMatchObject({ message: "GeoNames account is invalid or web services are not enabled.", retryAfterSeconds: null });
  });
  it("routes browser lookups through the shared server instead of Nominatim", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ status: "ok", candidates: [] })); vi.stubGlobal("fetch", fetcher);
    await searchGazetteer("Mulanje", { code: "mw", name: "Malawi" });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe("/api/public/gazetteer?locality=Mulanje&country=mw");
  });
  it("keeps point-only results at unknown uncertainty and produces no guessed WKT", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ status: "ok", candidates: parseGeoNames({ geonames: [row] }, "Mulanje", null) })));
    const result = await resolveLocality("Mulanje", null);
    expect(result.point).toEqual({ lat: -15.93, lng: 35.60 });
    expect(result.radius).toBeNull();
    expect(result.wkt).toBe("");
  });
});