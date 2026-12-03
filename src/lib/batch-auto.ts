import { hasCoordinates, occurrenceInitial, type Occurrence, type Review } from "./batch";
import { circleWkt } from "./georef";
import { findCountry } from "./countries";
import { resolveLocality } from "./resolve";
import { toDarwinCore } from "./darwin-core";
import type { OrSettings } from "./openrouter";
import type { ChallengeReport } from "./challenge";

export const BATCH_DRAFTS_KEY = "simplegeoref:batch-drafts:v1";
export const AUTO_RUN_CAP = 100;
export type BatchDraft = { occurrence: Occurrence; review: Review | null; error?: string; challenge?: ChallengeReport };

/** Reloading a dataset dismisses its failed attempts, not successful work or saved decisions. */
export function clearFailedDrafts(rows: Occurrence[], drafts: Record<string, BatchDraft>): Record<string, BatchDraft> {
  const next = { ...drafts };
  for (const row of rows) {
    const key = String(row.key);
    const draft = next[key];
    if (!draft?.error) continue;
    if (!draft.review) delete next[key];
    else {
      const { error: _error, ...successful } = draft;
      next[key] = successful;
    }
  }
  return next;
}

export function autoFindRows(rows: Occurrence[], drafts: Record<string, BatchDraft>): Occurrence[] {
  return rows.filter((r) => !hasCoordinates(r) && !drafts[String(r.key)]?.review).slice(0, AUTO_RUN_CAP);
}

/** One request per row, never retries; pause from completion, Stop discards the pending row. */
export async function runSequential<T>(rows: T[], work: (row: T, signal: AbortSignal) => Promise<void>, signal: AbortSignal, progress: (done: number, total: number) => void, pauseMs = 1100): Promise<void> {
  const limited = rows.slice(0, AUTO_RUN_CAP);
  for (const [index, row] of limited.entries()) {
    signal.throwIfAborted();
    await work(row, signal);
    signal.throwIfAborted();
    progress(index + 1, limited.length);
    if (index + 1 < limited.length) await new Promise<void>((resolve, reject) => {
      const stop = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, pauseMs);
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
    });
  }
}

export async function findDraft(row: Occurrence, settings: OrSettings | null, signal: AbortSignal): Promise<BatchDraft> {
  const initial = occurrenceInitial(row);
  if (!initial.locality.trim()) return { occurrence: row, review: null, error: "No locality supplied." };
  const country = findCountry(initial.country);
  if (initial.country.trim() && !country) return { occurrence: row, review: null, error: "Country not recognised; review manually." };
  try {
    const result = await resolveLocality(initial.locality, settings, initial.elevation, country, signal);
    const mode = result.parsed.is_area && result.areaWkt && !result.parsed.offset ? "area" : "radius";
    const standard = toDarwinCore({ result, verbatimLocality: initial.locality, selectedCountry: initial.country, point: result.point, radius: result.radius, footprintWkt: mode === "area" ? result.areaWkt ?? "" : result.radius === null ? "" : circleWkt(result.point, result.radius), georeferencedDate: new Date().toISOString() });
    const elevation = result.parsed.elevation;
    return { occurrence: row, review: { result, standard, point: result.point, radius: result.radius, mode, band: { on: !!elevation, min: elevation?.min ?? 500, max: elevation?.max ?? 1500 } } };
  } catch (error) { signal.throwIfAborted(); return { occurrence: row, review: null, error: error instanceof Error ? error.message : "Find failed." }; }
}