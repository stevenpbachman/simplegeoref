import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const endpoint = "https://simplegeoref.lovable.app/georef";
const publicEndpoint = "https://simplegeoref.lovable.app/api/public/georef";
const example = {
  status: "ok", query: { locality: "Mulanje", country: "Malawi" },
  decimalLatitude: -15.93, decimalLongitude: 35.60, coordinateUncertaintyInMeters: 2000,
  geodeticDatum: "WGS84", matchedName: "Mulanje", matchedCountry: "Malawi",
  georeferenceSources: "GeoNames; geonameId <record id>; https://www.geonames.org/<record id>/; Data © GeoNames, CC BY 4.0",
  georeferenceProtocol: "SimpleGeoRef gazetteer lookup", score: 100, alternatives: [],
};
const refine = `"${endpoint}?locality=" + escape(value, "url")\n  + "&country=" + escape(coalesce(cells["country"].value, ""), "url")`;
export const Route = createFileRoute("/api-help")({
  head: () => ({ meta: [
    { title: "SimpleGeoRef API — gazetteer JSON and OpenRefine" },
    { name: "description", content: "Public gazetteer-only JSON georeferencing: parameters, uncertainty, caching, limits, and OpenRefine examples." },
    { property: "og:title", content: "SimpleGeoRef gazetteer API" },
    { property: "og:description", content: "Read-only locality georeferencing API with decimal coordinates and uncertainty; no AI or API key required." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: ApiHelp,
});
function Code({ value }: { value: string }) {
  return <div className="relative my-3 rounded-md border border-border bg-muted p-4 pr-12">
    <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">{value}</pre>
    <Button variant="ghost" size="icon" className="absolute right-1 top-1" aria-label="Copy code" title="Copy code" onClick={() => void navigator.clipboard.writeText(value).then(() => toast.success("Copied"))}><Copy /></Button>
  </div>;
}
function ApiHelp() {
  return <div className="min-h-dvh bg-background text-foreground">
    <header className="border-b border-border"><div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
      <span className="font-display text-xl">SimpleGeoRef</span><Button asChild variant="outline" size="sm"><Link to="/"><ArrowLeft />Back to map</Link></Button>
    </div></header>
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <section><h1 className="font-display text-3xl">Using SimpleGeoRef from other tools</h1><p className="mt-3 text-muted-foreground">SimpleGeoRef provides a simple read-only API for gazetteer-based georeferencing using GeoNames records. The AI interpretation method is only available in the web app. No caller API key is required.</p>
        <Code value={`GET ${endpoint}?locality=Mulanje&country=Malawi`} />
        <p className="text-sm text-muted-foreground">The guaranteed public path is <span className="break-all font-mono">{publicEndpoint}</span>. Use this path for external tools if site access restrictions are enabled.</p>
        <p className="mt-3 text-sm">Uncached lookups require the app’s GeoNames account to have web services enabled. App and API searches share the same cache safeguards and upstream allowance.</p>
      </section>
      <section><h2 className="font-display text-xl">Parameters</h2><dl className="mt-3 space-y-3 text-sm">
        <div><dt className="font-mono font-medium">locality</dt><dd>Required text, 1–300 characters after trimming. URL-encode the value.</dd></div>
        <div><dt className="font-mono font-medium">country</dt><dd>Optional country name or ISO two-letter code, up to 100 characters. Every search and fallback is constrained to this country.</dd></div>
      </dl></section>
      <section><h2 className="font-display text-xl">Example response</h2><p className="mt-2 text-sm text-muted-foreground">Illustrative values, not a verified gazetteer record; actual names, coordinates, extent and record IDs come from the configured service.</p><Code value={JSON.stringify(example, null, 2)} />
        <p className="text-sm">The best GeoNames-ranked match is at the top level, with up to three further candidates in <code>alternatives</code>. Where GeoNames includes a bounding box, uncertainty is the radius from the gazetteer point to its farthest corner, in metres. Otherwise <code>coordinateUncertaintyInMeters</code> is null even for an <code>ok</code> result. GeoNames does not provide place polygons here; offsets and elevation are not interpreted by the API.</p>
        <p className="mt-3 text-sm"><code>score</code> is a 0–100 text-overlap heuristic for the actual search string, not a probability or verified confidence. Check alternatives and sources before accepting results.</p>
      </section>
      <section><h2 className="font-display text-xl">Statuses, caching and limits</h2><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
        <li>Every GET response produced by the API uses HTTP 200 JSON. Check <code>status</code>: <code>ok</code>, <code>no_match</code>, <code>error</code>, or <code>rate_limited</code>.</li>
        <li>Without a match, coordinate, uncertainty, match, source and score fields are null; alternatives are empty.</li>
        <li><code>rate_limited</code> includes <code>retryAfterSeconds</code>. Wait that long, then retry the same URL.</li>
        <li>Successful and no-match results are permanently cached by trimmed, lowercased locality and country. Cache hits do not consume the IP allowance or call the gazetteer.</li>
        <li>Uncached requests have a fixed 60-per-minute allowance per hashed IP. All app and API calls share GeoNames limits of 1,000 credits per UTC hour and 10,000 per UTC day, with at least 1.1 seconds between calls. Each search or fallback uses one credit. Upstream account usage elsewhere can reduce availability further.</li>
        <li>Monitoring stores timestamp, salted SHA-256 IP hash, query and status; never the raw IP. Do not send personal or confidential locality data. Limiter rows older than one hour are cleaned automatically.</li>
        <li>CORS allows all origins. Hosting outages or access restrictions outside the API can still return other HTTP statuses.</li>
      </ul></section>
      <section><h2 className="font-display text-xl">Fair use</h2><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
        <li>Up to 60 new lookups per minute per hashed IP. Previously seen queries are served from cache and do not count towards this limit. Users sharing an IP also share the allowance.</li>
        <li>Please check results before use. Gazetteer matches are suggestions, not verified georeferences.</li>
      </ul></section>
      <section><h2 className="font-display text-xl">Using with OpenRefine</h2><ol className="mt-3 list-decimal space-y-3 pl-5 text-sm">
        <li>Open your project. You need a locality column and, optionally, a country column.</li>
        <li>On the locality column choose <strong>Edit column → Add column by fetching URLs…</strong>.</li>
        <li>Name the new column (e.g. <code>georef_json</code>), set <strong>Throttle delay</strong> to <strong>1500 milliseconds</strong>, and enter this GREL expression, changing <code>country</code> to the name of your country column. If you have no country column, use the shorter expression.</li>
      </ol><Code value={refine} /><Code value={`'${publicEndpoint}?locality=' + escape(value, 'url')`} />
        <p className="text-sm">Run a single batch at a time. Increase the delay if the configured gazetteer requires it. If site access restrictions apply, replace the URL with the guaranteed public endpoint shown above.</p>
        <ol start={4} className="mt-3 list-decimal space-y-3 pl-5 text-sm"><li>On <code>georef_json</code> choose <strong>Edit column → Add column based on this column…</strong> once for each field:</li></ol>
        <div className="mt-3 overflow-x-auto"><table className="w-full border-collapse text-left text-sm"><thead><tr className="border-b border-border"><th className="py-2 pr-4">New column</th><th className="py-2">GREL expression</th></tr></thead><tbody>{[
          ["decimalLatitude", "value.parseJson().decimalLatitude"], ["decimalLongitude", "value.parseJson().decimalLongitude"], ["coordinateUncertaintyInMeters", "value.parseJson().coordinateUncertaintyInMeters"], ["matchedName", "value.parseJson().matchedName"], ["georef_status", "value.parseJson().status"],
        ].map(([name, expression]) => <tr key={name} className="border-b border-border"><td className="py-2 pr-4 font-mono text-xs">{name}</td><td className="py-2 font-mono text-xs">{expression}</td></tr>)}</tbody></table></div>
        <ol start={5} className="mt-3 list-decimal pl-5 text-sm"><li>Use a <strong>text facet</strong> on <code>georef_status</code> to review <code>no_match</code>, <code>rate_limited</code> and <code>error</code> rows. Wait <code>retryAfterSeconds</code>, select rate-limited rows in the facet, then re-run step 2 on just those rows.</li></ol>
        <p className="mt-3 text-sm text-muted-foreground">Tip: clean and standardise locality strings first (trim whitespace, cluster variants). It improves matches, and identical strings hit the cache.</p>
      </section>
      <section><h2 className="font-display text-xl">Using with R</h2><Code value={`library(httr2)\nresp <- request("${endpoint}") |>\n  req_url_query(locality = "Mulanje", country = "Malawi") |>\n  req_throttle(rate = 40 / 60) |>\n  req_perform() |>\n  resp_body_json()\nresp$decimalLatitude`} /><p className="text-sm text-muted-foreground">Check <code>resp$status</code> before accepting coordinates. Use the guaranteed public endpoint if site access restrictions are enabled.</p></section>
      <section className="border-t border-border pt-5 text-xs text-muted-foreground">Data © <a className="text-primary underline" href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>, CC BY 4.0; provided without an accuracy warranty. <a className="text-primary underline" href="https://www.geonames.org/export/" target="_blank" rel="noreferrer">GeoNames terms and free-service limits</a>. Map tiles retain their own provider attribution.</section>
    </main>
  </div>;
}