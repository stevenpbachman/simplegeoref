import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import L from "leaflet";
import LocalityMap from "@/components/LocalityMap";

vi.mock("@/components/MapPlaceSearch", () => ({ MapPlaceSearch: () => null }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderMap() {
  return render(<LocalityMap point={null} radius={null} area={null} candidates={[]}
    band={{ on: false, min: 500, max: 1500 }} fitKey=""
    onMove={vi.fn()} onRadius={vi.fn()} />);
}

describe("map navigation during measurement", () => {
  it("keeps Leaflet controls functional when measurement is enabled and disabled", () => {
    renderMap();
    const container = screen.getByLabelText("Map");
    const originalClasses = [...container.classList];
    fireEvent.click(screen.getByRole("button", { name: "Measure distance" }));
    expect(container.classList.contains("map-measuring")).toBe(true);
    for (const name of originalClasses) expect(container.classList.contains(name)).toBe(true);
    const satellite = screen.getByRole("radio", { name: "Satellite" });
    fireEvent.click(satellite);
    expect(satellite).toBeChecked();
    const street = screen.getByRole("radio", { name: "Street" });
    fireEvent.click(street);
    expect(street).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Measure distance" }));
    expect(container.classList.contains("map-measuring")).toBe(false);
    for (const name of originalClasses) expect(container.classList.contains(name)).toBe(true);
  });

  it("zooms around the map centre instead of the mouse position", () => {
    const createMap = vi.spyOn(L, "map");
    renderMap();
    expect(createMap.mock.calls.at(-1)?.[1]?.scrollWheelZoom).toBe("center");
  });
});