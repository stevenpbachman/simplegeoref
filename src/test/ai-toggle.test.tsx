import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardRef, type ReactNode } from "react";
import { Route } from "@/routes/index";
import { OR_SETTINGS, FREE_ROUTER } from "@/lib/openrouter";
import { resolveLocality } from "@/lib/resolve";

vi.mock("@/lib/resolve", () => ({ resolveLocality: vi.fn().mockRejectedValue(new Error("Test search finished")) }));
vi.mock("@/components/LocalityMap", () => ({ default: () => null }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  Link: forwardRef<HTMLAnchorElement, { to: string; children?: ReactNode }>(function TestLink({ to, children, ...props }, ref) {
    return <a {...props} ref={ref} href={to}>{children}</a>;
  }),
}));

afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

function renderPage() {
  const Page = Route.options.component;
  if (!Page) throw new Error("Missing locality page");
  render(<Page />);
}

describe("AI search toggle", () => {
  it("does not search on page load or while typing; Find performs one search", async () => {
    renderPage();
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Locality" }), { target: { value: "Mulanje" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Malawi" } });
    expect(resolveLocality).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => expect(resolveLocality).toHaveBeenCalledTimes(1));
    await screen.findByRole("alert");
    expect(resolveLocality).toHaveBeenCalledTimes(1);
  });
  it("is disabled and off without an OpenRouter key", () => {
    renderPage();
    expect(screen.getByRole("switch", { name: "Use AI" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Use AI" })).not.toBeChecked();
  });

  it("uses only the gazetteer when AI is off with a saved key, and the model when switched on", async () => {
    const settings = { key: "test-only-key", model: FREE_ROUTER };
    localStorage.setItem(OR_SETTINGS, JSON.stringify(settings));
    renderPage();
    const toggle = screen.getByRole("switch", { name: "Use AI" });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    fireEvent.change(screen.getByRole("textbox", { name: "Locality" }), { target: { value: "Moshi, Tanzania" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => expect(resolveLocality).toHaveBeenCalledWith("Moshi, Tanzania", null, null, null));
    await screen.findByRole("alert");
    expect(JSON.parse(localStorage.getItem(OR_SETTINGS) ?? "{}")).toEqual(settings);
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => expect(resolveLocality).toHaveBeenLastCalledWith("Moshi, Tanzania", settings, null, null));
    await screen.findByRole("alert");
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => expect(resolveLocality).toHaveBeenLastCalledWith("Moshi, Tanzania", null, null, null));
  });
});