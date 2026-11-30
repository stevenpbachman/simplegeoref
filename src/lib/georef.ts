/** Georeferencing maths: offsets, point-radius uncertainty and WKT. */
const R = 6371008.8; // mean Earth radius, metres
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export type LatLng = { lat: number; lng: number };

/** Point reached by travelling `metres` from `p` on initial bearing `bearing` (degrees). */
export function destination(p: LatLng, metres: number, bearing: number): LatLng {
  const d = metres / R, b = rad(bearing), f1 = rad(p.lat), l1 = rad(p.lng);
  const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
  return { lat: deg(f2), lng: ((deg(l2) + 540) % 360) - 180 };
}

/** Great-circle distance in metres. */
export function distance(a: LatLng, b: LatLng): number {
  const df = rad(b.lat - a.lat), dl = rad(b.lng - a.lng);
  const h = Math.sin(df / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const COMPASS = ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];

/** Bearing and its half-angle precision for a compass word or a number of degrees. */
export function parseDirection(dir: string | number): { bearing: number; halfAngle: number } | null {
  if (typeof dir === "number" && isFinite(dir)) return { bearing: ((dir % 360) + 360) % 360, halfAngle: 0.5 };
  const s = String(dir).trim().toUpperCase().replace(/[^NSEW0-9.]/g, "");
  if (/^\d+(\.\d+)?$/.test(s)) return { bearing: Number(s) % 360, halfAngle: 0.5 };
  const i = COMPASS.indexOf(s);
  if (i < 0) return null;
  // 4-point words ±45°, 8-point ±22.5°, 16-point ±11.25°
  const half = s.length === 1 ? 45 : s.length === 2 ? 22.5 : 11.25;
  return { bearing: i * 22.5, halfAngle: half };
}

/** Imprecision of a stated distance: half the place value of its last significant digit. */
export function distancePrecision(value: number, text?: string): number {
  const t = text ?? String(value);
  const dec = t.includes(".") ? t.split(".")[1]!.length : 0;
  if (dec > 0) return 0.5 * 10 ** -dec;
  let n = Math.round(Math.abs(value)), place = 1;
  while (n >= 10 && n % 10 === 0) { n /= 10; place *= 10; }
  return 0.5 * place;
}

/** Distance from a bounding box centre to its farthest corner, in metres. */
export function bboxExtent(c: LatLng, bbox: [number, number, number, number]): number {
  const [s, n, w, e] = bbox;
  return Math.max(...[[s, w], [s, e], [n, w], [n, e]].map(([lat, lng]) => distance(c, { lat: lat!, lng: lng! })));
}

export type Offset = { distance: number; unit: "km" | "m" | "mi"; direction: string | number; distanceText?: string };
const UNIT_M = { km: 1000, m: 1, mi: 1609.344 } as const;

/**
 * Point-radius method: the radius is the named place's extent, plus distance imprecision,
 * plus the sideways error from the direction's precision.
 */
export function applyOffset(base: LatLng, extent: number, off: Offset | null): { point: LatLng; radius: number } {
  if (!off) return { point: base, radius: Math.round(extent) };
  const dir = parseDirection(off.direction);
  const m = off.distance * UNIT_M[off.unit];
  const distErr = distancePrecision(off.distance, off.distanceText) * UNIT_M[off.unit];
  if (!dir) return { point: base, radius: Math.round(extent + m + distErr) };
  // Chord between the stated bearing and the edge of its angular range.
  const dirErr = 2 * m * Math.sin(rad(dir.halfAngle) / 2);
  return { point: destination(base, m, dir.bearing), radius: Math.round(extent + distErr + dirErr) };
}

const f = (n: number) => Number(n.toFixed(6));

/** A circle as a closed WKT polygon (lng lat order). */
export function circleWkt(c: LatLng, radius: number, steps = 48): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) { const p = destination(c, radius, (360 * (i % steps)) / steps); pts.push(`${f(p.lng)} ${f(p.lat)}`); }
  return `POLYGON((${pts.join(", ")}))`;
}

type Ring = number[][];
export type Geo = { type: string; coordinates?: unknown };

function thin(ring: Ring, max = 400): Ring {
  if (ring.length <= max) return ring;
  const step = Math.ceil(ring.length / max);
  const out = ring.filter((_, i) => i % step === 0);
  const first = ring[0]!, last = out[out.length - 1]!;
  if (last[0] !== first[0] || last[1] !== first[1]) out.push(first);
  return out;
}
const ringWkt = (r: Ring) => `(${thin(r).map((p) => `${f(p[0]!)} ${f(p[1]!)}`).join(", ")})`;

/** GeoJSON Polygon / MultiPolygon to WKT; null for other geometry types. */
export function geojsonToWkt(g: Geo | undefined): string | null {
  if (!g) return null;
  if (g.type === "Polygon") return `POLYGON(${(g.coordinates as Ring[]).map(ringWkt).join(", ")})`;
  if (g.type === "MultiPolygon") return `MULTIPOLYGON(${(g.coordinates as Ring[][]).map((p) => `(${p.map(ringWkt).join(", ")})`).join(", ")})`;
  return null;
}
