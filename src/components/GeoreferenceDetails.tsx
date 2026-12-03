import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DARWIN_CORE_FIELDS, darwinCoreCsv, standardResultsText, type DarwinCoreRow } from "@/lib/darwin-core";
import { downloadCsv } from "@/lib/download";
import type { Result } from "@/lib/resolve";
import { OSM_ATTRIBUTION, OSM_COPYRIGHT_URL } from "@/lib/osm";

export function GeoreferenceDetails({ result: res, country, standard }: { result: Result; country: string; standard: DarwinCoreRow }) {
  const original = res.chosen.type === "gbif/occurrence";
  const copyStandard = () => void navigator.clipboard.writeText(standardResultsText(standard)).then(() => toast.success("Standard results copied")).catch(() => toast.error("Could not copy standard results"));
  return <Tabs defaultValue="method" className="rounded-lg border border-border bg-card text-sm">
    <TabsList aria-label="Result details" className="grid h-12 w-full grid-cols-2 rounded-b-none border-b border-border p-1">
      <TabsTrigger value="method" className="h-full min-w-0 whitespace-normal px-2 text-xs leading-tight">How it was found</TabsTrigger>
      <TabsTrigger value="standard" className="h-full min-w-0 whitespace-normal px-2 text-xs leading-tight">Standard results</TabsTrigger>
    </TabsList>
    <TabsContent value="method" className="m-0 space-y-3 p-5">
      <dl className="space-y-2">
        <div><dt className="text-xs text-muted-foreground">Method</dt><dd>{original ? "Review of existing GBIF specimen coordinates; no gazetteer or AI lookup." : res.usedAi ? <>AI-assisted: open model <span className="font-mono text-xs">{res.model}</span> via OpenRouter parsed the text and chose the reference place; coordinates come from the gazetteer, never the model.</> : "Gazetteer only: best text match from the gazetteer (no AI)."}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{original ? "Original source" : "Gazetteer source"}</dt><dd>{original ? standard.georeferenceSources || "GBIF occurrence; original georeference source not supplied" : <><a href="https://nominatim.openstreetmap.org/" target="_blank" rel="noreferrer" className="text-primary underline">Nominatim / OpenStreetMap</a> · <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline">{OSM_ATTRIBUTION}</a> · ODbL</>}</dd></div>
        {res.timing && <div><dt className="text-xs text-muted-foreground">Search time</dt><dd>{(res.timing.totalMs / 1000).toFixed(2)} s total<dl className="mt-1 text-xs text-muted-foreground">{res.usedAi && <div>AI parsing: {(res.timing.parseMs / 1000).toFixed(2)} s · candidate selection: {(res.timing.pickMs / 1000).toFixed(2)} s</div>}<div>Gazetteer: {(res.timing.gazetteerMs / 1000).toFixed(2)} s{res.timing.cached === true ? " · cache hit" : res.timing.cached === false ? " · provider lookup" : ""}</div></dl></dd></div>}
        {country && <div><dt className="text-xs text-muted-foreground">Country constraint</dt><dd>{country}</dd></div>}
        <div><dt className="text-xs text-muted-foreground">Reference place</dt><dd>{res.chosen.recordUrl ? <a href={res.chosen.recordUrl} target="_blank" rel="noreferrer" className="text-primary underline">{res.chosen.name}</a> : res.chosen.name} <span className="text-xs text-muted-foreground">({res.chosen.type})</span><div className="font-mono text-xs text-muted-foreground">{res.chosen.lat.toFixed(5)}, {res.chosen.lng.toFixed(5)}</div></dd></div>
        {!original && <div><dt className="text-xs text-muted-foreground">Gazetteer searches</dt><dd><ul className="list-disc pl-4 text-xs">{res.queriesTried.map((t) => <li key={t}>{t}</li>)}</ul></dd></div>}
        {res.parsed.offset && <div><dt className="text-xs text-muted-foreground">Offset applied</dt><dd>{res.parsed.offset.distance} {res.parsed.offset.unit} {String(res.parsed.offset.direction)} of the reference place</dd></div>}
        {res.parsed.elevation && <div><dt className="text-xs text-muted-foreground">Elevation</dt><dd>{res.parsed.elevation.min}–{res.parsed.elevation.max} m (shown as elevation band)</dd></div>}
        <div><dt className="text-xs text-muted-foreground">Uncertainty</dt><dd>{original ? res.radius === null ? "Not supplied in the original GBIF record." : `${res.radius.toLocaleString()} m supplied in the original GBIF record.` : res.radius === null ? "Unavailable: the gazetteer supplies no bounding box for this record; no place extent or full point-radius uncertainty can be inferred." : <>Point-radius method: extent of the reference place{res.parsed.offset ? " + distance precision + direction precision" : ""} = {res.radius.toLocaleString()} m</>}</dd></div>
        {res.reasoning && <div><dt className="text-xs text-muted-foreground">{res.usedAi ? "AI reasoning" : "Note"}</dt><dd>{res.reasoning}</dd></div>}
        {res.evidence.length > 0 && <div><dt className="text-xs text-muted-foreground">Evidence used</dt><dd><ul className="list-disc pl-4 text-xs">{res.evidence.map((t, i) => <li key={i}>{t}</li>)}</ul></dd></div>}
        {res.parsed.notes && <div><dt className="text-xs text-muted-foreground">Parsing notes</dt><dd className="text-xs">{res.parsed.notes}</dd></div>}
      </dl>
      {res.candidates.length > 1 && <details><summary className="cursor-pointer text-muted-foreground">{res.candidates.length} gazetteer matches considered</summary><ul className="mt-2 space-y-1 text-xs">{res.candidates.map((c, i) => <li key={i} className={c === res.chosen ? "font-medium" : "text-muted-foreground"}>{c.recordUrl ? <a href={c.recordUrl} target="_blank" rel="noreferrer" className="underline">{c.name}</a> : c.name} ({c.type})</li>)}</ul></details>}
    </TabsContent>
    <TabsContent value="standard" className="m-0 p-4">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={copyStandard}><Copy />Copy</Button>
        <Button variant="outline" size="sm" onClick={() => downloadCsv(darwinCoreCsv(standard), "simplegeoref-darwin-core.csv")}><Download />Download CSV</Button>
      </div>
      <dl className="divide-y divide-border" aria-label="Darwin Core standard results">
        {DARWIN_CORE_FIELDS.map((field) => <div key={field} className="min-w-0 py-2.5 first:pt-0">
          <dt className="break-all font-mono text-xs text-muted-foreground">{field}</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">{standard[field] || <span className="font-sans text-muted-foreground">—</span>}</dd>
        </div>)}
      </dl>
    </TabsContent>
  </Tabs>;
}