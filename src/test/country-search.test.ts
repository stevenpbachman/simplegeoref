import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLocality } from "@/lib/resolve";
import { findCountry } from "@/lib/countries";
import { chatJson } from "@/lib/openrouter";
import { lookupGazetteer } from "@/lib/gazetteer.functions";
import type { Candidate } from "@/lib/gazetteer";

vi.mock("@/lib/openrouter", () => ({ chatJson: vi.fn() }));
vi.mock("@/lib/gazetteer.functions", () => ({ lookupGazetteer: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const row: Candidate = { name: "Moshi, Tanzania", lat: -3.35, lng: 37.34, type: "place/town", bbox: [-3.4, -3.3, 37.3, 37.4], recordUrl: "https://www.openstreetmap.org/node/153209", recordId: "node/153209", query: "Moshi" };

describe("country-constrained locality searches", () => {
  it("makes one country-constrained search with no automatic fallback after no match", async () => {
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "no_match", candidates: [] });
    await expect(resolveLocality("unknown place, Moshi", null, null, { code: "tz", name: "Tanzania" })).rejects.toThrow("No gazetteer match found in Tanzania");
    expect(lookupGazetteer).toHaveBeenCalledTimes(1);
    expect(lookupGazetteer).toHaveBeenCalledWith({ data: { locality: "unknown place, Moshi", country: "tz" } });
  });
  it("leaves searches global when no country was added", async () => {
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: [row] });
    await resolveLocality("Moshi", null);
    expect(vi.mocked(lookupGazetteer).mock.calls[0]?.[0]?.data.country).toBe("");
  });
  it("searches only the first reference query even when AI suggests several", async () => {
    vi.mocked(chatJson).mockResolvedValueOnce({ queries: ["Moshi", "Kilimanjaro", "Tanzania"], offset: null, elevation: null, is_area: false });
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: [row] });
    const result = await resolveLocality("Moshi", { key: "test-only-key", model: "test-model" });
    expect(lookupGazetteer).toHaveBeenCalledTimes(1);
    expect(lookupGazetteer).toHaveBeenCalledWith({ data: { locality: "Moshi", country: "" } });
    expect(result.queriesTried).toEqual(["Moshi"]);
  });
  it("includes the selected country in AI parsing and candidate selection", async () => {
    vi.mocked(chatJson).mockResolvedValueOnce({ queries: ["Moshi"], offset: null, elevation: null, is_area: false }).mockResolvedValueOnce({ choice: 0, reasoning: "Matches Tanzania", evidence: [] });
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: [row, { ...row, name: "Moshi district, Tanzania" }] });
    await resolveLocality("Moshi", { key: "test-only-key", model: "test-model" }, null, { code: "tz", name: "Tanzania" });
    expect(chatJson).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(chatJson).mock.calls) expect(call[2]).toContain("Country constraint: Tanzania (tz)");
    expect(vi.mocked(lookupGazetteer).mock.calls[0]?.[0]?.data.country).toBe("tz");
  });
  it("resolves country names and rejects unrecognised entries", () => {
    expect(findCountry("Tanzania")).toEqual({ code: "tz", name: "Tanzania" });
    expect(findCountry("UK")?.code).toBe("gb");
    expect(findCountry("not a country")).toBeNull();
  });
});