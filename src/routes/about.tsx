import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Layers, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — SimpleGeoRef" },
      { name: "description", content: "What SimpleGeoRef does and how it georeferences locality text: gazetteer sources, optional AI, point-radius uncertainty and Darwin Core output." },
      { property: "og:title", content: "About — SimpleGeoRef" },
      { property: "og:description", content: "Methodology and sources behind SimpleGeoRef's locality georeferencing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { property: "og:url", content: "https://simplegeoref.lovable.app/about" },
    ],
    links: [{ rel: "canonical", href: "https://simplegeoref.lovable.app/about" }],
  }),
  component: AboutPage,
});

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">{children}</a>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-3"><h2 className="font-display text-xl">{title}</h2><div className="space-y-3 text-sm leading-relaxed text-foreground/90">{children}</div></section>;
}

function AboutPage() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0"><h1 className="font-display text-2xl">About SimpleGeoRef</h1><p className="text-xs text-muted-foreground">What it does and how it works</p></div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/"><MapPin />Single search</Link></Button>
            <Button asChild variant="outline" size="sm"><Link to="/batch"><Layers />Batch</Link></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-4 py-8">
        <Section title="What the app does">
          <p>SimpleGeoRef turns a written specimen locality (for example "5 km N of Mulanje, Malawi") into decimal latitude and longitude (WGS84), with an honest uncertainty: a radius in metres and, where the place has a known outline, a Well-Known Text (WKT) footprint.</p>
          <p><strong>Single search</strong> georeferences one locality, optionally constrained to a country and an elevation band, shows it on a map, explains how it was found and exports the result as Darwin Core (copy or CSV).</p>
          <p><strong>Batch</strong> loads occurrence records for a species from GBIF (up to 1,000 per search), or your own specimen file, so you can find coordinates for records without them, or validate existing ones, and record a review decision for each. Uploaded files use GBIF / Darwin Core column names; a template CSV with the expected columns and an example row is offered on the Batch page. Reviews are kept in your browser only; GBIF records are never changed.</p>
        </Section>
        <Section title="Methodology">
          <ol className="list-decimal space-y-2 pl-5">
            <li><strong>Parsing.</strong> Without AI, the locality text is searched as written. With AI switched on, an open model reads the text and separates the reference place from any offset (distance and direction, e.g. "5 km N of").</li>
            <li><strong>Gazetteer lookup.</strong> A Find click sends one place-name search to the OpenStreetMap Nominatim gazetteer, limited to the chosen country. Coordinates always come from the gazetteer — the AI never supplies coordinates; it can only pick among the gazetteer's candidates.</li>
            <li><strong>Offsets.</strong> Distance and direction offsets are applied with great-circle (spherical earth) calculations from the reference place.</li>
            <li><strong>Uncertainty.</strong> Calculated with the point-radius method: the extent of the reference place, plus uncertainty from the precision of the stated distance, plus uncertainty from the precision of the direction. If the gazetteer gives no extent, the uncertainty is left blank rather than invented.</li>
            <li><strong>Footprint.</strong> When the gazetteer returns an outline for the place, it is offered as a WKT polygon.</li>
            <li><strong>Elevation.</strong> An optional minimum/maximum elevation can be shown as a band on the map to check the point is plausible; it does not move the point.</li>
            <li><strong>Review.</strong> You can adjust the point or radius on the map; any change is noted in the georeference remarks, and the "How it was found" tab lists the sources, searches, matches and (if used) AI reasoning.</li>
          </ol>
        </Section>
        <Section title="Output">
          <p>Results follow the Darwin Core standard (decimalLatitude, decimalLongitude, geodeticDatum, coordinateUncertaintyInMeters, footprintWKT, georeferenceProtocol, georeferenceSources, georeferenceRemarks and related fields). Values that are not known are left empty. Gazetteer matches stay "unverified" unless you validate them.</p>
        </Section>
        <Section title="Timing, auto-find and challenge">
          <p>Search durations include AI parsing, gazetteer lookup (including any wait), candidate selection and total elapsed time. Cache hits are identified. Saved batch exports include searchSeconds; unknown timings remain blank.</p>
          <p>Auto-find processes up to 100 unreviewed records without coordinates, one at a time, after confirmation. Stop ends the run; completed suggestions remain local drafts. Only Save &amp; return records a review decision. Busy and failed lookups are not retried.</p>
          <p>Challenge examines a proposed or existing georeference using a nearby reverse-address label, optional terrain elevation, offset calculations and uncertainty. An optional separately selected OpenRouter model argues against it using that evidence. Address labels are not proof of country/province containment; terrain is sampled at the point, not across its footprint. Unsupported river-distance, coordinate-swap and centroid checks are not claimed. The report is advisory and never changes coordinates or your Valid/Not valid choice. Editing the georeference makes an earlier challenge out of date.</p>
        </Section>
        <Section title="Sources and credits">
          <ul className="list-disc space-y-2 pl-5">
            <li>Place names: <Ext href="https://nominatim.org/">Nominatim</Ext> using <Ext href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</Ext>, licensed under the ODbL. Searches follow the <Ext href="https://operations.osmfoundation.org/policies/nominatim/">OSMF Nominatim usage policy</Ext>: user-started searches, shared spacing of at least one second, and caching. Auto-runs are capped, sequential and intended only for small occasional jobs; these safeguards do not grant blanket permission for bulk use.</li>
            <li>Specimen records: <Ext href="https://www.gbif.org/">GBIF</Ext> occurrence API.</li>
            <li>Uncertainty method: Chapman, A.D. &amp; Wieczorek, J.R. (2020) <Ext href="https://doi.org/10.15468/doc-gg7h-s853">Georeferencing Best Practices</Ext>. GBIF Secretariat, Copenhagen.</li>
            <li>Data standard: <Ext href="https://dwc.tdwg.org/terms/">Darwin Core terms</Ext> (TDWG).</li>
            <li>Map layers: OpenStreetMap, Esri World Imagery (Esri, Maxar, Earthstar Geographics), <Ext href="https://opentopomap.org/">OpenTopoMap</Ext> (CC-BY-SA), and elevation from <Ext href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</Ext>.</li>
            <li>Optional AI: open models through <Ext href="https://openrouter.ai/">OpenRouter</Ext>, using your own key stored only in your browser.</li>
          </ul>
        </Section>
        <Button asChild variant="ghost" size="sm"><Link to="/"><ArrowLeft />Back to search</Link></Button>
      </main>
    </div>
  );
}
