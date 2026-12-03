import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Download, Layers, Loader2, MapPin, Search, Square, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AiSettings } from "./AiSettings";
import { loadOrSettings, saveOrSettings, FREE_ROUTER, type OrSettings } from "@/lib/openrouter";
import { GeoreferenceWorkspace } from "./GeoreferenceWorkspace";
import { BatchOccurrenceTable, type BatchColumn } from "./BatchOccurrenceTable";
import { downloadCsv } from "@/lib/download";
import { DARWIN_CORE_FIELDS } from "@/lib/darwin-core";
import { BATCH_REVIEWS_KEY, GBIF_SEARCH_LIMIT, occurrenceTemplateCsv, reviewedBatchCsv, occurrenceElevation, occurrenceInitial, occurrenceLocality, occurrenceYear, searchAllOccurrences, searchSpecies, parseOccurrenceFile, withOriginalRemarks, type Occurrence, type Review, type ReviewSubmission, type SavedBatchReview, type Species } from "@/lib/batch";

const columns: BatchColumn[] = [
  { key: "locality", label: "Locality", value: (r, s) => s?.standard.verbatimLocality ?? occurrenceLocality(r) },
  { key: "latitude", label: "Latitude", value: (r, s) => s ? s.standard.decimalLatitude === "" ? "" : Number(s.standard.decimalLatitude) : r.decimalLatitude ?? "" },
  { key: "longitude", label: "Longitude", value: (r, s) => s ? s.standard.decimalLongitude === "" ? "" : Number(s.standard.decimalLongitude) : r.decimalLongitude ?? "" },
  { key: "recordedBy", label: "Collector", value: (r) => r.recordedBy ?? "" },
  { key: "recordNumber", label: "Number", value: (r) => r.recordNumber ?? "" },
  { key: "catalogNumber", label: "Catalogue number", value: (r) => r.catalogNumber ?? "" },
  { key: "year", label: "Collection year", value: occurrenceYear },
  { key: "country", label: "Country", value: (r, s) => s?.standard.country ?? r.country ?? r.countryCode ?? "" },
  { key: "stateProvince", label: "State / province", value: (r) => r.stateProvince ?? "" },
  { key: "county", label: "County / municipality", value: (r) => [r.county, r.municipality].filter(Boolean).join(", ") },
  { key: "elevation", label: "Elevation (m)", value: (r, s) => { const e = occurrenceElevation(r); return s ? [s.standard.minimumElevationInMeters, s.standard.maximumElevationInMeters].filter(Boolean).join("–") : e ? `${e.min}–${e.max}` : r.verbatimElevation ?? ""; } },
  { key: "uncertainty", label: "Uncertainty (m)", value: (r, s) => s ? s.radius ?? "" : r.coordinateUncertaintyInMeters ?? "" },
  { key: "institution", label: "Institution", value: (r) => r.institutionCode ?? "" },
  { key: "date", label: "Date", value: (r) => r.eventDate?.split("T")[0] ?? "" },
  { key: "basis", label: "Record type", value: (r) => r.basisOfRecord?.replaceAll("_", " ") ?? "" },
  { key: "remarks", label: "GeoRef remarks", value: (r, s) => s?.standard.georeferenceRemarks ?? r.georeferenceRemarks ?? "" },
  ...DARWIN_CORE_FIELDS.filter((field) => !["verbatimLocality", "country", "decimalLatitude", "decimalLongitude", "coordinateUncertaintyInMeters", "minimumElevationInMeters", "maximumElevationInMeters", "georeferenceRemarks"].includes(field)).map((field): BatchColumn => ({ key: `dwc-${field}`, label: field, value: (r, s) => s ? s.standard[field] ?? "" : r[field] ?? "" })),
];

export function BatchPage() {
  const [query, setQuery] = useState("");
  const [species, setSpecies] = useState<Species[]>([]);
  const [selected, setSelected] = useState<Species | null>(null);
  const [tableView, setTableView] = useState("pending");
  const [rows, setRows] = useState<Occurrence[]>([]);
  const [count, setCount] = useState(0);
  const [complete, setComplete] = useState(true);
  const loadController = useRef<AbortController | null>(null);
  useEffect(() => () => loadController.current?.abort(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const [active, setActive] = useState<Occurrence | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const tableScroll = useRef({ top: 0, left: 0 });
  const [reviews, setReviews] = useState<Record<string, SavedBatchReview>>({});
  const [sort, setSort] = useState({ key: "locality", direction: 1 });
  const [ai, setAi] = useState<OrSettings>({ key: "", model: FREE_ROUTER });
  const [aiEnabled, setAiEnabled] = useState(false);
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

  const load = async (taxon: Species) => {
    const controller = new AbortController();
    loadController.current?.abort(); loadController.current = controller;
    setBusy(true); setError(""); setRows([]); setCount(0); setComplete(false);
    setSelected(taxon); setSpecies([]); setTableView("pending");
    tableScroll.current = { top: 0, left: 0 };
    try {
      const page = await searchAllOccurrences(taxon.key, (progress) => {
        setRows(progress.results); setCount(progress.count);
      }, controller.signal);
      setComplete(page.endOfRecords);
      if (!page.endOfRecords) setError(page.count > GBIF_SEARCH_LIMIT
        ? `Batch loading is capped at ${GBIF_SEARCH_LIMIT.toLocaleString()} records for now. This table contains ${page.results.length.toLocaleString()} of ${page.count.toLocaleString()} GBIF matches.`
        : "GBIF stopped returning records before the full total was reached. The table is incomplete.");
    } catch (e) {
      setError(controller.signal.aborted ? "Loading stopped. The table contains only the records loaded so far." : "Loading incomplete. " + (e instanceof Error ? e.message : "Could not load GBIF occurrences."));
    } finally { if (loadController.current === controller) { setBusy(false); loadController.current = null; } }
  };
  const upload = async (file: File) => {
    if (busy) return;
    loadController.current?.abort();
    setError(""); setSpecies([]); setSearched(true); setTableView("pending");
    tableScroll.current = { top: 0, left: 0 };
    try {
      const parsed = parseOccurrenceFile(await file.text(), file.name);
      if (!parsed.length) throw new Error("The file has no specimen rows.");
      let h = 0; for (const c of file.name) h = (h * 31 + c.charCodeAt(0)) | 0;
      setSelected({ key: -Math.abs(h) - 1, scientificName: file.name, rank: "Uploaded file" });
      setRows(parsed); setCount(parsed.length); setComplete(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not read the file."); }
  };
  const search = async () => {
    if (busy || !query.trim()) return;
    setBusy(true); setError("");
    try {
      const matches = await searchSpecies(query);
      setSearched(true); setTableView("pending");
      if (matches.length === 1 && matches[0]) await load(matches[0]);
      else { setSpecies(matches); setRows([]); setSelected(null); setCount(0); }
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
    setReviews(next); setTableView("reviewed"); setAi(loadOrSettings()); setActive(null); toast.success("Review saved locally");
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

  return <div className="flex h-dvh flex-col overflow-hidden bg-background">
    <header className="shrink-0 border-b border-border">
      <div className="mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3"><Layers className="h-6 w-6 text-primary" /><div><h1 className="font-display text-2xl">GBIF batch review</h1><p className="text-xs text-muted-foreground">Species occurrences</p></div></div>
        <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-sm font-medium"><Switch aria-label="Use AI for batch georeferencing" checked={aiEnabled && !!ai.key} disabled={!ai.key || busy} onCheckedChange={setAiEnabled} />AI</label><AiSettings value={ai} onSave={(s) => { setAi(s); saveOrSettings(s); }} /><Button asChild variant="outline" size="sm"><Link to="/"><MapPin />Single search</Link></Button><Button asChild variant="ghost" size="sm"><Link to="/about">About</Link></Button></div>
      </div>
    </header>
    <main className="mx-auto flex min-h-0 w-full flex-1 flex-col gap-3 px-4 py-3">
      <form className="flex shrink-0 flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input aria-label="Species name" value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} placeholder="Species name" disabled={busy} className="min-w-0 basis-full rounded-md border border-input bg-card px-3 py-3 text-base outline-hidden focus:ring-2 focus:ring-ring sm:w-64 sm:basis-auto" />
        <Button type="submit" className="h-auto" disabled={busy || !query.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Search />}Search GBIF</Button>
        <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-3 text-sm font-medium hover:bg-accent ${busy ? "pointer-events-none opacity-50" : ""}`}><Upload className="h-4 w-4" />Upload specimens<input type="file" aria-label="Upload specimen file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} /></label>
        <Button type="button" variant="outline" className="h-auto" onClick={() => downloadCsv(occurrenceTemplateCsv(), "simplegeoref-specimen-template.csv")}><Download />Template CSV</Button>
        {selected && <div className="min-w-0 sm:flex-1"><h2 className={`break-words font-display text-lg ${selected.key > 0 ? "italic" : ""}`}>{selected.scientificName}</h2><p className="text-xs text-muted-foreground">{count.toLocaleString()} {selected.key > 0 ? "occurrences" : "uploaded specimens"} · {pendingRows.length} not reviewed · {savedRows.length} reviewed</p></div>}
      </form>
      {error && <p role="alert" className="shrink-0 text-sm text-destructive">{error}</p>}
      {species.length > 0 && <section aria-label="Species matches" className="min-h-0 overflow-y-auto"><h2 className="mb-3 font-display text-lg">Species matches</h2><div className="divide-y divide-border border-y border-border">{species.map((s) => <div key={s.key} className="flex items-center justify-between gap-3 py-3"><div><p className="font-medium italic">{s.scientificName}</p><p className="text-xs text-muted-foreground">{s.rank} · {s.status ?? "GBIF taxon"}</p></div><Button disabled={busy} variant="outline" onClick={() => void load(s)}>Occurrences<ArrowRight /></Button></div>)}</div></section>}
      {!selected && species.length === 0 && !busy && <div className="py-8"><h2 className="font-display text-xl">{searched ? "No species matches" : "GBIF occurrences"}</h2><p className="mt-2 text-sm text-muted-foreground">{searched ? query : "Search a species, or upload your own specimens as a CSV or tab-separated file using GBIF / Darwin Core column names (e.g. a GBIF download). Download the template CSV for the expected column names and an example row."}</p></div>}
      {selected && <>
        <Tabs value={tableView} onValueChange={setTableView} className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <TabsList aria-label="Review tables"><TabsTrigger value="pending">Not reviewed ({pendingRows.length})</TabsTrigger><TabsTrigger value="reviewed">Reviewed ({reviewedRows.length})</TabsTrigger></TabsList>
          <Button variant="outline" size="sm" disabled={!savedRows.length} onClick={() => downloadCsv(reviewedBatchCsv(savedRows), "simplegeoref-gbif-reviewed.csv")}><Download />Reviewed CSV</Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col" aria-label="Occurrence tables">
          {([{ value: "pending", title: "Not reviewed", records: pendingRows }, { value: "reviewed", title: "Reviewed", records: reviewedRows.map((saved) => saved.occurrence) }]).map(({ value, title, records }) => <TabsContent key={value} value={value} className="min-h-0 flex-1 data-[state=active]:flex data-[state=active]:flex-col">
            <BatchOccurrenceTable title={title} records={records} reviews={reviews} columns={columns} sort={sort}
              onSort={(key) => setSort({ key, direction: sort.key === key ? -sort.direction : 1 })}
              busy={busy} scrollRef={table} initialOffset={tableScroll.current.top}
              onOpen={(row) => { tableScroll.current = { top: table.current?.scrollTop ?? 0, left: table.current?.scrollLeft ?? 0 }; setActive(row); }} />
          </TabsContent>)}
        </div>
        </Tabs>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span role="status">{busy ? "Loading" : complete ? "Loaded" : "Partial table:"} {rows.length.toLocaleString()} of {count.toLocaleString()} records</span>
          {busy && <Button variant="outline" size="sm" onClick={() => loadController.current?.abort()}><Square />Stop loading</Button>}
        </div>
      </>}
      <footer className="shrink-0 border-t border-border pt-3 text-xs text-muted-foreground">Source: <a href="https://www.gbif.org" target="_blank" rel="noreferrer" className="underline">GBIF</a> · Reviews saved in this browser only. GBIF records are not modified.</footer>
    </main>
  </div>;
}