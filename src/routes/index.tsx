import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { Copy, Loader2, MapPin, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AiSettings } from "@/components/AiSettings";
import { loadOrSettings, saveOrSettings, FREE_ROUTER, type OrSettings } from "@/lib/openrouter";
import { resolveLocality, type Result } from "@/lib/resolve";
import { circleWkt } from "@/lib/georef";
import { countries, findCountry } from "@/lib/countries";

const LocalityMap = lazy(() => import("@/components/LocalityMap"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Locality Georeferencer — locality text to coordinates" },
      { name: "description", content: "Turn a specimen locality description into decimal latitude and longitude with an uncertainty radius or WKT area." },
      { property: "og:title", content: "Locality Georeferencer" },
      { property: "og:description", content: "Locality text to decimal coordinates with uncertainty, using open AI models and GeoNames." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function copy(text: string, what: string) { void navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`)); }

function Index() {
  const [q, setQ] = useState("");
  const [countryInput, setCountryInput] = useState("");
  const [searchedCountry, setSearchedCountry] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [radius, setRadius] = useState<number | null>(null);
  const [mode, setMode] = useState<"radius" | "circle" | "area">("radius");
  const [band, setBand] = useState({ on: false, min: 500, max: 1500 });
  const [ai, setAi] = useState<OrSettings>({ key: "", model: FREE_ROUTER });
  const [aiEnabled, setAiEnabled] = useState(true);
  const useAi = aiEnabled && !!ai.key;
  const [fitKey, setFitKey] = useState("");
  useEffect(() => setAi(loadOrSettings()), []);

  const run = async (text: string) => {
    if (!text.trim()) return;
    const country = findCountry(countryInput);
    if (countryInput.trim() && !country) { setErr("Choose a country from the suggestions, or leave Country blank."); return; }
    setBusy(true); setErr(null);
    try {
      const r = await resolveLocality(text.trim(), useAi ? ai : null, band.on ? { min: band.min, max: band.max } : null, country);
      setSearchedCountry(country?.name ?? "");
      setRes(r); setPoint(r.point); setRadius(r.radius); setFitKey(`${Date.now()}`);
      setMode(r.parsed.is_area && r.areaWkt && !r.parsed.offset ? "area" : "radius");
      if (r.parsed.elevation) setBand({ on: true, min: r.parsed.elevation.min - (r.parsed.elevation.min === r.parsed.elevation.max ? 100 : 0), max: r.parsed.elevation.max + (r.parsed.elevation.min === r.parsed.elevation.max ? 100 : 0) });
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const wkt = point && radius ? (mode === "area" && res?.areaWkt ? res.areaWkt : circleWkt(point, radius)) : "";
  const latlon = point ? `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}` : "";

  return (
    <div className="flex min-h-dvh flex-col bg-background md:h-dvh md:overflow-hidden">
      <header className="shrink-0 border-b border-border">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <MapPin className="h-6 w-6 shrink-0 text-primary" />
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl leading-none">Locality Georeferencer</h1>
              <p className="mt-1 truncate text-xs text-muted-foreground">Locality text → decimal coordinates with uncertainty</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
             <Button asChild variant="ghost" size="sm"><Link to="/api-help">API</Link></Button>
             <span className="hidden text-xs text-muted-foreground md:inline">{useAi ? `AI: ${ai.model}` : "AI off — gazetteer only"}</span>
             <label className="flex items-center gap-2 text-sm font-medium" title={ai.key ? "Use AI for locality searches" : "Add an OpenRouter key in AI settings to enable AI"}>
               <Switch aria-label="Use AI" checked={useAi} disabled={!ai.key || busy} onCheckedChange={setAiEnabled} />AI
             </label>
            <AiSettings value={ai} onSave={(s) => { setAi(s); saveOrSettings(s); }} />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-3 px-4 py-3 md:min-h-0">
        <form onSubmit={(e) => { e.preventDefault(); void run(q); }} className="flex shrink-0 flex-wrap gap-2">
          <input aria-label="Country" list="country-options" value={countryInput} onChange={(e) => setCountryInput(e.target.value)} onBlur={() => { const c = findCountry(countryInput); if (c) setCountryInput(c.name); }} placeholder="Country (optional)" disabled={busy} className="min-w-0 basis-full rounded-md border border-input bg-card px-3 py-3 text-sm outline-hidden focus:ring-3 focus:ring-ring/40 sm:w-44 sm:basis-auto" />
          <datalist id="country-options">{countries.map((country) => <option key={country.code} value={country.name} />)}</datalist>
          <input aria-label="Locality" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. 5 km N of Moshi, Kilimanjaro, Tanzania, 1800 m"
             className="min-w-0 basis-full rounded-md border border-input bg-card px-4 py-3 text-base shadow-xs outline-hidden focus:ring-3 focus:ring-ring/40 sm:basis-0 sm:flex-1" />
           <fieldset aria-label="Elevation band (m)" className="flex min-w-0 items-center gap-2 rounded-md border border-input bg-card px-2 py-1 shadow-xs">
             <span className="text-xs font-medium text-muted-foreground">Elevation<br />(m)</span>
             <label className="block border-l border-border pl-2">
               <span className="block text-xs text-muted-foreground">Min</span>
               <input aria-label="Minimum elevation (m)" type="number" inputMode="decimal" value={band.min} onChange={(e) => setBand({ ...band, min: Number(e.target.value) })} className="elevation-input w-16 bg-transparent py-0.5 text-base outline-hidden focus:ring-2 focus:ring-ring" />
             </label>
             <label className="block border-l border-border pl-2">
               <span className="block text-xs text-muted-foreground">Max</span>
               <input aria-label="Maximum elevation (m)" type="number" inputMode="decimal" value={band.max} onChange={(e) => setBand({ ...band, max: Number(e.target.value) })} className="elevation-input w-16 bg-transparent py-0.5 text-base outline-hidden focus:ring-2 focus:ring-ring" />
             </label>
           </fieldset>
          <Button type="submit" size="lg" disabled={busy || !q.trim()} className="h-auto gap-2 px-6">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Find
          </Button>
        </form>
        {err && <p role="alert" className="shrink-0 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}

        <div className="grid flex-1 gap-4 md:min-h-0 md:grid-cols-[300px_minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)]">
          <section aria-label="Result" className="order-2 space-y-4 md:order-1 md:min-h-0 md:overflow-y-auto md:pr-1">
            <div className="rounded-lg border border-border bg-card p-5">
              <h2 className="font-display text-lg">Result</h2>
              {!point ? <p className="mt-2 text-sm text-muted-foreground">Enter a locality to get coordinates. Click or drag on the map to adjust.</p> : (
                <>
                  <dl className="mt-3 grid grid-cols-2 gap-3 font-mono">
                    <div><dt className="text-xs text-muted-foreground">Latitude</dt><dd className="text-xl" data-testid="lat">{point.lat.toFixed(6)}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Longitude</dt><dd className="text-xl" data-testid="lng">{point.lng.toFixed(6)}</dd></div>
                  </dl>
                  <Button variant="outline" size="sm" className="mt-3 gap-1.5" onClick={() => copy(latlon, "Coordinates")}><Copy className="h-3.5 w-3.5" />Copy lat, lon</Button>

                  <div className="mt-5 border-t border-border pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-medium">Uncertainty</h3>
                      <div role="tablist" className="flex rounded-md border border-border p-0.5 text-xs">
                        {([["radius", "Radius"], ["circle", "WKT circle"], ...(res?.areaWkt ? [["area", "WKT area"]] : [])] as [typeof mode, string][]).map(([k, l]) => (
                          <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`rounded px-2 py-1 ${mode === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{l}</button>
                        ))}
                      </div>
                    </div>
                    {radius === null && <p className="mt-2 text-xs text-muted-foreground">Uncertainty unavailable: the GeoNames record has no place extent. WKT requires a radius.</p>}
                    {mode === "radius" ? (
                      <div className="mt-3 flex items-end gap-2">
                        <label className="font-mono"><span className="sr-only">Uncertainty radius (m)</span>
                          <input type="number" min={1} value={radius ?? ""} onChange={(e) => setRadius(e.target.value === "" ? null : Math.max(1, Number(e.target.value) || 1))} className="w-36 rounded border border-input bg-background px-2 py-1 text-xl" aria-label="Uncertainty radius (m)" />
                        </label>
                        <span className="pb-1 text-sm text-muted-foreground">{radius === null ? "m" : `m (${(radius / 1000).toFixed(2)} km)`}</span>
                        <Button variant="ghost" size="sm" className="ml-auto" disabled={radius === null} onClick={() => copy(String(radius), "Radius")}><Copy className="h-3.5 w-3.5" /></Button>
                      </div>
                    ) : (
                      <>
                        <textarea readOnly value={wkt} aria-label="WKT" className="mt-3 h-28 w-full resize-none rounded border border-input bg-background p-2 font-mono text-[11px]" />
                        <Button variant="outline" size="sm" className="mt-1 gap-1.5" disabled={!wkt} onClick={() => copy(wkt, "WKT")}><Copy className="h-3.5 w-3.5" />Copy WKT</Button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            {res && (
              <div className="space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
                <h2 className="font-display text-lg">How it was found</h2>
                <dl className="space-y-2">
                  <div><dt className="text-xs text-muted-foreground">Method</dt>
                    <dd>{res.usedAi ? <>AI-assisted: open model <span className="font-mono text-xs">{res.model}</span> via OpenRouter parsed the text and chose the reference place; coordinates come from the gazetteer, never the model.</> : "Gazetteer only: best text match from the gazetteer (no AI)."}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Gazetteer source</dt>
                    <dd><a href="https://www.geonames.org/" target="_blank" rel="noreferrer" className="text-primary underline">GeoNames</a> · <span className="text-xs text-muted-foreground">{res.licence}</span></dd></div>
                  {searchedCountry && <div><dt className="text-xs text-muted-foreground">Country constraint</dt><dd>{searchedCountry}</dd></div>}
                  <div><dt className="text-xs text-muted-foreground">Reference place</dt>
                    <dd>{res.chosen.recordUrl ? <a href={res.chosen.recordUrl} target="_blank" rel="noreferrer" className="text-primary underline">{res.chosen.name}</a> : res.chosen.name} <span className="text-xs text-muted-foreground">({res.chosen.type})</span>
                      <div className="font-mono text-xs text-muted-foreground">{res.chosen.lat.toFixed(5)}, {res.chosen.lng.toFixed(5)}</div></dd></div>
                  <div><dt className="text-xs text-muted-foreground">Gazetteer searches</dt>
                    <dd><ul className="list-disc pl-4 text-xs">{res.queriesTried.map((t) => <li key={t}>{t}</li>)}</ul></dd></div>
                  {res.parsed.offset && <div><dt className="text-xs text-muted-foreground">Offset applied</dt><dd>{res.parsed.offset.distance} {res.parsed.offset.unit} {String(res.parsed.offset.direction)} of the reference place</dd></div>}
                  {res.parsed.elevation && <div><dt className="text-xs text-muted-foreground">Elevation</dt><dd>{res.parsed.elevation.min}–{res.parsed.elevation.max} m (shown as elevation band)</dd></div>}
                  <div><dt className="text-xs text-muted-foreground">Uncertainty</dt><dd>{res.radius === null ? "Unavailable: GeoNames supplies a coordinate but no bounding box for this record; no place extent or full point-radius uncertainty can be inferred." : <>Point-radius method: extent of the reference place{res.parsed.offset ? " + distance precision + direction precision" : ""} = {res.radius.toLocaleString()} m</>}</dd></div>
                  {res.reasoning && <div><dt className="text-xs text-muted-foreground">{res.usedAi ? "AI reasoning" : "Note"}</dt><dd>{res.reasoning}</dd></div>}
                  {res.evidence.length > 0 && <div><dt className="text-xs text-muted-foreground">Evidence used</dt><dd><ul className="list-disc pl-4 text-xs">{res.evidence.map((t, i) => <li key={i}>{t}</li>)}</ul></dd></div>}
                  {res.parsed.notes && <div><dt className="text-xs text-muted-foreground">Parsing notes</dt><dd className="text-xs">{res.parsed.notes}</dd></div>}
                </dl>
                {res.candidates.length > 1 && (
                  <details><summary className="cursor-pointer text-muted-foreground">{res.candidates.length} gazetteer matches considered</summary>
                    <ul className="mt-2 space-y-1 text-xs">{res.candidates.map((c, i) => <li key={i} className={c === res.chosen ? "font-medium" : "text-muted-foreground"}>{c.recordUrl ? <a href={c.recordUrl} target="_blank" rel="noreferrer" className="underline">{c.name}</a> : c.name} ({c.type})</li>)}</ul>
                  </details>
                )}
              </div>
            )}

          </section>

          <section aria-label="Locality map" className="relative isolate z-0 order-1 h-[55dvh] min-h-64 overflow-hidden rounded-lg border border-border md:order-2 md:h-full md:min-h-0">
            <label className="absolute bottom-7 left-3 z-[1000] flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-md border border-border bg-card/95 px-3 py-1.5 text-xs font-medium shadow-sm">
              <input type="checkbox" checked={band.on} onChange={(e) => setBand({ ...band, on: e.target.checked })} />Elevation band {band.min}–{band.max} m
            </label>
            <ClientOnly fallback={<div className="h-full w-full bg-muted" />}>
              <Suspense fallback={<div className="h-full w-full bg-muted" />}>
                <LocalityMap point={point} radius={radius} area={mode === "area" ? res?.areaWkt ?? null : null} candidates={res?.candidates ?? []} band={band} fitKey={fitKey}
                  onMove={(lat, lng) => setPoint({ lat, lng })} onRadius={(m) => { setRadius(m); if (mode === "area") setMode("circle"); }} />
              </Suspense>
            </ClientOnly>
          </section>
        </div>
      </main>
    </div>
  );
}
