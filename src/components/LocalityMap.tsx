import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Copy, Ruler, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { convertDistance, DEFAULT_DISTANCE_UNIT, pathDistance, type DistanceUnit } from "@/lib/measurement";
import type { LatLng } from "@/lib/georef";
import { decodeTerrarium, inBand } from "@/lib/elevation";
import type { Candidate } from "@/lib/resolve";
import { OSM_ATTRIBUTION_HTML } from "@/lib/osm";
import type { Country } from "@/lib/countries";
import { MapPlaceSearch } from "@/components/MapPlaceSearch";

// Elevation band overlay from Georef Related: shades terrain inside [min, max] metres.
function makeBandLayer(min: number, max: number) {
  const Band = L.GridLayer.extend({
    createTile(coords: L.Coords, done: L.DoneCallback) {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const img = new Image(); img.crossOrigin = "anonymous";
      img.onload = () => {
        const ctx = c.getContext("2d"); if (!ctx) { done(undefined, c); return; } ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, 256, 256); const px = d.data;
        for (let i = 0; i < px.length; i += 4) {
          const ok = inBand(decodeTerrarium(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0), min, max);
          px[i] = 230; px[i + 1] = 120; px[i + 2] = 20; px[i + 3] = ok ? 120 : 0;
        }
        ctx.putImageData(d, 0, 0); done(undefined, c);
      };
      img.onerror = () => done(undefined, c);
      img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${coords.z}/${coords.x}/${coords.y}.png`;
      return c;
    },
  });
  return new (Band as unknown as new (o: L.GridLayerOptions) => L.GridLayer)({ maxNativeZoom: 15, zIndex: 300, attribution: "Elevation: AWS Terrain Tiles" });
}

function wktToLatLngs(wkt: string): L.LatLngExpression[][][] | null {
  const t = wkt.trim().toUpperCase();
  if (!/^(MULTI)?POLYGON/.test(t)) return null;
  const polys = t.replace(/^(MULTI)?POLYGON\s*/, "").split(/\)\s*\)\s*,\s*\(\s*\(/);
  const out = polys.map((p) => p.replace(/[()]/g, "|").split("|").map((r) => r.trim()).filter((r) => r && r !== ",")
    .map((r) => r.split(",").map((pt) => { const [x, y] = pt.trim().split(/\s+/).map(Number); return [y, x] as L.LatLngExpression; })
      .filter((ll) => (ll as number[]).every(isFinite))).filter((r) => r.length > 2));
  return out.some((p) => p.length) ? out : null;
}

export default function LocalityMap({ point, radius, area, candidates, band, onMove, onRadius, fitKey, country = null }: {
  point: { lat: number; lng: number } | null; radius: number | null; area: string | null; candidates: Candidate[];
  band: { on: boolean; min: number; max: number }; fitKey: string;
  onMove: (lat: number, lng: number) => void; onRadius: (m: number) => void;
  country?: Country | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const searchControl = useRef<HTMLDivElement>(null);
  const [centre, setCentre] = useState<LatLng>({ lat: 10, lng: 20 });
  const fitted = useRef("");
  const layer = useRef<L.LayerGroup | null>(null);
  const bandLayer = useRef<L.GridLayer | null>(null);
  const measureLayer = useRef<L.LayerGroup | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const measuringRef = useRef(false); measuringRef.current = measuring;
  const [measurePoints, setMeasurePoints] = useState<LatLng[]>([]);
  const [unit, setUnit] = useState<DistanceUnit>(DEFAULT_DISTANCE_UNIT);
  const measured = convertDistance(pathDistance(measurePoints), unit);
  const measurement = `${measured.toFixed(unit === "m" ? 0 : 3)} ${unit}`;
  const cb = useRef({ onMove, onRadius }); cb.current = { onMove, onRadius };

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { worldCopyJump: true, scrollWheelZoom: "center" }).setView([10, 20], 2);
    map.current = m;
    const updateCentre = () => { const p = m.getCenter(); setCentre({ lat: p.lat, lng: p.wrap().lng }); };
    m.on("move", updateCentre);
    if (searchControl.current) {
      L.DomEvent.disableClickPropagation(searchControl.current);
      L.DomEvent.disableScrollPropagation(searchControl.current);
    }
    fitted.current = "";
    // Gazetteer provenance stays visible even on Satellite or Topographic.
    m.attributionControl.addAttribution(OSM_ATTRIBUTION_HTML);
    const base = {
      Street: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: OSM_ATTRIBUTION_HTML }),
      Satellite: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri, Maxar, Earthstar Geographics" }),
      Topographic: L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { attribution: "© OpenTopoMap (CC-BY-SA)" }),
    };
    base.Topographic.addTo(m);
    L.control.layers(base, undefined, { position: "topright" }).addTo(m);
    L.control.scale({ metric: true, imperial: false }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    measureLayer.current = L.layerGroup().addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => {
      if (measuringRef.current) setMeasurePoints((points) => [...points, { lat: e.latlng.lat, lng: e.latlng.lng }]);
      else cb.current.onMove(e.latlng.lat, e.latlng.lng);
    });
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  // Keep Leaflet's own container classes intact when measurement mode changes.
  useEffect(() => {
    map.current?.getContainer().classList.toggle("map-measuring", measuring);
  }, [measuring]);

  useEffect(() => {
    const g = measureLayer.current;
    if (!g) return;
    g.clearLayers();
    const color = getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim();
    const coords = measurePoints.map((p) => L.latLng(p.lat, p.lng));
    if (coords.length > 1) L.polyline(coords, { color, weight: 3, dashArray: "6 5", interactive: false }).addTo(g);
    coords.forEach((p, i) => L.circleMarker(p, { radius: 4, color, fillOpacity: 1, interactive: false }).bindTooltip(String(i + 1)).addTo(g));
    const last = coords[coords.length - 1];
    if (last && coords.length > 1) L.tooltip({ permanent: true, direction: "top" }).setLatLng(last).setContent(measurement).addTo(g);
  }, [measurePoints, measurement]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMeasuring(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    bandLayer.current?.remove(); bandLayer.current = null;
    if (!band.on || !map.current || !isFinite(band.min) || !isFinite(band.max)) return;
    const t = setTimeout(() => { const m = map.current; if (m) bandLayer.current = makeBandLayer(band.min, band.max).addTo(m); }, 400);
    return () => clearTimeout(t);
  }, [band.on, band.min, band.max]);

  useEffect(() => {
    const g = layer.current; if (!g) return;
    const tokens = getComputedStyle(document.documentElement);
    const INK = tokens.getPropertyValue("--primary").trim();
    const accent = tokens.getPropertyValue("--accent-foreground").trim();
    g.clearLayers();
    candidates.forEach((c) => L.circleMarker([c.lat, c.lng], { radius: 5, color: accent, weight: 2, fillOpacity: 0.4 }).bindTooltip(c.name).addTo(g));
    const poly = area ? wktToLatLngs(area) : null;
    if (poly) L.polygon(poly, { color: accent, weight: 2, dashArray: "5 4", fillOpacity: 0.06, interactive: false }).addTo(g);
    if (!point) return;
    const ll = L.latLng(point.lat, point.lng);
    const circ = radius ? L.circle(ll, { radius, color: INK, weight: 2, fillOpacity: 0.12, interactive: false }).addTo(g) : null;
    L.marker(ll, { draggable: true, title: "Georeferenced point (drag to move)", icon: L.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 9],
      html: `<div class="georef-point"></div>` }) })
      .on("dragend", (e) => { const p = (e.target as L.Marker).getLatLng(); cb.current.onMove(p.lat, p.lng); }).addTo(g);
    if (circ && radius) {
      const hLng = point.lng + radius / (111320 * Math.max(0.01, Math.cos((point.lat * Math.PI) / 180)));
      const lbl = (r: number) => `Uncertainty ${Math.round(r).toLocaleString()} m (drag to resize)`;
      L.marker([point.lat, hLng], { draggable: true, icon: L.divIcon({ className: "", iconSize: [14, 14], iconAnchor: [7, 7],
        html: `<div class="georef-radius-handle"></div>` }) })
        .bindTooltip(lbl(radius))
        .on("drag", (e) => { const r = ll.distanceTo((e.target as L.Marker).getLatLng()); circ.setRadius(r); (e.target as L.Marker).setTooltipContent(lbl(r)); })
        .on("dragend", (e) => cb.current.onRadius(Math.max(1, Math.round(ll.distanceTo((e.target as L.Marker).getLatLng())))))
        .addTo(g);
    }
  }, [point, radius, area, candidates]);

  // Zoom to each new result.
  useEffect(() => {
    if (!map.current || !point || fitKey === fitted.current) return;
    fitted.current = fitKey;
    const b = L.latLng(point.lat, point.lng).toBounds(Math.max((radius ?? 1000) * 2.4, 2000));
    const poly = area ? wktToLatLngs(area) : null;
    map.current.fitBounds(poly ? L.polygon(poly).getBounds().extend(b) : b, { maxZoom: 14, animate: false });
  }, [fitKey, point, radius, area]);

  return <>
    <div ref={el} className="h-full w-full" aria-label="Map" />
    <div className="map-centre-crosshair" aria-label="Map centre crosshair" />
    <output aria-label="Map centre coordinates" className="pointer-events-none absolute left-1/2 top-1/2 z-[600] mt-5 max-w-full -translate-x-1/2 whitespace-nowrap rounded border border-border bg-card/95 px-1.5 py-0.5 font-mono text-[10px] text-foreground">{centre.lat.toFixed(6)}, {centre.lng.toFixed(6)}</output>
    <div ref={searchControl} className="absolute left-14 right-14 top-3 z-[1000] max-w-80">
      <MapPlaceSearch country={country} onSelect={(candidate) => {
        const m = map.current;
        if (!m) return;
        if (candidate.bbox) {
          const [south, north, west, east] = candidate.bbox;
          m.fitBounds([[south, west], [north, east]], { maxZoom: 14 });
        } else m.setView([candidate.lat, candidate.lng], 14);
      }} />
    </div>
    <div className="absolute bottom-24 left-3 right-3 z-[1000] flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1 rounded-md border border-border bg-card/95 p-1 shadow-sm" role="group" aria-label="Distance tool">
      <Button size="icon" variant={measuring ? "default" : "ghost"} aria-label="Measure distance" aria-pressed={measuring} title="Measure distance" onClick={() => setMeasuring(!measuring)}><Ruler /></Button>
      {(measuring || measurePoints.length > 0) && <>
        <output className="px-1 font-mono text-xs tabular-nums" data-testid="measured-distance">{measurement}</output>
        <div role="group" aria-label="Distance units" className="flex">
          {(["km", "m", "mi"] as const).map((u) => <Button key={u} size="sm" variant={unit === u ? "secondary" : "ghost"} aria-pressed={unit === u} onClick={() => setUnit(u)} className="px-2">{u}</Button>)}
        </div>
        <Button size="icon" variant="ghost" aria-label="Undo measurement point" title="Undo measurement point" disabled={!measurePoints.length} onClick={() => setMeasurePoints((points) => points.slice(0, -1))}><Undo2 /></Button>
        <Button size="icon" variant="ghost" aria-label="Clear measurement" title="Clear measurement" disabled={!measurePoints.length} onClick={() => setMeasurePoints([])}><Trash2 /></Button>
        <Button size="icon" variant="ghost" aria-label="Copy distance" title="Copy distance" disabled={measurePoints.length < 2} onClick={() => void navigator.clipboard.writeText(measurement)}><Copy /></Button>
      </>}
    </div>
  </>;
}
