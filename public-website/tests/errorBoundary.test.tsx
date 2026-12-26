// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/ErrorBoundary";

function BrokenPage(): never {
  throw new Error("Synthetic website render error");
}

describe("public-website ErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a reloadable fallback instead of a blank screen on render errors", () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onReload = vi.fn();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(
          <ErrorBoundary onReload={onReload}>
            <BrokenPage />
          </ErrorBoundary>,
        );
      });

      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Something went wrong",
      );
      const button = container.querySelector<HTMLButtonElement>("button");
      expect(button?.textContent).toContain("Reload page");
      act(() => {
        button?.click();
      });
      expect(onReload).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
