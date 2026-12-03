import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardRef, type ReactNode } from "react";
import { BatchPage } from "@/components/BatchPage";
import { BATCH_REVIEWS_KEY, searchAllOccurrences, searchSpecies } from "@/lib/batch";
import { BATCH_DRAFTS_KEY } from "@/lib/batch-auto";
import { resolveLocality, type Result } from "@/lib/resolve";
import { challengeGeoreference } from "@/lib/challenge";

vi.mock("@/components/LocalityMap", () => ({ default: () => null }));
vi.mock("@/lib/resolve", () => ({ resolveLocality: vi.fn() }));
vi.mock("@/lib/challenge", () => ({ challengeGeoreference: vi.fn() }));
vi.mock("@/lib/batch", async (original) => ({ ...await original<typeof import("@/lib/batch")>(), searchSpecies: vi.fn(), searchAllOccurrences: vi.fn() }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...await original<typeof import("@tanstack/react-router")>(),
  Link: forwardRef<HTMLAnchorElement, { to: string; children?: ReactNode }>(function TestLink({ to, children, ...props }, ref) { return <a {...props} ref={ref} href={to}>{children}</a>; }),
}));
const chosen = { name: "Mulanje, Malawi", lat: -15.9, lng: 35.6, country: "Malawi", type: "place/town", bbox: null, recordUrl: null, query: "Mulanje" };
const result: Result = { chosen, point: { lat: -15.9, lng: 35.6 }, radius: 500, wkt: "", areaWkt: null, candidates: [chosen], parsed: { queries: ["Mulanje"], offset: null, elevation: null, is_area: false }, reasoning: "Gazetteer match", usedAi: false, model: null, queriesTried: ["Mulanje"], evidence: [], licence: "ODbL", timing: { parseMs: 0, pickMs: 0, gazetteerMs: 200, totalMs: 210, cached: true } };
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
async function openBatch() {
  vi.mocked(searchSpecies).mockResolvedValue([{ key: 5, scientificName: "Test species" }]);
  vi.mocked(searchAllOccurrences).mockImplementation(async (_key, progress) => {
    const page = { count: 2, endOfRecords: true, results: [{ key: 1, catalogNumber: "AUTO", countryCode: "MW", locality: "Mulanje" }, { key: 2, catalogNumber: "EXISTING", decimalLatitude: -15.9, decimalLongitude: 35.6 }] };
    progress(page); return page;
  });
  vi.mocked(resolveLocality).mockResolvedValue(result);
  render(<BatchPage />);
  fireEvent.change(screen.getByRole("textbox", { name: "Species name" }), { target: { value: "Test species" } });
  fireEvent.click(screen.getByRole("button", { name: "Search GBIF" }));
  await screen.findByRole("button", { name: "Find AUTO" });
}
describe("auto-find decisions", () => {
  it("makes no lookups until confirmed, keeps drafts unreviewed and only Save records a decision", async () => {
    await openBatch();
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Auto-find" }));
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    await screen.findByRole("button", { name: "Validate AUTO" });
    expect(resolveLocality).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")).toEqual({});
    expect(JSON.parse(localStorage.getItem(BATCH_DRAFTS_KEY) ?? "{}")['1'].review.result.timing.totalMs).toBe(210);
    fireEvent.click(screen.getByRole("button", { name: "Validate AUTO" }));
    expect(screen.getByRole("switch", { name: "Valid" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: "Validate AUTO" }));
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    await screen.findByRole("table", { name: "Reviewed" });
    expect(JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")['1'].status).toBe("not valid");
    expect(JSON.parse(localStorage.getItem(BATCH_DRAFTS_KEY) ?? "{}")).toEqual({});
    expect(resolveLocality).toHaveBeenCalledTimes(1);
  });
  it("does not let a challenge set Valid and discards stale challenge evidence after a point edit", async () => {
    await openBatch();
    fireEvent.click(screen.getByRole("button", { name: "Validate EXISTING" }));
    vi.mocked(challengeGeoreference).mockImplementation(async (input) => ({ input, verdict: "supports", model: null, objections: [], evidence: ["Country evidence"], limitations: [], checkedAt: "2026-12-03T13:00:00Z" }));
    fireEvent.click(screen.getByRole("button", { name: "Challenge" }));
    await waitFor(() => expect(challengeGeoreference).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("switch", { name: "Valid" })).not.toBeChecked();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Uncertainty radius (m)" }), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    await screen.findByRole("table", { name: "Reviewed" });
    const saved = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")['2'];
    expect(saved.status).toBe("not valid");
    expect(saved.review.challenge).toBeUndefined();
    expect(saved.review.point).toEqual({ lat: -15.9, lng: 35.6 });
  });
});