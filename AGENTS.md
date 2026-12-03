<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- OpenRouter remains browser-only with the user's own localStorage key; Cloud powers shared web gazetteer caching, throttling and monitoring, never AI — keeps model keys off our servers.
- Models only parse the locality and pick among gazetteer candidates; coordinates always come from the configured gazetteer plus `src/lib/georef.ts` maths — avoids hallucinated coordinates.
- Uncertainty uses the point-radius method (place extent + distance precision + direction precision) in `src/lib/georef.ts`, tested in `src/test/georef.test.ts`.
- Leaflet map (`src/components/LocalityMap.tsx`) is loaded with React.lazy behind ClientOnly — Leaflet touches window at import.
- Country autocomplete uses a local ISO country list; pass the selection to every gazetteer query and both AI prompts so fallbacks cannot escape the country constraint.
- Map measurements keep a separate path and use the existing great-circle maths with display-only unit conversion so measuring never moves the georeferenced point.
- Keep React's Leaflet container className stable and toggle measurement classes through the map container; wheel zoom uses the map centre — preserves layer controls and the crosshair location during zoom.
- Map place search reuses the safeguarded gazetteer only on explicit submission, inherits the workspace country, and changes only the map view; the crosshair reports the map centre — navigation must not edit specimen coordinates or review flags.
- Desktop results scroll independently beside a viewport-filling map so long explanations do not push the map off screen.
- Browser searches use a CSRF-protected app-internal POST server function and shared server-only cache/throttle orchestration; never import OpenRouter server-side — keeps georeferencing user-triggered and model keys off servers.
- Gazetteer system tables have service-role-only access; validate web queries before server-managed cache/log writes and never expose logs — visitors cannot modify application data.
- Use the private web_search_url setting as the only runtime provider endpoint; reserve outgoing slots under the shared database lease and space from completion — allows service switching and prevents delayed calls bunching up.
- Namespace caches by provider and normalized web query plus ISO country; never reuse another provider's records — cached data cannot silently change its provenance.
- Missing gazetteer extents produce null uncertainty and no automatic WKT, not invented radii; offsets still move the point but cannot manufacture a complete uncertainty — preserves honest spatial precision.
- Web IP limits use fixed minute buckets keyed by salted SHA-256 HMAC and are consumed only just before each uncached outgoing call; cache hits are exempt and stale buckets are cleaned on requests plus hourly cron — avoids charging repeat queries and retaining raw IPs.
- Do not add public georeferencing routes or all-origin CORS to the web lookup — the retired external service must not bypass web-only usage safeguards.
- Darwin Core preview, clipboard text and CSV share `src/lib/darwin-core.ts` using the successful search snapshot and current adjusted point/radius/footprint; absent values stay blank and gazetteer matches stay unverified unless existing coordinates are explicitly validated — displayed and exported records cannot drift or invent precision.
- CSV exports are browser-generated UTF-8 files with quoted fields and delayed URL cleanup; keep details tabs in `GeoreferenceDetails` — downloads need no server changes and the map remains viewport-bound.
- Resolve only one parsed reference query per explicit search and return busy/no-match without polling or fallbacks — every provider call stays tied to a user action.
- Share OSM attribution and clipboard provenance helpers in src/lib/osm.ts — result/map attribution and all georeference exports stay consistent.
- GBIF batch search uses the public GBIF API in the browser and reuses GeoreferenceWorkspace for explicit row-Find lookups or lookup-free existing-coordinate validation; reviews and flags are stored locally by occurrence ID against immutable GBIF snapshots, with validation preserving original metadata and footprint until edited — avoids altering source records or inventing provenance.
- Batch decisions store an immutable occurrence snapshot, explicit review status and optional georeference separately; only Save moves a record to Reviewed, while cancel discards pending choices — supports reviewing records even without coordinates or a successful lookup.
- Batch tables share a controlled tab view and sort state, rendering only the active table — maximises record space while preserving review navigation.
- GBIF searches automatically fetch sequential API pages up to the configured batch cap, show progress/partial totals, and render large tables with measured virtual rows — keeps scrolling usable without implying incomplete datasets are complete.
- Specimen uploads (GBIF/DwC-header CSV/TSV) parse in-browser via `parseOccurrenceFile`; no gbifID → negative key, no GBIF link — uploads stay local and never pose as GBIF records.
