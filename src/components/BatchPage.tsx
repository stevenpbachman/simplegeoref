import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, Download, ExternalLink, Layers, Loader2, MapPin, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AiSettings } from "./AiSettings";
import { loadOrSettings, saveOrSettings, FREE_ROUTER, type OrSettings } from "@/lib/openrouter";
import { GeoreferenceWorkspace } from "./GeoreferenceWorkspace";
import { countries, findCountry } from "@/lib/countries";
import { downloadCsv } from "@/lib/download";
import { DARWIN_CORE_FIELDS } from "@/lib/darwin-core";
import { BATCH_REVIEWS_KEY, OCCURRENCE_PAGE_SIZE, reviewedBatchCsv, hasCoordinates, occurrenceElevation, occurrenceInitial, occurrenceLocality, occurrenceYear, searchOccurrences, searchSpecies, withOriginalRemarks, type Occurrence, type Review, type ReviewSubmission, type SavedBatchReview, type Species } from "@/lib/batch";

type Column = { key: string; label: string; value: (row: Occurrence, review?: Review) => string | number };
const columns: Column[] = [
  { key: "locality", label: "Locality", value: (r, s) => s?.standard.verbatimLocality ?? occurrenceLocality(r) },
  { key: "catalogNumber", label: "Catalogue number", value: (r) => r.catalogNumber ?? "" },
  { key: "recordedBy", label: "Collector", value: (r) => r.recordedBy ?? "" },
  { key: "recordNumber", label: "Collector number", value: (r) => r.recordNumber ?? "" },
  { key: "year", label: "Collection year", value: occurrenceYear },
  { key: "country", label: "Country", value: (r, s) => s?.standard.country ?? r.country ?? r.countryCode ?? "" },
  { key: "stateProvince", label: "State / province", value: (r) => r.stateProvince ?? "" },
  { key: "county", label: "County / municipality", value: (r) => [r.county, r.municipality].filter(Boolean).join(", ") },
  { key: "elevation", label: "Elevation (m)", value: (r, s) => { const e = occurrenceElevation(r); return s ? [s.standard.minimumElevationInMeters, s.standard.maximumElevationInMeters].filter(Boolean).join("–") : e ? `${e.min}–${e.max}` : r.verbatimElevation ?? ""; } },
  { key: "latitude", label: "Latitude", value: (r, s) => s ? s.standard.decimalLatitude === "" ? "" : Number(s.standard.decimalLatitude) : r.decimalLatitude ?? "" },
  { key: "longitude", label: "Longitude", value: (r, s) => s ? s.standard.decimalLongitude === "" ? "" : Number(s.standard.decimalLongitude) : r.decimalLongitude ?? "" },
  { key: "uncertainty", label: "Uncertainty (m)", value: (r, s) => s ? s.radius ?? "" : r.coordinateUncertaintyInMeters ?? "" },
  { key: "institution", label: "Institution", value: (r) => r.institutionCode ?? "" },
  { key: "date", label: "Date", value: (r) => r.eventDate?.split("T")[0] ?? "" },
  { key: "basis", label: "Record type", value: (r) => r.basisOfRecord?.replaceAll("_", " ") ?? "" },
  { key: "remarks", label: "GeoRef remarks", value: (r, s) => s?.standard.georeferenceRemarks ?? r.georeferenceRemarks ?? "" },
  ...DARWIN_CORE_FIELDS.filter((field) => !["verbatimLocality", "country", "decimalLatitude", "decimalLongitude", "coordinateUncertaintyInMeters", "minimumElevationInMeters", "maximumElevationInMeters", "georeferenceRemarks"].includes(field)).map((field): Column => ({ key: `dwc-${field}`, label: field, value: (r, s) => s ? s.standard[field] ?? "" : r[field] ?? "" })),
];

export function BatchPage() {
  const [query, setQuery] = useState("");
  const [countryInput, setCountryInput] = useState("");
  const [species, setSpecies] = useState<Species[]>([]);
  const [selected, setSelected] = useState<Species | null>(null);
  const [country, setCountry] = useState("");
  const [rows, setRows] = useState<Occurrence[]>([]);
  const [count, setCount] = useState(0);
  const [offset, setOffset] = useState(0);
  const [end, setEnd] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const [active, setActive] = useState<Occurrence | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const tableScroll = useRef({ top: 0, left: 0 });
  const [reviews, setReviews] = useState<Record<string, SavedBatchReview>>({});
  const [sort, setSort] = useState({ key: "locality", direction: 1 });
  const [ai, setAi] = useState<OrSettings>({ key: "", model: FREE_ROUTER });
  const [aiEnabled, setAiEnabled] = useState(true);
  useEffect(() => {
    if (!active && table.current) {
      table.current.scrollTop = tableScroll.current.top;
      table.current.scrollLeft = tableScroll.current.left;
    }
  }, [active]);
  useEffect(() => {
    setAi(loadOrSettings());
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        const valid: Record<string, SavedBatchReview> = {};
        for (const [key, value] of Object.entries(stored)) {
          if (!value || typeof value !== "object") continue;
          if ("occurrence" in value && "review" in value && "status" in value) valid[key] = value as SavedBatchReview;
          else if ("standard" in value && "result" in value && "point" in value) {
            const legacy = value as Review;
            valid[key] = { occurrence: { key: Number(key) }, review: legacy, status: legacy.flag === "validated" ? "valid" : legacy.flag === "can_be_improved" ? "not valid · could be improved" : "not valid · good as it gets" };
          }
        }
        setReviews(valid);
      }
    } catch { toast.error("Saved batch reviews could not be read."); }
  }, []);

  const load = async (taxon: Species, pageOffset: number, iso: string) => {
    setBusy(true); setError("");
    try {
      const page = await searchOccurrences(taxon.key, pageOffset, iso);
      setRows(page.results); setCount(page.count); setOffset(pageOffset); setEnd(page.endOfRecords); setSelected(taxon); setCountry(iso); setSpecies([]);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load GBIF occurrences."); }
    finally { setBusy(false); }
  };
  const search = async () => {
    if (busy || !query.trim()) return;
    const c = findCountry(countryInput);
    if (countryInput.trim() && !c) { setError("Choose a country from the suggestions, or leave Country blank."); return; }
    setBusy(true); setError("");
    try {
      const matches = await searchSpecies(query);
      setSearched(true);
      if (matches.length === 1 && matches[0]) await load(matches[0], 0, c?.code ?? "");
      else { setSpecies(matches); setRows([]); setSelected(null); setCount(0); setCountry(c?.code ?? ""); }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not search GBIF."); }
    finally { setBusy(false); }
  };
  const sorted = useMemo(() => {
    const column = columns.find((c) => c.key === sort.key);
    return [...rows].sort((a, b) => {
      if (!column) return 0;
      const x = column.value(a, reviews[String(a.key)]?.review ?? undefined), y = column.value(b, reviews[String(b.key)]?.review ?? undefined);
      return sort.direction * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true }));
    });
  }, [rows, reviews, sort]);
  const save = (submission: ReviewSubmission) => {
    if (!active) return;
    const saved: SavedBatchReview = { ...submission, occurrence: active, ...(selected ? { taxonKey: selected.key } : {}), review: submission.review ? { ...submission.review, standard: withOriginalRemarks(active, submission.review.standard) } : null };
    const next = { ...reviews, [String(active.key)]: saved };
    try { localStorage.setItem(BATCH_REVIEWS_KEY, JSON.stringify(next)); }
    catch { toast.error("Could not save this review. Browser storage may be full; keep this page open and try again."); return; }
    setReviews(next); setAi(loadOrSettings()); setActive(null); toast.success("Review saved locally");
  };
  const pendingRows = sorted.filter((row) => !reviews[String(row.key)]);
  const savedRows = Object.values(reviews).filter((saved) => saved.taxonKey === selected?.key || rows.some((row) => row.key === saved.occurrence.key)).map((saved) => ({ ...saved, occurrence: rows.find((row) => row.key === saved.occurrence.key) ?? saved.occurrence }));
  const reviewedRows = [...savedRows].sort((a, b) => {
    const column = columns.find((c) => c.key === sort.key);
    if (!column) return 0;
    return sort.direction * String(column.value(a.occurrence, a.review ?? undefined)).localeCompare(String(column.value(b.occurrence, b.review ?? undefined)), "en", { numeric: true });
  });

  const activeDecision = active ? reviews[String(active.key)] : undefined;
  if (active) return <GeoreferenceWorkspace key={active.key} original={active} initial={{ ...occurrenceInitial(active, reviews[String(active.key)]?.review ?? undefined), aiEnabled }} {...(activeDecision ? { savedStatus: activeDecision.status } : {})} onSave={save} onCancel={() => { setAi(loadOrSettings()); setActive(null); }} recordLabel={`${active.catalogNumber ?? active.key} · ${active.scientificName ?? selected?.scientificName ?? "GBIF occurrence"}`} />;

  return <div className="flex min-h-dvh flex-col bg-background md:h-dvh md:overflow-hidden">
    <header className="shrink-0 border-b border-border">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3"><Layers className="h-6 w-6 text-primary" /><div><h1 className="font-display text-2xl">GBIF batch review</h1><p className="text-xs text-muted-foreground">Species occurrences</p></div></div>
        <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-sm font-medium"><Switch aria-label="Use AI for batch georeferencing" checked={aiEnabled && !!ai.key} disabled={!ai.key || busy} onCheckedChange={setAiEnabled} />AI</label><AiSettings value={ai} onSave={(s) => { setAi(s); saveOrSettings(s); }} /><Button asChild variant="outline" size="sm"><Link to="/"><MapPin />Single search</Link></Button></div>
      </div>
    </header>
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-4 md:min-h-0">
      <form className="flex shrink-0 flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input aria-label="Species name" value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} placeholder="Species name, e.g. Impatiens walleriana" disabled={busy} className="min-w-0 basis-full rounded-md border border-input bg-card px-3 py-3 text-base outline-hidden focus:ring-2 focus:ring-ring sm:basis-0 sm:flex-1" />
        <input aria-label="Occurrence country" list="batch-countries" value={countryInput} onChange={(e) => setCountryInput(e.target.value)} onBlur={() => { const c = findCountry(countryInput); if (c) setCountryInput(c.name); }} placeholder="Country (optional)" disabled={busy} className="min-w-0 flex-1 rounded-md border border-input bg-card px-3 py-3 text-sm outline-hidden focus:ring-2 focus:ring-ring sm:max-w-56" />
        <datalist id="batch-countries">{countries.map((c) => <option key={c.code} value={c.name} />)}</datalist>
        <Button type="submit" className="h-auto" disabled={busy || !query.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Search />}Search GBIF</Button>
      </form>
      {error && <p role="alert" className="shrink-0 text-sm text-destructive">{error}</p>}
      {species.length > 0 && <section aria-label="Species matches" className="min-h-0 overflow-y-auto"><h2 className="mb-3 font-display text-lg">Species matches</h2><div className="divide-y divide-border border-y border-border">{species.map((s) => <div key={s.key} className="flex items-center justify-between gap-3 py-3"><div><p className="font-medium italic">{s.scientificName}</p><p className="text-xs text-muted-foreground">{s.rank} · {s.status ?? "GBIF taxon"}</p></div><Button disabled={busy} variant="outline" onClick={() => void load(s, 0, country)}>Occurrences<ArrowRight /></Button></div>)}</div></section>}
      {!selected && species.length === 0 && !busy && <div className="py-8"><h2 className="font-display text-xl">{searched ? "No species matches" : "GBIF occurrences"}</h2><p className="mt-2 text-sm text-muted-foreground">{searched ? query : "No species selected"}</p></div>}
      {selected && <>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-display text-xl italic">{selected.scientificName}</h2><p className="text-xs text-muted-foreground">{count.toLocaleString()} occurrences{country ? ` · ${findCountry(country)?.name ?? country}` : ""} · {pendingRows.length} for review on this page · {savedRows.length} reviewed</p></div>
          <Button variant="outline" size="sm" disabled={!savedRows.length} onClick={() => downloadCsv(reviewedBatchCsv(savedRows), "simplegeoref-gbif-reviewed.csv")}><Download />Reviewed CSV</Button>
        </div>
        <div ref={table} className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto md:overflow-hidden" aria-label="Occurrence tables">
          {([{ title: "For review", records: pendingRows }, { title: "Reviewed", records: reviewedRows.map((saved) => saved.occurrence) }]).map(({ title, records }) => <section key={title} aria-label={title} className="flex min-h-0 flex-col md:flex-1">
            <h3 className="sticky left-0 mb-2 font-display text-lg">{title} <span className="text-sm text-muted-foreground">({records.length})</span></h3>
            <div className="min-h-0 max-h-[45dvh] overflow-auto border-y border-border md:max-h-none md:flex-1">
              <table aria-label={title} className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-background"><tr><th scope="col" className="min-w-48 px-3 text-left">Review status</th>{columns.map((column) => <th key={column.key} scope="col" aria-sort={sort.key === column.key ? sort.direction === 1 ? "ascending" : "descending" : "none"} className="border-b border-border text-left font-medium"><Button variant="ghost" size="sm" className="w-full justify-start px-3" onClick={() => setSort({ key: column.key, direction: sort.key === column.key ? -sort.direction : 1 })}>{column.label}{sort.key === column.key ? sort.direction === 1 ? <ArrowUp /> : <ArrowDown /> : <ArrowUpDown className="text-muted-foreground" />}</Button></th>)}<th scope="col" className="sticky right-0 bg-background px-3">Find / validate</th></tr></thead>
                <tbody className="divide-y divide-border">{records.map((row) => { const saved = reviews[String(row.key)]; const review = saved?.review ?? undefined; const action = review || hasCoordinates(row) ? "Validate" : "Find"; return <tr key={row.key} className={saved ? "bg-accent/40" : "bg-card"}><td className="px-3 py-3 align-top">{saved?.status ?? "Unreviewed"}</td>{columns.map((column) => <td key={column.key} className={`px-3 py-3 align-top ${column.key === "locality" ? "min-w-72 max-w-96" : column.key === "remarks" || column.key === "dwc-footprintWKT" ? "min-w-80 max-w-96" : "min-w-32"}`}><div className="max-h-24 overflow-auto break-words">{column.value(row, review) !== "" ? column.value(row, review) : <span className="text-muted-foreground">—</span>}</div>{column.key === "catalogNumber" && <a href={`https://www.gbif.org/occurrence/${row.key}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline">GBIF<ExternalLink className="h-3 w-3" /></a>}</td>)}<td className="sticky right-0 bg-card px-3 py-3 align-top"><Button size="sm" variant={action === "Validate" ? "outline" : "default"} onClick={() => { tableScroll.current = { top: table.current?.scrollTop ?? 0, left: table.current?.scrollLeft ?? 0 }; setActive(row); }} disabled={busy} aria-label={`${action} ${row.catalogNumber ?? row.key}`}><MapPin />{action}</Button></td></tr>; })}</tbody>
              </table>
              {records.length === 0 && <p className="p-4 text-sm text-muted-foreground">{title === "Reviewed" ? "No reviewed records." : "No records for review on this page."}</p>}
            </div>
          </section>)}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{rows.length ? `${offset + 1}–${offset + rows.length}` : "0"} of {count.toLocaleString()} · sorted within this page</span>
          <div className="flex items-center gap-2"><Button variant="outline" size="icon" aria-label="Previous page" disabled={busy || offset === 0} onClick={() => void load(selected, Math.max(0, offset - OCCURRENCE_PAGE_SIZE), country)}><ArrowLeft /></Button><span>Page {Math.floor(offset / OCCURRENCE_PAGE_SIZE) + 1}</span><Button variant="outline" size="icon" aria-label="Next page" disabled={busy || end || offset + rows.length >= count || offset + OCCURRENCE_PAGE_SIZE >= 100000} onClick={() => void load(selected, offset + OCCURRENCE_PAGE_SIZE, country)}><ArrowRight /></Button></div>
        </div>
      </>}
      <footer className="shrink-0 border-t border-border pt-3 text-xs text-muted-foreground">Source: <a href="https://www.gbif.org" target="_blank" rel="noreferrer" className="underline">GBIF</a> · Reviews saved in this browser only. GBIF records are not modified.</footer>
    </main>
  </div>;
}