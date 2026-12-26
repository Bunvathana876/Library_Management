import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { memberAppUrl } from "./src/memberAppUrl";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
const proxy = {
  "/api": {
    target: process.env.VITE_API_TARGET || "http://127.0.0.1:8080",
    changeOrigin: true,
  },
};
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (command === "build" && mode !== "development") {
    memberAppUrl(env.VITE_MEMBER_APP_URL, true);
  }
  const publicOrigin = (env.VITE_PUBLIC_ORIGIN || "").trim().replace(/\/+$/, "");
  let outDir = "dist";
  return {
    plugins: [
      react(),
      {
        name: "production-indexing",
        configResolved(config) {
          outDir = config.build.outDir;
        },
        transformIndexHtml: (html: string) =>
          mode === "production" ? html.replace('content="noindex,nofollow"', 'content="index,follow"') : html,
        closeBundle() {
          const sitemapPath = resolve(process.cwd(), outDir, "sitemap.xml");
          const robotsPath = resolve(process.cwd(), outDir, "robots.txt");
          const origin = publicOrigin || "https://library.example.test";
          if (existsSync(sitemapPath)) {
            const xml = readFileSync(sitemapPath, "utf8");
            writeFileSync(sitemapPath, xml.replaceAll("__PUBLIC_ORIGIN__", origin));
          }
          if (publicOrigin && existsSync(robotsPath)) {
            const robots = readFileSync(robotsPath, "utf8");
            writeFileSync(
              robotsPath,
              robots.replace("Sitemap: /sitemap.xml", `Sitemap: ${publicOrigin}/sitemap.xml`),
            );
          }
        },
      },
    ],
    server: { port: 3200, proxy },
    preview: { proxy },
  };
});
