import { coverUrl, type Book } from "./catalogApi";
import { libraryInfo } from "./libraryInfo";

export const DEFAULT_OG_IMAGE = "/images/reading-1280.webp";

export interface PageMetadata {
  title: string;
  description: string;
  canonicalPath: string;
  ogImage?: string | null;
  ogType?: "website" | "book";
}

function resolveOrigin(): string {
  if (
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null"
  ) {
    return window.location.origin;
  }
  return "";
}

function resolveAbsoluteUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const origin = resolveOrigin();
  const normalized = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return origin ? `${origin}${normalized}` : normalized;
}

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`,
  );
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]',
  );
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

export function setPageMetadata({
  title,
  description,
  canonicalPath,
  ogImage,
  ogType = "website",
}: PageMetadata) {
  document.title = title;
  upsertMeta("name", "description", description);
  upsertMeta("property", "og:title", title);
  upsertMeta("property", "og:description", description);
  upsertMeta("property", "og:type", ogType);
  upsertMeta(
    "property",
    "og:image",
    resolveAbsoluteUrl(ogImage || DEFAULT_OG_IMAGE),
  );
  upsertCanonical(resolveAbsoluteUrl(canonicalPath));
}

export function setStructuredData(schema: Record<string, unknown> | null) {
  const existing = document.head.querySelector<HTMLScriptElement>(
    'script[type="application/ld+json"][data-seo-ld="true"]',
  );
  if (!schema) {
    existing?.remove();
    return;
  }
  const script = existing ?? document.createElement("script");
  script.type = "application/ld+json";
  script.dataset.seoLd = "true";
  script.textContent = JSON.stringify(schema);
  if (!existing) {
    document.head.appendChild(script);
  }
}

export function buildLibrarySchema(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Library",
    name: libraryInfo.name,
    url: resolveAbsoluteUrl("/"),
    image: resolveAbsoluteUrl(DEFAULT_OG_IMAGE),
    address: libraryInfo.address,
    openingHours: libraryInfo.hours,
    telephone: libraryInfo.phone,
    email: libraryInfo.email,
  };
}

export function buildBookSchema(book: Book): Record<string, unknown> {
  const safeCover = coverUrl(book);
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: book.title,
    author: {
      "@type": "Person",
      name: book.author,
    },
    url: resolveAbsoluteUrl(`/discover/${book.id}`),
    image: resolveAbsoluteUrl(safeCover || DEFAULT_OG_IMAGE),
  };
  if (book.isbn) schema.isbn = book.isbn;
  if (book.publicationYear) schema.datePublished = String(book.publicationYear);
  if (book.publisher) {
    schema.publisher = { "@type": "Organization", name: book.publisher };
  }
  if (book.category) schema.genre = book.category;
  return schema;
}
