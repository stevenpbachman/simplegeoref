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
- OpenRouter remains browser-only with the user's own localStorage key; Cloud powers shared web/API gazetteer caching, quotas and monitoring, never AI — keeps model keys off our servers.
- Models only parse the locality and pick among gazetteer candidates; coordinates always come from the configured gazetteer plus `src/lib/georef.ts` maths — avoids hallucinated coordinates.
- Uncertainty uses the point-radius method (place extent + distance precision + direction precision) in `src/lib/georef.ts`, tested in `src/test/georef.test.ts`.
- Leaflet map (`src/components/LocalityMap.tsx`) is loaded with React.lazy behind ClientOnly — Leaflet touches window at import.
- Country autocomplete uses a local ISO country list; pass the selection to every gazetteer query and both AI prompts so fallbacks cannot escape the country constraint.
- Map measurements keep a separate path and use the existing great-circle maths with display-only unit conversion so measuring never moves the georeferenced point.
- Desktop results scroll independently beside a viewport-filling map so long explanations do not push the map off screen.
- Browser searches use `/api/public/gazetteer`; web and API calls share server-only orchestration and the response adapter in `src/lib/gazetteer.ts`, never importing OpenRouter server-side — prevents AI use and accounts for all upstream credits.
- Public API system tables have service-role-only access; validate public queries before server-managed cache/log writes and never expose logs — public read-only callers cannot modify application data.
- Store the gazetteer username and global hourly/daily outgoing counters in server-only service settings; atomically check credits and IP allowance under the shared lease — prevents concurrent clients bypassing provider limits.
- Namespace caches by provider and exact-query versus fallback API mode; never reuse another provider's records — cached data cannot silently change its provenance.
- Missing gazetteer extents produce null uncertainty and no automatic WKT, not invented radii; offsets still move the point but cannot manufacture a complete uncertainty — preserves honest spatial precision.
- API IP limits use fixed minute buckets keyed by salted SHA-256 HMAC and are consumed only just before the first uncached outgoing call; cache hits are exempt and stale buckets are cleaned on requests plus hourly cron — avoids charging repeat queries and retaining raw IPs.
- Keep `/georef` as the requested API alias and `/api/public/georef` as the auth-bypass external path, with one shared handler — site access restrictions must not break external callers using the public path.
- Darwin Core preview, clipboard text and CSV share `src/lib/darwin-core.ts` using the successful search snapshot and current adjusted point/radius/footprint; absent values stay blank and matches stay unverified — displayed and exported records cannot drift or invent precision.
- CSV exports are browser-generated UTF-8 files with quoted fields and delayed URL cleanup; keep details tabs in `GeoreferenceDetails` — downloads need no server changes and the map remains viewport-bound.
