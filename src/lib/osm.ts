export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
export const OSM_SOURCE = "Source: OpenStreetMap (ODbL)";
export const OSM_ATTRIBUTION_HTML = `<a href="${OSM_COPYRIGHT_URL}" target="_blank" rel="noreferrer">${OSM_ATTRIBUTION}</a>`;

/** Every georeference clipboard format keeps its provenance with its values. */
export function attributedResult(text: string): string {
  return `${text}\n${OSM_SOURCE}`;
}