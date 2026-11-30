import { describe, expect, it } from "vitest";
import { convertDistance, DEFAULT_DISTANCE_UNIT, pathDistance } from "@/lib/measurement";

describe("map distance measurement", () => {
  it("defaults to kilometres", () => { expect(DEFAULT_DISTANCE_UNIT).toBe("km"); });
  it("converts metres to kilometres", () => { expect(convertDistance(2500, "km")).toBe(2.5); });
  it("preserves metres when selected", () => { expect(convertDistance(2500, "m")).toBe(2500); });
  it("converts metres to miles", () => { expect(convertDistance(1609.344, "mi")).toBe(1); });
  it("sums each great-circle path segment", () => {
    expect(pathDistance([{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 0, lng: 2 }])).toBeCloseTo(222390.16, 1);
    expect(pathDistance([{ lat: 0, lng: 0 }])).toBe(0);
  });
});