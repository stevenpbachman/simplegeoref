import { describe, it, expect } from "vitest";
import { applyOffset, circleWkt, destination, distance, distancePrecision, geojsonToWkt, parseDirection } from "@/lib/georef";
import { decodeTerrarium, inBand } from "@/lib/elevation";

describe("offsets", () => {
  it("10 km north moves ~0.0899° latitude", () => {
    const p = destination({ lat: 0, lng: 0 }, 10000, 0);
    expect(p.lat).toBeCloseTo(0.0899, 3); expect(p.lng).toBeCloseTo(0, 6);
  });
  it("distance round-trips", () => expect(distance({ lat: 0, lng: 0 }, destination({ lat: 0, lng: 0 }, 5000, 90))).toBeCloseTo(5000, 0));
  it("compass precision", () => {
    expect(parseDirection("N")).toEqual({ bearing: 0, halfAngle: 45 });
    expect(parseDirection("NE")).toEqual({ bearing: 45, halfAngle: 22.5 });
    expect(parseDirection("SSW")).toEqual({ bearing: 202.5, halfAngle: 11.25 });
  });
  it("distance precision", () => {
    expect(distancePrecision(5)).toBe(0.5);
    expect(distancePrecision(10)).toBe(5);
    expect(distancePrecision(2.5)).toBeCloseTo(0.05);
  });
});

describe("uncertainty", () => {
  it("no offset: radius is the place extent", () => expect(applyOffset({ lat: 1, lng: 1 }, 1234.4, null).radius).toBe(1234));
  it("offset adds distance and direction error", () => {
    const r = applyOffset({ lat: 0, lng: 0 }, 1000, { distance: 10, unit: "km", direction: "N" }).radius;
    // extent 1000 + distance 5000 + direction 10 km * 2·sin(22.5°) ≈ 7654
    expect(r).toBeGreaterThan(13000); expect(r).toBeLessThan(14000);
  });
});

describe("wkt", () => {
  it("circle is closed", () => { const w = circleWkt({ lat: 0, lng: 0 }, 1000, 8); const pts = w.slice(9, -2).split(", "); expect(pts[0]).toBe(pts[pts.length - 1]); });
  it("polygon geojson", () => expect(geojsonToWkt({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] })).toBe("POLYGON((0 0, 1 0, 1 1, 0 0))"));
  it("point geojson gives null", () => expect(geojsonToWkt({ type: "Point", coordinates: [0, 0] })).toBeNull());
});

describe("elevation", () => {
  it("decodes 1000 m", () => expect(decodeTerrarium(131, 232, 0)).toBe(1000));
  it("band inclusive and order-free", () => { expect(inBand(500, 500, 1000)).toBe(true); expect(inBand(700, 1000, 500)).toBe(true); expect(inBand(1001, 500, 1000)).toBe(false); });
});
