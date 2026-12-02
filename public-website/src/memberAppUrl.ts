export function memberAppUrl(value: string | undefined, production: boolean): URL {
  if (production && !value) throw new Error("Set VITE_MEMBER_APP_URL for the production build.");
  const url = new URL(value || "http://localhost:3000/");
  const host = url.hostname.replace(/\.$/, "");
  const local = host === "localhost" || host === "127.0.0.1";
  const publicHostname = /^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(host) && !host.endsWith(".localhost");
  if ((production && !publicHostname) ||
      (url.protocol !== "https:" && !(local && !production && url.protocol === "http:")) ||
      url.username || url.password || url.href.includes("?") || url.href.includes("#")) {
    throw new Error("Invalid VITE_MEMBER_APP_URL. Production requires a public HTTPS member URL.");
  }
  return url;
}
