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
  if (command === "build" && mode !== "development") {
    memberAppUrl(loadEnv(mode, process.cwd(), "VITE_").VITE_MEMBER_APP_URL, true);
  }
  return {
    plugins: [
      react(),
      {
        name: "production-indexing",
        transformIndexHtml: (html: string) =>
          mode === "production" ? html.replace('content="noindex,nofollow"', 'content="index,follow"') : html,
      },
    ],
    server: { port: 3200, proxy },
    preview: { proxy },
  };
});
