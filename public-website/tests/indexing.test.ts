import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import config from "../vite.config";

const publicHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const publicRobots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
const publicSitemap = readFileSync(new URL("../public/sitemap.xml", import.meta.url), "utf8");
const memberHtml = readFileSync(new URL("../../frontend/index.html", import.meta.url), "utf8");
const memberRobots = readFileSync(new URL("../../frontend/public/robots.txt", import.meta.url), "utf8");

it.each([
  ["development", "noindex,nofollow"],
  ["staging", "noindex,nofollow"],
  ["production", "index,follow"],
])("sets public HTML indexing for %s", (mode, directive) => {
  const siteConfig = (config as (env: { command: "serve"; mode: string }) => {
    plugins: { name: string; transformIndexHtml?: (html: string) => string }[];
  })({ command: "serve", mode });
  const indexing = siteConfig.plugins.find((plugin) => plugin.name === "production-indexing");
  expect(indexing?.transformIndexHtml?.(publicHtml)).toContain(`name="robots" content="${directive}"`);
});

it("lets crawlers read the noindex directives outside the public production site and exposes sitemap + default og:image", () => {
  expect(publicRobots).toBe("User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n");
  expect(memberRobots).toBe("User-agent: *\nAllow: /\n");
  expect(memberHtml).toContain('name="robots" content="noindex,nofollow"');
  expect(publicHtml).toContain('property="og:image"');
  expect(publicHtml).toContain('rel="canonical"');
  expect(publicSitemap).toContain("<urlset");
  expect(publicSitemap).toContain("/discover</loc>");
  expect(publicSitemap).toContain("/contact</loc>");
});
