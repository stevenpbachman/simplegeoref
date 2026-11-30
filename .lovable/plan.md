# Locality Georeferencer

Type a locality description (e.g. "5 km N of Moshi, Kilimanjaro, Tanzania, 1800 m"), get decimal latitude/longitude plus an uncertainty as a radius or a WKT area, shown on a map.

## What the user sees

```text
+---------------------------------------------------------------+
| [ locality text ...................................] [Find]   |
| AI: Using your OpenRouter key · model: Auto free  [settings]  |
+-------------------------------+-------------------------------+
| Result                        |  Map (Street/Satellite/Topo)  |
|  Lat  -3.2915  Lon 37.3402    |   point + uncertainty circle  |
|  Uncertainty: 4.2 km radius   |   or WKT polygon              |
|   or WKT: POLYGON((...))      |   elevation band overlay      |
|  Reasoning / matched places   |   gazetteer search box        |
|  [Copy lat,lon] [Copy WKT]    |                               |
+-------------------------------+-------------------------------+
```

- Search box with Find button; result card with decimal coords (6 dp), uncertainty mode toggle (radius in metres / WKT), the model's short reasoning and the gazetteer places it used.
- Copy buttons for "lat, lon", radius, and WKT.
- Map copied from Georef Related: Street, Satellite, Topographic layers, gazetteer search, and the elevation band (min/max metres, highlighting terrain inside the band). If the locality mentions an elevation, the band is pre-filled from it.
- Clicking/dragging the marker lets the user adjust the point; radius updates by dragging too.
- Settings dialog copied from Redlist Review: OpenRouter key kept only in this browser, model picker limited to the open/free models (Auto free router, Gemma, Nemotron, plus "Other model…").

## How a locality is resolved

1. Model parses the text into place names, offsets (distance + direction), elevation, admin areas.
2. Each place name is looked up in OpenStreetMap Nominatim (free gazetteer) to get real coordinates and boundaries — the model never invents coordinates on its own.
3. Model picks the best match and applies offsets; the app does the offset maths and computes uncertainty (point-radius method: extent of the named place + offset distance error + direction imprecision), or returns the place's boundary as WKT when the locality is an area ("Mt Kilimanjaro forest").
4. Results shown on map; if no key is set, the app falls back to a plain gazetteer match with radius from the place's extent.

## Technical details

- No Lovable Cloud needed: OpenRouter is called straight from the browser with the user's key (same pattern as Redlist Review, `src/lib/openrouter.ts` with 429 fallback to `openrouter/free` and retry).
- Copy from Georef Related: `src/components/OccMap.tsx` (Leaflet, layers, gazetteer, elevation band) and `src/lib/elevation.ts` (Terrarium decode, inBand) with its test. Add `leaflet` + `@types/leaflet`; load Leaflet client-only.
- New `src/lib/georef.ts`: offset projection (destination point on sphere), point-radius uncertainty calc, bbox/geojson → WKT. Unit tests for offset and radius rules.
- Two-step model call: (a) parse to JSON schema `{places[], offset{km,bearing}, elevation{min,max}, area:boolean}`; (b) given Nominatim candidates, choose one and explain.
- Single route `/` with head() title "Locality Georeferencer".
- Record decisions in AGENTS.md (browser-only key, gazetteer-grounded coordinates).

## Optional ideas

- Batch mode: paste many localities / CSV upload, export CSV with lat, lon, uncertainty, WKT.
- History of recent searches in the browser.
