import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardRef, type ReactNode } from "react";
import { BatchPage } from "@/components/BatchPage";
import { BATCH_REVIEWS_KEY, searchSpecies, searchOccurrences, type Occurrence } from "@/lib/batch";
import { resolveLocality, type Result } from "@/lib/resolve";

vi.mock("@/components/LocalityMap", () => ({ default: () => null }));
vi.mock("@/lib/resolve", () => ({ resolveLocality: vi.fn() }));
vi.mock("@/lib/batch", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/batch")>(), searchSpecies: vi.fn(), searchOccurrences: vi.fn() }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  Link: forwardRef<HTMLAnchorElement, { to: string; children?: ReactNode }>(function TestLink({ to, children, ...props }, ref) { return <a {...props} ref={ref} href={to}>{children}</a>; }),
}));
const original: Occurrence = { key: 123, catalogNumber: "K-456", countryCode: "MW", verbatimLocality: "Mulanje", minimumElevationInMeters: 850, maximumElevationInMeters: 850 };
const chosen = { name: "Mulanje, Malawi", country: "Malawi", lat: -15.93, lng: 35.6, type: "place/town", query: "Mulanje", recordId: "node/123", recordUrl: "https://www.openstreetmap.org/node/123", bbox: null };
const result: Result = { point: { lat: -15.93, lng: 35.6 }, radius: 2000, wkt: "", areaWkt: null, chosen, candidates: [chosen], parsed: { queries: ["Mulanje"], offset: null, elevation: { min: 850, max: 850 }, is_area: false }, reasoning: "Gazetteer match", usedAi: false, model: null, queriesTried: ["Mulanje"], evidence: [], licence: "ODbL" };
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
describe("GBIF review flow", () => {
  it("looks up only a clicked row, saves adjusted fields and restores the review without another lookup", async () => {
    vi.mocked(searchSpecies).mockResolvedValue([{ key: 2891772, scientificName: "Impatiens walleriana" }]);
    vi.mocked(searchOccurrences).mockResolvedValue({ count: 1, endOfRecords: true, results: [original] });
    vi.mocked(resolveLocality).mockResolvedValue(result);
    render(<BatchPage />);
    expect(searchSpecies).not.toHaveBeenCalled();
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Species name" }), { target: { value: "Impatiens walleriana" } });
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search GBIF" }));
    const find = await screen.findByRole("button", { name: "Find K-456" });
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.click(find);
    await waitFor(() => expect(resolveLocality).toHaveBeenCalledTimes(1));
    expect(resolveLocality).toHaveBeenCalledWith("Mulanje", null, { min: 850, max: 850 }, { code: "mw", name: "Malawi" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save & return" })).toBeEnabled());
    expect(screen.getByRole("spinbutton", { name: "Minimum elevation (m)" })).toHaveValue(850);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Uncertainty radius (m)" }), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    const edit = await screen.findByRole("button", { name: "Validate K-456" });
    const row = edit.closest("tr");
    if (!row) throw new Error("Missing saved row");
    expect(within(row).getByText("1234", { exact: true })).toBeInTheDocument();
    expect(row.textContent).toContain("New decimalLatitude: -15.930000.");
    const stored = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}");
    expect(stored["123"].standard.coordinateUncertaintyInMeters).toBe("1234");
    expect(stored["123"].standard.minimumElevationInMeters).toBe("850");
    expect(stored["123"].flag).toBe("first_georef");
    expect(original.decimalLatitude).toBeUndefined();
    fireEvent.click(edit);
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Uncertainty radius (m)" })).toHaveValue(1234));
    expect(resolveLocality).toHaveBeenCalledTimes(1);
  });
  async function openValidation(extra: Partial<Occurrence> = {}) {
    vi.mocked(searchSpecies).mockResolvedValue([{ key: 2891772, scientificName: "Impatiens walleriana" }]);
    vi.mocked(searchOccurrences).mockResolvedValue({ count: 1, endOfRecords: true, results: [{ ...original, decimalLatitude: -15.9, decimalLongitude: 35.6, coordinateUncertaintyInMeters: 400, ...extra }] });
    render(<BatchPage />);
    fireEvent.change(screen.getByRole("textbox", { name: "Species name" }), { target: { value: "Impatiens walleriana" } });
    fireEvent.click(screen.getByRole("button", { name: "Search GBIF" }));
    fireEvent.click(await screen.findByRole("button", { name: "Validate K-456" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save & return" })).toBeEnabled());
    expect(resolveLocality).not.toHaveBeenCalled();
  }
  it("saves untouched existing coordinates as validated without a lookup or fabricated fields", async () => {
    await openValidation();
    expect(screen.getByRole("spinbutton", { name: "Uncertainty radius (m)" })).toHaveValue(400);
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    await screen.findByRole("button", { name: "Validate K-456" });
    const saved = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")["123"];
    expect(saved.point).toEqual({ lat: -15.9, lng: 35.6 });
    expect(saved.flag).toBe("validated");
    expect(saved.standard.georeferenceVerificationStatus).toBe("validated");
    expect(saved.standard.georeferenceSources).toBe("");
    expect(saved.standard.footprintWKT).toBe("");
  });
  it("saves adjusted uncertainty as georef_edited", async () => {
    await openValidation();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Uncertainty radius (m)" }), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    await screen.findByRole("button", { name: "Validate K-456" });
    const saved = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")["123"];
    expect(saved.flag).toBe("georef_edited");
    expect(saved.standard.coordinateUncertaintyInMeters).toBe("200");
    expect(saved.standard.georeferenceRemarks).toContain("Changed coordinateUncertaintyInMeters: 400 → 200.");
  });
  it("saves an improvable georeference as can_be_improved", async () => {
    await openValidation();
    fireEvent.click(screen.getByRole("switch", { name: "Can be improved" }));
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    await screen.findByRole("button", { name: "Validate K-456" });
    const saved = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")["123"];
    expect(saved.flag).toBe("can_be_improved");
    expect(saved.point).toEqual({ lat: -15.9, lng: 35.6 });
  });
  it("saves the selected existing WKT footprint without altering it", async () => {
    const wkt = "POLYGON ((35 -16,36 -16,36 -15,35 -16))";
    await openValidation({ footprintWKT: wkt, footprintSRS: "EPSG:4326" });
    fireEvent.click(screen.getByRole("button", { name: "Save & return" }));
    await screen.findByRole("button", { name: "Validate K-456" });
    const saved = JSON.parse(localStorage.getItem(BATCH_REVIEWS_KEY) ?? "{}")["123"];
    expect(saved.standard.footprintWKT).toBe(wkt);
    expect(saved.mode).toBe("area");
    expect(saved.flag).toBe("validated");
  });
});