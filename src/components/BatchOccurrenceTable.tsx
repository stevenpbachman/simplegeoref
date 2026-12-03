import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, MapPin } from "lucide-react";
import { useRef, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { hasCoordinates, type Occurrence, type Review, type SavedBatchReview } from "@/lib/batch";

import type { BatchDraft } from "@/lib/batch-auto";

export type BatchColumn = { key: string; label: string; value: (row: Occurrence, review?: Review) => string | number };
function width(column: BatchColumn) {
  return column.key === "locality" ? 320 : column.key === "remarks" || column.key === "dwc-footprintWKT" ? 340 : 160;
}

export function BatchOccurrenceTable({ title, records, reviews, columns, sort, onSort, onOpen, busy, scrollRef, initialOffset, drafts = {} }: {
  drafts?: Record<string, BatchDraft>;
  title: string; records: Occurrence[]; reviews: Record<string, SavedBatchReview>; columns: BatchColumn[];
  sort: { key: string; direction: number }; onSort: (key: string) => void; onOpen: (row: Occurrence) => void;
  busy: boolean; scrollRef: RefObject<HTMLDivElement | null>; initialOffset: number;
}) {
  const header = useRef<HTMLTableSectionElement>(null);
  const virtual = records.length > 100;
  const virtualizer = useVirtualizer({
    count: records.length, getScrollElement: () => scrollRef.current, estimateSize: () => 120,
    getItemKey: (index) => records[index]?.key ?? index, overscan: 8, enabled: virtual,
    initialOffset, scrollMargin: header.current?.offsetHeight ?? 40,
  });
  const items = virtualizer.getVirtualItems();
  const first = items[0];
  const last = items[items.length - 1];
  const top = first ? Math.max(0, first.start - virtualizer.options.scrollMargin) : 0;
  const bottom = last ? Math.max(0, virtualizer.getTotalSize() - last.end + virtualizer.options.scrollMargin) : 0;
  const visible = virtual ? items.map((item) => ({ row: records[item.index], index: item.index })) : records.map((row, index) => ({ row, index }));
  return <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto border-y border-border">
    <table aria-label={title} aria-rowcount={records.length + 1} className="table-fixed border-collapse text-sm" style={{ width: 330 + columns.reduce((sum, column) => sum + width(column), 0) }}>
      <colgroup><col style={{ width: 190 }} />{columns.map((column) => <col key={column.key} style={{ width: width(column) }} />)}<col style={{ width: 140 }} /></colgroup>
      <thead ref={header} className="sticky top-0 z-10 bg-background"><tr><th scope="col" className="px-3 text-left">Review status</th>{columns.map((column) => <th key={column.key} scope="col" aria-sort={sort.key === column.key ? sort.direction === 1 ? "ascending" : "descending" : "none"} className="border-b border-border text-left font-medium"><Button variant="ghost" size="sm" className="w-full justify-start px-3" onClick={() => onSort(column.key)}>{column.label}{sort.key === column.key ? sort.direction === 1 ? <ArrowUp /> : <ArrowDown /> : <ArrowUpDown className="text-muted-foreground" />}</Button></th>)}<th scope="col" className="sticky right-0 bg-background px-3">Find / validate</th></tr></thead>
      <tbody className="divide-y divide-border">
        {top > 0 && <tr aria-hidden="true"><td colSpan={columns.length + 2} style={{ height: top }} /></tr>}
        {visible.map(({ row, index }) => {
          if (!row) return null;
          const saved = reviews[String(row.key)];
          const draft = drafts[String(row.key)];
          const review = saved?.review ?? draft?.review ?? undefined;
          const action = review || hasCoordinates(row) ? "Validate" : "Find";
          return <tr key={row.key} ref={virtual ? virtualizer.measureElement : undefined} data-index={index} aria-rowindex={index + 2} className={saved ? "bg-accent/40" : "bg-card"}>
            <td className="px-3 py-3 align-top">{saved?.status ?? (draft?.review ? "Auto-found · awaiting review" : draft?.error ? "Find failed · unreviewed" : "Unreviewed")}{draft?.error && !saved && <p className="mt-1 text-xs text-destructive">{draft.error}</p>}{draft?.review?.challenge && !saved && <p className="mt-1 text-xs text-muted-foreground">Challenge: {draft.review.challenge.verdict}</p>}</td>
            {columns.map((column) => <td key={column.key} className="px-3 py-3 align-top"><div className="max-h-24 overflow-auto break-words">{column.value(row, review) !== "" ? column.value(row, review) : <span className="text-muted-foreground">—</span>}</div>{column.key === "catalogNumber" && row.key > 0 && <a href={`https://www.gbif.org/occurrence/${row.key}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline">GBIF<ExternalLink className="h-3 w-3" /></a>}</td>)}
            <td className="sticky right-0 bg-card px-3 py-3 align-top"><Button size="sm" variant={action === "Validate" ? "outline" : "default"} onClick={() => onOpen(row)} disabled={busy} aria-label={`${action} ${row.catalogNumber ?? row.key}`}><MapPin />{action}</Button></td>
          </tr>;
        })}
        {bottom > 0 && <tr aria-hidden="true"><td colSpan={columns.length + 2} style={{ height: bottom }} /></tr>}
      </tbody>
    </table>
    {records.length === 0 && <p className="p-4 text-sm text-muted-foreground">{title === "Reviewed" ? "No reviewed records." : "No records for review."}</p>}
  </div>;
}