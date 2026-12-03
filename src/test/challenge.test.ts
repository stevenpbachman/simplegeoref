import { afterEach, describe, expect, it, vi } from "vitest";
import { challengeFacts, challengeGeoreference, type ChallengeInput } from "@/lib/challenge";
import { originalReview } from "@/lib/batch";
import { searchGazetteer } from "@/lib/gazetteer";
import { chatJson } from "@/lib/openrouter";
vi.mock("@/lib/gazetteer", async (original) => ({ ...await original<typeof import("@/lib/gazetteer")>(), searchGazetteer: vi.fn() }));
vi.mock("@/lib/openrouter", () => ({ chatJson: vi.fn() }));
const review = originalReview({ key: 1, decimalLatitude: -15.9, decimalLongitude: 35.6 });
if (!review) throw new Error("Missing test review");
const input: ChallengeInput = { locality: "Mulanje", country: "Malawi", point: review.point, radius: 500, footprint: "", elevation: null, result: review.result };
const reverse = { name: "Mulanje, Malawi", lat: -15.9, lng: 35.6, country: "Malawi", countryCode: "mw", type: "place/town", bbox: null, recordUrl: null, query: "" };
afterEach(() => vi.clearAllMocks());
describe("advisory challenge", () => {
  it("flags 0,0 without changing the supplied point", () => {
    const point = { lat: 0, lng: 0 };
    expect(challengeFacts({ ...input, point }, null, null).objections).toContain("Point is 0,0; check for missing-coordinate placeholders.");
    expect(point).toEqual({ lat: 0, lng: 0 });
  });
  it("flags missing uncertainty without making up a radius", () => {
    expect(challengeFacts({ ...input, radius: null }, reverse, null).objections).toContain("Uncertainty is missing; spatial precision cannot be assessed.");
    expect(input.radius).toBe(500);
  });
  it("reports mismatched reverse-country evidence conditionally, not containment proof", () => {
    const facts = challengeFacts(input, { ...reverse, country: "Tanzania", countryCode: "tz" }, null);
    expect(facts.objections[0]).toContain("differs from specimen country");
    expect(facts.limitations[0]).toContain("not boundary containment");
  });
  it("screens terrain with a 100 m tolerance rather than claiming footprint elevation", () => {
    expect(challengeFacts({ ...input, elevation: { min: 800, max: 900 } }, reverse, 1000).objections).toEqual([]);
    expect(challengeFacts({ ...input, elevation: { min: 800, max: 900 } }, reverse, 1001).objections).toContain("Point elevation falls outside the specimen band by more than 100 m; inspect terrain resolution and the uncertainty footprint.");
  });
  it("uses one unconstrained reverse lookup so country disagreements remain visible", async () => {
    vi.mocked(searchGazetteer).mockResolvedValue([reverse]);
    const report = await challengeGeoreference(input, null);
    expect(searchGazetteer).toHaveBeenCalledExactlyOnceWith("Challenge reverse lookup", null, undefined, input.point);
    expect(report.verdict).toBe("supports"); expect(report.model).toBeNull();
    expect(chatJson).not.toHaveBeenCalled();
  });
  it("marks incomplete reverse evidence doubtful instead of treating it as validated", async () => {
    vi.mocked(searchGazetteer).mockRejectedValue(new Error("Busy"));
    const report = await challengeGeoreference(input, null);
    expect(report.verdict).toBe("doubtful"); expect(report.limitations).toContain("Busy");
  });
  it("uses the separately selected model without discarding deterministic objections", async () => {
    vi.mocked(searchGazetteer).mockResolvedValue([reverse]);
    vi.mocked(chatJson).mockResolvedValue({ verdict: "supports", objections: [], evidence: ["Country labels agree"] });
    const report = await challengeGeoreference({ ...input, radius: null }, { key: "test", model: "independent-model" });
    expect(report.verdict).toBe("doubtful"); expect(report.model).toBe("independent-model");
    expect(vi.mocked(chatJson).mock.calls[0]?.[0]).toEqual({ key: "test", model: "independent-model" });
    expect(vi.mocked(chatJson).mock.calls[0]?.[3]).toEqual({ retries: false });
  });
});