import { memberAppUrl } from "./memberAppUrl";

const app = memberAppUrl(import.meta.env.VITE_MEMBER_APP_URL, import.meta.env.MODE === "production");
export const catalogUrl = new URL("#books", app).href;
export const loginUrl = new URL("?auth=login#bookshelf", app).href;
export const joinUrl = new URL("?auth=register#bookshelf", app).href;

export function suggestBookUrl(title: string) {
  const url = new URL(catalogUrl);
  url.searchParams.set("suggest", title.trim());
  return url.href;
}
