import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { Copy, Loader2, MapPin, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AiSettings } from "@/components/AiSettings";
import { loadOrSettings, saveOrSettings, FREE_ROUTER, type OrSettings } from "@/lib/openrouter";
import { resolveLocality, type Result } from "@/lib/resolve";
import { circleWkt } from "@/lib/georef";

const LocalityMap = lazy(() => import("@/components/LocalityMap"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Locality Georeferencer — locality text to coordinates" },
      { name: "description", content: "Turn a specimen locality description into decimal latitude and longitude with an uncertainty radius or WKT area." },
      { property: "og:title", content: "Locality Georeferencer" },
      { property: "og:description", content: "Locality text to decimal coordinates with uncertainty, using open AI models and OpenStreetMap." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const EXAMPLES = ["5 km N of Moshi, Kilimanjaro, Tanzania, 1800 m", "Kakamega Forest, Kenya", "12 mi SW of Ubud, Bali, 600–900 ft"];

function copy(text: string, what: string) { void navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`)); }

function Index() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [radius, setRadius] = useState<number | null>(null);
  const [mode, setMode] = useState<"radius" | "circle" | "area">("radius");
  const [band, setBand] = useState({ on: false, min: 500, max: 1500 });
  const [ai, setAi] = useState<OrSettings>({ key: "", model: FREE_ROUTER });
  const [fitKey, setFitKey] = useState("");
  useEffect(() => setAi(loadOrSettings()), []);

  const run = async (text: string) => {
    if (!text.trim()) return;
    setBusy(true); setErr(null);
    try {
      const r = await resolveLocality(text.trim(), ai.key ? ai : null);
      setRes(r); setPoint(r.point); setRadius(r.radius); setFitKey(`${Date.now()}`);
      setMode(r.parsed.is_area && r.areaWkt && !r.parsed.offset ? "area" : "radius");
      if (r.parsed.elevation) setBand({ on: true, min: r.parsed.elevation.min - (r.parsed.elevation.min === r.parsed.elevation.max ? 100 : 0), max: r.parsed.elevation.max + (r.parsed.elevation.min === r.parsed.elevation.max ? 100 : 0) });
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const wkt = point && radius ? (mode === "area" && res?.areaWkt ? res.areaWkt : circleWkt(point, radius)) : "";
  const latlon = point ? `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}` : "";

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <MapPin className="h-6 w-6 shrink-0 text-primary" />
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl leading-none">Locality Georeferencer</h1>
              <p className="mt-1 truncate text-xs text-muted-foreground">Locality text → decimal coordinates with uncertainty</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline">{ai.key ? `AI: ${ai.model}` : "AI off — gazetteer only"}</span>
            <AiSettings value={ai} onSave={(s) => { setAi(s); saveOrSettings(s); }} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-6">
        <form onSubmit={(e) => { e.preventDefault(); void run(q); }} className="flex gap-2">
          <input aria-label="Locality" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. 5 km N of Moshi, Kilimanjaro, Tanzania, 1800 m"
            className="min-w-0 flex-1 rounded-md border border-input bg-card px-4 py-3 text-base shadow-xs outline-hidden focus:ring-3 focus:ring-ring/40" />
          <Button type="submit" size="lg" disabled={busy || !q.trim()} className="h-auto gap-2 px-6">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Find
          </Button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="text-muted-foreground">Try:</span>
          {EXAMPLES.map((ex) => <button key={ex} type="button" onClick={() => { setQ(ex); void run(ex); }} className="rounded-full border border-border px-2 py-0.5 text-muted-foreground hover:bg-accent">{ex}</button>)}
        </div>
        {!ai.key && <p className="mt-3 text-sm text-muted-foreground">Without an OpenRouter key the app uses the best gazetteer match only. Add a key in AI settings to read distances, directions and elevations.</p>}
        {err && <p role="alert" className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}

        <div className="mt-6 grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
          <section aria-label="Result" className="space-y-4">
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
                    {mode === "radius" ? (
                      <div className="mt-3 flex items-end gap-2">
                        <label className="font-mono"><span className="sr-only">Uncertainty radius (m)</span>
                          <input type="number" min={1} value={radius ?? ""} onChange={(e) => setRadius(Math.max(1, Number(e.target.value) || 1))} className="w-36 rounded border border-input bg-background px-2 py-1 text-xl" aria-label="Uncertainty radius (m)" />
                        </label>
                        <span className="pb-1 text-sm text-muted-foreground">m ({((radius ?? 0) / 1000).toFixed(2)} km)</span>
                        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => copy(String(radius), "Radius")}><Copy className="h-3.5 w-3.5" /></Button>
                      </div>
                    ) : (
                      <>
                        <textarea readOnly value={wkt} aria-label="WKT" className="mt-3 h-28 w-full resize-none rounded border border-input bg-background p-2 font-mono text-[11px]" />
                        <Button variant="outline" size="sm" className="mt-1 gap-1.5" onClick={() => copy(wkt, "WKT")}><Copy className="h-3.5 w-3.5" />Copy WKT</Button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            {res && (
              <div className="space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
                <h2 className="font-display text-lg">How it was found</h2>
                <p><span className="text-muted-foreground">Reference place:</span> {res.chosen.name} <span className="text-xs text-muted-foreground">({res.chosen.type})</span></p>
                {res.parsed.offset && <p><span className="text-muted-foreground">Offset:</span> {res.parsed.offset.distance} {res.parsed.offset.unit} {String(res.parsed.offset.direction)}</p>}
                {res.parsed.elevation && <p><span className="text-muted-foreground">Elevation:</span> {res.parsed.elevation.min}–{res.parsed.elevation.max} m (shown as elevation band)</p>}
                {res.reasoning && <p className="text-muted-foreground">{res.reasoning}</p>}
                {res.candidates.length > 1 && (
                  <details><summary className="cursor-pointer text-muted-foreground">{res.candidates.length} gazetteer matches</summary>
                    <ul className="mt-2 space-y-1 text-xs">{res.candidates.map((c, i) => <li key={i} className={c === res.chosen ? "font-medium" : "text-muted-foreground"}>{c.name}</li>)}</ul>
                  </details>
                )}
              </div>
            )}

            <div className="rounded-lg border border-border bg-card p-5 text-sm">
              <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={band.on} onChange={(e) => setBand({ ...band, on: e.target.checked })} />Elevation band</label>
              <div className="mt-2 flex items-center gap-2">
                <input aria-label="Minimum elevation (m)" type="number" value={band.min} onChange={(e) => setBand({ ...band, min: Number(e.target.value) })} className="w-24 rounded border border-input bg-background px-2 py-1" />
                <span>–</span>
                <input aria-label="Maximum elevation (m)" type="number" value={band.max} onChange={(e) => setBand({ ...band, max: Number(e.target.value) })} className="w-24 rounded border border-input bg-background px-2 py-1" />
                <span className="text-muted-foreground">m</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Shades terrain inside the band in orange.</p>
            </div>
          </section>

          <section className="h-[70vh] min-h-[480px] overflow-hidden rounded-lg border border-border">
            <ClientOnly fallback={<div className="h-full w-full bg-muted" />}>
              <Suspense fallback={<div className="h-full w-full bg-muted" />}>
                <LocalityMap point={point} radius={radius} area={mode === "area" ? res?.areaWkt ?? null : null} candidates={res?.candidates ?? []} band={band} fitKey={fitKey}
                  onMove={(lat, lng) => setPoint({ lat, lng })} onRadius={(m) => { setRadius(m); if (mode === "area") setMode("circle"); }} />
              </Suspense>
            </ClientOnly>
          </section>
        </div>
        <p className="mt-6 text-xs text-muted-foreground">Gazetteer: OpenStreetMap Nominatim. Uncertainty follows the point-radius method: place extent + distance precision + direction precision.</p>
      </main>
    </div>
  );
}
