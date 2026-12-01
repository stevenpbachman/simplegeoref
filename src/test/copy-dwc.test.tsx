import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardRef, type ReactNode } from "react";
import { GeoreferenceWorkspace } from "@/components/GeoreferenceWorkspace";
import { resolveLocality, type Result } from "@/lib/resolve";

vi.mock("@/components/LocalityMap", () => ({ default: () => null }));
vi.mock("@/lib/resolve", () => ({ resolveLocality: vi.fn() }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  Link: forwardRef<HTMLAnchorElement, { to: string; children?: ReactNode }>(function TestLink({ to, children, ...props }, ref) { return <a {...props} ref={ref} href={to}>{children}</a>; }),
}));

const chosen = { name: "Mulanje, Malawi", country: "Malawi", lat: -15.93, lng: 35.6, type: "place/town", query: "Mulanje", recordId: "node/123", recordUrl: "https://www.openstreetmap.org/node/123", bbox: null };
const result: Result = { point: { lat: -15.93, lng: 35.6 }, radius: 2000, wkt: "", areaWkt: null, chosen, candidates: [chosen], parsed: { queries: ["Mulanje"], offset: null, elevation: null, is_area: false }, reasoning: "Gazetteer match", usedAi: false, model: null, queriesTried: ["Mulanje"], evidence: [], licence: "ODbL" };

let writeText: ReturnType<typeof vi.fn>;
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

function mockClipboard() {
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

async function findLocality() {
  fireEvent.change(screen.getByRole("textbox", { name: "Locality" }), { target: { value: "Mulanje" } });
  fireEvent.click(screen.getByRole("button", { name: /^Find$/ }));
}

describe("Copy DwC", () => {
  it("sits at the bottom of the result window once a search returns", async () => {
    mockClipboard();
    vi.mocked(resolveLocality).mockResolvedValue(result);
    render(<GeoreferenceWorkspace />);
    expect(screen.queryByRole("button", { name: "Copy DwC" })).toBeNull();
    await findLocality();
    const button = await screen.findByRole("button", { name: "Copy DwC" });
    const region = screen.getByRole("region", { name: "Result" });
    expect(within(region).getByRole("button", { name: "Copy DwC" })).toBeInTheDocument();
    expect(region.lastElementChild?.contains(button)).toBe(true);
  });
  it("copies field names above the comma-separated georef values, provenance included", async () => {
    mockClipboard();
    vi.mocked(resolveLocality).mockResolvedValue(result);
    render(<GeoreferenceWorkspace />);
    await findLocality();
    fireEvent.click(await screen.findByRole("button", { name: "Copy DwC" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls.at(-1)?.[0];
    expect(typeof copied).toBe("string");
    const [header, values, ...rest] = String(copied).split("\n");
    expect(rest).toHaveLength(0);
    expect(header).toContain('"decimalLatitude","decimalLongitude","geodeticDatum","coordinateUncertaintyInMeters"');
    expect(values).toContain('"-15.930000","35.600000","WGS84","2000"');
    expect(values).toContain("Source: OpenStreetMap (ODbL)");
  });
  it("offers nothing when the lookup fails", async () => {
    mockClipboard();
    vi.mocked(resolveLocality).mockRejectedValue(new Error("No match"));
    render(<GeoreferenceWorkspace />);
    await findLocality();
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Copy DwC" })).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });
});
