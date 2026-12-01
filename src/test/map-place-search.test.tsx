import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapPlaceSearch } from "@/components/MapPlaceSearch";
import { searchGazetteer } from "@/lib/gazetteer";

vi.mock("@/lib/gazetteer", () => ({ searchGazetteer: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const candidate = { name: "Mulanje, Malawi", lat: -15.9, lng: 35.6, type: "place", recordUrl: null, bbox: null, query: "Mulanje" };

describe("map gazetteer search", () => {
  it("searches once on submission, never on load or typing, and passes the country constraint", async () => {
    vi.mocked(searchGazetteer).mockResolvedValue([candidate]);
    const onSelect = vi.fn();
    render(<MapPlaceSearch country={{ code: "mw", name: "Malawi" }} onSelect={onSelect} />);
    expect(searchGazetteer).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Mulanje  " } });
    expect(searchGazetteer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Find map place" }));
    await screen.findByRole("button", { name: candidate.name });
    expect(searchGazetteer).toHaveBeenCalledExactlyOnceWith("Mulanje", { code: "mw", name: "Malawi" });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: candidate.name }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(candidate);
    expect(searchGazetteer).toHaveBeenCalledTimes(1);
  });
  it("does not retry a busy gazetteer", async () => {
    vi.mocked(searchGazetteer).mockRejectedValue(new Error("Gazetteer is busy"));
    render(<MapPlaceSearch country={null} onSelect={vi.fn()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Mulanje" } });
    fireEvent.click(screen.getByRole("button", { name: "Find map place" }));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByRole("button", { name: "Find map place" })).toBeEnabled());
    expect(searchGazetteer).toHaveBeenCalledTimes(1);
  });
});