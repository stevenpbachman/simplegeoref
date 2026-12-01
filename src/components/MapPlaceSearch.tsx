import { useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { searchGazetteer, type Candidate } from "@/lib/gazetteer";
import type { Country } from "@/lib/countries";
import { OSM_ATTRIBUTION, OSM_COPYRIGHT_URL } from "@/lib/osm";

export function MapPlaceSearch({ country, onSelect }: { country: Country | null; onSelect: (candidate: Candidate) => void }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [error, setError] = useState("");
  const active = useRef(false);

  async function search() {
    if (active.current || !query.trim()) return;
    active.current = true;
    setBusy(true); setError(""); setResults(null);
    try {
      const matches = await searchGazetteer(query.trim(), country);
      setResults(matches);
      if (!matches.length) setError(country ? `No places found in ${country.name}.` : "No places found.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Place search failed.");
    } finally {
      active.current = false; setBusy(false);
    }
  }

  return <div className="rounded-md border border-border bg-card/95 p-1 shadow-sm">
    <form aria-label="Map place search" className="flex min-w-0 items-center gap-1" onSubmit={(event) => { event.preventDefault(); void search(); }}>
      <input aria-label="Search map places" placeholder={country ? `Place in ${country.name}` : "Search map places"} maxLength={300} value={query} onChange={(event) => { setQuery(event.target.value); setResults(null); setError(""); }} disabled={busy} className="min-w-0 flex-1 rounded border border-input bg-background px-2 py-2 text-sm outline-hidden focus:ring-2 focus:ring-ring" />
      <Button type="submit" size="icon" variant="ghost" disabled={busy || !query.trim()} aria-label="Find map place" title="Find map place">{busy ? <Loader2 className="animate-spin" /> : <Search />}</Button>
      {(results !== null || error) && <Button size="icon" variant="ghost" aria-label="Close place results" title="Close place results" onClick={() => { setResults(null); setError(""); }}><X /></Button>}
    </form>
    {error && <p role="alert" className="px-2 py-2 text-xs text-destructive">{error}</p>}
    {results !== null && <div className="border-t border-border pt-1">
      <div className="max-h-36 overflow-y-auto">
        {results.map((candidate, i) => <Button key={`${candidate.recordId ?? candidate.name}-${i}`} variant="ghost" className="h-auto w-full justify-start whitespace-normal px-2 py-2 text-left text-xs" onClick={() => { onSelect(candidate); setResults(null); }}>{candidate.name}</Button>)}
      </div>
      <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer" className="block px-2 py-1 text-xs text-muted-foreground underline">{OSM_ATTRIBUTION}</a>
    </div>}
  </div>;
}