import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLocality } from "@/lib/resolve";
import { findCountry } from "@/lib/countries";
import { chatJson } from "@/lib/openrouter";

vi.mock("@/lib/openrouter", () => ({ chatJson: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const row = { name: "Moshi, Tanzania", lat: -3.35, lng: 37.34, type: "P/PPL", bbox: [-3.4, -3.3, 37.3, 37.4], recordUrl: "https://www.geonames.org/153209/", recordId: "153209" };

describe("country-constrained locality searches", () => {
  it("constrains the initial search and every fallback to the selected country", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ status: "no_match", candidates: [] }) }).mockResolvedValueOnce({ ok: true, json: async () => ({ status: "ok", candidates: [row] }) });
    vi.stubGlobal("fetch", fetcher);
    const result = await resolveLocality("unknown place, Moshi", null, null, { code: "tz", name: "Tanzania" });
    expect(result.chosen.name).toBe("Moshi, Tanzania");
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const call of fetcher.mock.calls) expect(new URL(String(call[0]), "http://localhost").searchParams.get("country")).toBe("tz");
  });
  it("leaves searches global when no country was added", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "ok", candidates: [row] }) });
    vi.stubGlobal("fetch", fetcher);
    await resolveLocality("Moshi", null);
    expect(new URL(String(fetcher.mock.calls[0]?.[0]), "http://localhost").searchParams.has("country")).toBe(false);
  });
  it("includes the selected country in AI parsing and candidate selection", async () => {
    vi.mocked(chatJson).mockResolvedValueOnce({ queries: ["Moshi"], offset: null, elevation: null, is_area: false }).mockResolvedValueOnce({ choice: 0, reasoning: "Matches Tanzania", evidence: [] });
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "ok", candidates: [row, { ...row, name: "Moshi district, Tanzania" }] }) });
    vi.stubGlobal("fetch", fetcher);
    await resolveLocality("Moshi", { key: "test-only-key", model: "test-model" }, null, { code: "tz", name: "Tanzania" });
    expect(chatJson).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(chatJson).mock.calls) expect(call[2]).toContain("Country constraint: Tanzania (tz)");
    expect(new URL(String(fetcher.mock.calls[0]?.[0]), "http://localhost").searchParams.get("country")).toBe("tz");
  });
  it("resolves country names and rejects unrecognised entries", () => {
    expect(findCountry("Tanzania")).toEqual({ code: "tz", name: "Tanzania" });
    expect(findCountry("UK")?.code).toBe("gb");
    expect(findCountry("not a country")).toBeNull();
  });
});