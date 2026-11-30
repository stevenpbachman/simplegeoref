/** Decode a Terrarium-encoded terrain tile pixel into metres. */
export const decodeTerrarium = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768;
/** True when an elevation lies inside the inclusive [min, max] band. */
export const inBand = (e: number, min: number, max: number) => e >= Math.min(min, max) && e <= Math.max(min, max);
