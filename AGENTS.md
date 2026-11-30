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
- OpenRouter is called from the browser with the user's own key kept in localStorage (`src/lib/openrouter.ts`); no server or Cloud — keeps keys off our servers, mirrors the Redlist Review app.
- Models only parse the locality and pick among gazetteer candidates; coordinates always come from Nominatim plus `src/lib/georef.ts` maths — avoids hallucinated coordinates.
- Uncertainty uses the point-radius method (place extent + distance precision + direction precision) in `src/lib/georef.ts`, tested in `src/test/georef.test.ts`.
- Leaflet map (`src/components/LocalityMap.tsx`) is loaded with React.lazy behind ClientOnly — Leaflet touches window at import.
- Country autocomplete uses a local ISO country list; pass the selection to every Nominatim query and both AI prompts so fallbacks cannot escape the country constraint.
- Map measurements keep a separate path and use the existing great-circle maths with display-only unit conversion so measuring never moves the georeferenced point.
- Desktop results scroll independently beside a viewport-filling map so long explanations do not push the map off screen.
