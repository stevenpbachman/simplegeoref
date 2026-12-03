import { afterEach, describe, expect, it, vi } from "vitest";
import { autoFindRows, clearFailedDrafts, findDraft, runSequential } from "@/lib/batch-auto";
import { resolveLocality } from "@/lib/resolve";

vi.mock("@/lib/resolve", () => ({ resolveLocality: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });
describe("automatic draft runs", () => {
  it("clears reloaded records' failed attempts without clearing other datasets", () => {
    const drafts = { "1": { occurrence: { key: 1 }, review: null, error: "Gazetteer busy" }, "2": { occurrence: { key: 2 }, review: null, error: "Find failed" } };
    const cleared = clearFailedDrafts([{ key: 1 }], drafts);
    expect(cleared["1"]).toBeUndefined();
    expect(cleared["2"]).toBe(drafts["2"]);
    expect(drafts["1"].error).toBe("Gazetteer busy");
    expect(autoFindRows([{ key: 1 }], cleared)).toEqual([{ key: 1 }]);
  });
  it("selects only coordinate-free records without successful drafts and caps at 100", () => {
    const rows = Array.from({ length: 105 }, (_, key) => ({ key }));
    expect(autoFindRows(rows, {})).toHaveLength(100);
    expect(autoFindRows([{ key: 1, decimalLatitude: 0, decimalLongitude: 0 }, { key: 2 }], {}).map((r) => r.key)).toEqual([2]);
  });
  it("processes sequentially with at least 1100 ms between completed rows", async () => {
    vi.useFakeTimers();
    const started: number[] = [];
    const work = vi.fn(async () => { started.push(Date.now()); });
    const progress = vi.fn();
    const job = runSequential([1, 2], work, new AbortController().signal, progress);
    await vi.advanceTimersByTimeAsync(1099);
    expect(work).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); await job;
    expect(work).toHaveBeenCalledTimes(2);
    expect((started[1] ?? 0) - (started[0] ?? 0)).toBe(1100);
    expect(progress).toHaveBeenLastCalledWith(2, 2);
  });
  it("stops during the pause without processing another row", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const work = vi.fn(async () => {});
    const job = runSequential([1, 2], work, controller.signal, vi.fn());
    const rejected = expect(job).rejects.toBeDefined();
    await vi.advanceTimersByTimeAsync(1); controller.abort();
    await rejected; expect(work).toHaveBeenCalledTimes(1);
  });
  it("does not retry a failed row", async () => {
    vi.mocked(resolveLocality).mockRejectedValue(new Error("Gazetteer busy"));
    const draft = await findDraft({ key: 1, locality: "Mulanje", countryCode: "MW" }, null, new AbortController().signal);
    expect(draft.review).toBeNull(); expect(draft.error).toBe("Gazetteer busy");
    expect(resolveLocality).toHaveBeenCalledTimes(1);
  });
  it("does not invent a result for a missing locality or unknown country", async () => {
    expect((await findDraft({ key: 1 }, null, new AbortController().signal)).review).toBeNull();
    expect((await findDraft({ key: 2, locality: "Mulanje", country: "Unknown" }, null, new AbortController().signal)).error).toContain("Country not recognised");
    expect(resolveLocality).not.toHaveBeenCalled();
  });
  it("does not process more than 100 rows even if the queue gets a larger input", async () => {
    const work = vi.fn(async () => {});
    await runSequential(Array.from({ length: 105 }, (_, i) => i), work, new AbortController().signal, vi.fn(), 0);
    expect(work).toHaveBeenCalledTimes(100);
  });
});