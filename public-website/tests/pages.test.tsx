// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Book } from "../src/catalogApi";
import { Home } from "../src/Home";
import Information from "../src/Information";
import { joinUrl, loginUrl } from "../src/MemberLinks";
import { Cover } from "../src/Shelf";

function makeBook(id: number, overrides: Partial<Book> = {}): Book {
  return {
    id,
    title: `Book Title ${id}`,
    author: `Author ${id}`,
    publicationYear: 2020 + (id % 6),
    category: "Computer Science",
    available: true,
    ...overrides,
  };
}

function findButton(container: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    (btn) => btn.textContent?.trim() === text,
  );
}

describe("public-website pages and components", () => {
  let container: HTMLDivElement;
  let root: Root;
  let mockNow = 1_000_000;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    // Advance past catalogApi's 30s in-memory cache TTL before each test.
    mockNow += 60_000;
    vi.spyOn(Date, "now").mockImplementation(() => mockNow);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders Home loading state, top 4 newest books in FeaturedShelf, Latest arrival hero, and member auth links", async () => {
    let resolveFetch!: (value: Response) => void;
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pendingFetch));

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Home />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("Loading books…");
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>("a")).map((a) => a.href);
    expect(links).toContain(loginUrl);
    expect(links).toContain(joinUrl);

    const books = [1, 2, 3, 4, 5].map((id) => makeBook(id));
    await act(async () => {
      resolveFetch({
        ok: true,
        status: 200,
        json: async () => books,
      } as Response);
    });

    expect(container.textContent).toContain("Latest arrival");
    expect(container.textContent).toContain("Book Title 5");
    expect(container.textContent).toContain("Book Title 4");
    expect(container.textContent).toContain("Book Title 3");
    expect(container.textContent).toContain("Book Title 2");
    expect(container.textContent).not.toContain("Book Title 1");
  });

  it("renders Home empty shelf message when catalog returns no books", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => [],
      } as Response),
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Home />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("The shelves are waiting for their first titles.");
  });

  it("renders Home error state and retries loading books when Try again is clicked", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [makeBook(10, { title: "Recovered Title" })],
      } as Response);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Home />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("We couldn’t load the books.");
    const retryBtn = findButton(container, "Try again")!;
    expect(retryBtn).toBeTruthy();

    await act(async () => {
      retryBtn.click();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Recovered Title");
  });

  it("falls back to Cover cloth plate on missing/unsafe coverUrl and when img errors", async () => {
    await act(async () => {
      root.render(
        <>
          <Cover book={makeBook(1, { title: "No Cover Book", author: "Ada", coverUrl: null })} />
          <Cover
            book={makeBook(2, {
              title: "Unsafe URL Book",
              author: "Grace",
              coverUrl: "javascript:alert(1)",
            })}
          />
          <Cover
            book={makeBook(3, {
              title: "Broken Image Book",
              author: "Linus",
              coverUrl: "https://covers.example.test/broken.jpg",
            })}
          />
        </>,
      );
    });

    const clothPlates = container.querySelectorAll(".catalog-cloth");
    expect(clothPlates).toHaveLength(2);
    expect(clothPlates[0].textContent).toContain("Ada");
    expect(clothPlates[0].textContent).toContain("No Cover Book");
    expect(clothPlates[1].textContent).toContain("Grace");
    expect(clothPlates[1].textContent).toContain("Unsafe URL Book");

    const img = container.querySelector<HTMLImageElement>('img[src="https://covers.example.test/broken.jpg"]');
    expect(img).not.toBeNull();

    await act(async () => {
      img!.dispatchEvent(new Event("error", { bubbles: true }));
    });

    expect(container.querySelector("img")).toBeNull();
    const updatedPlates = container.querySelectorAll(".catalog-cloth");
    expect(updatedPlates).toHaveLength(3);
    expect(updatedPlates[2].textContent).toContain("Linus");
    expect(updatedPlates[2].textContent).toContain("Broken Image Book");
  });

  it("renders all Information routes and shows 404 Page not found on unknown paths", async () => {
    const infoRoutes = ["/about", "/services", "/how-it-works", "/faq", "/contact"];
    const headings: string[] = [];

    for (const route of infoRoutes) {
      await act(async () => {
        root.render(
          <MemoryRouter key={route} initialEntries={[route]}>
            <Information />
          </MemoryRouter>,
        );
      });
      const h1Text = container.querySelector("h1")?.textContent?.trim() ?? "";
      expect(h1Text.length).toBeGreaterThan(0);
      expect(container.textContent).not.toContain("Page not found.");
      headings.push(h1Text);
    }

    expect(new Set(headings).size).toBe(infoRoutes.length);

    await act(async () => {
      root.render(
        <MemoryRouter key="/does-not-exist" initialEntries={["/does-not-exist"]}>
          <Information />
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toContain("404");
    expect(container.textContent).toContain("Page not found.");
  });

  it("renders configurable address, hours, holiday notice, phone, and email on /contact", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/contact"]}>
          <Information />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("Address");
    expect(container.textContent).toContain("Opening hours");
    expect(container.textContent).toContain("Holiday notice");
    expect(container.querySelector('a[href^="tel:"]')).not.toBeNull();
    expect(container.querySelector('a[href^="mailto:"]')).not.toBeNull();
  });
});
