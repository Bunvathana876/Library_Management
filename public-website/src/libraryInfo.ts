export interface LibraryInfo {
  name: string;
  address: string;
  hours: string;
  holidayNotice: string;
  phone: string;
  email: string;
}

function readEnv(key: string, fallback: string): string {
  const value = (import.meta.env as Record<string, string | undefined>)[key];
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : fallback;
}

export const libraryInfo: LibraryInfo = {
  name: readEnv("VITE_LIBRARY_NAME", "Athenaeum"),
  address: readEnv(
    "VITE_LIBRARY_ADDRESS",
    "120 Reading Room Lane, Central District",
  ),
  hours: readEnv(
    "VITE_LIBRARY_HOURS",
    "Mon–Fri 08:30–19:00 · Sat 09:00–17:00 · Sun Closed",
  ),
  holidayNotice: readEnv(
    "VITE_LIBRARY_HOLIDAY_NOTICE",
    "Closed on public holidays; exterior book drops remain open 24/7.",
  ),
  phone: readEnv("VITE_LIBRARY_PHONE", "+1 (555) 014-2890"),
  email: readEnv("VITE_LIBRARY_EMAIL", "desk@athenaeum.example"),
};

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^+\d]/g, "")}`;
}
