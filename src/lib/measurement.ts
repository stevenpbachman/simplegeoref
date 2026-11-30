import { distance, type LatLng } from "./georef";

export type DistanceUnit = "km" | "m" | "mi";
export const DEFAULT_DISTANCE_UNIT: DistanceUnit = "km";
export function convertDistance(metres: number, unit: DistanceUnit): number {
  return metres / ({ km: 1000, m: 1, mi: 1609.344 } as const)[unit];
}
export function pathDistance(points: LatLng[]): number {
  return points.reduce((total, point, index) => {
    const previous = points[index - 1];
    return total + (previous ? distance(previous, point) : 0);
  }, 0);
}