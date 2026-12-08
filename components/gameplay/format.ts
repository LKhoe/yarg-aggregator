import { parseEventDate } from "@/lib/gameplay";

/** The event's day in full, in the viewer's locale ("December 10, 2026", "10 de dezembro de 2026"). */
export function formatEventDate(locale: string, date: string): string {
  const day = parseEventDate(date);
  return day ? new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(day) : date;
}

/**
 * An event's title: "<place> · <date>", the date numeric in the viewer's locale
 * ("Bar do Zé · 12/10/2026" in en-US, "Bar do Zé · 10/12/2026" in pt-BR).
 * Events have no stored title; the place is required for this reason.
 */
export function formatEventTitle(locale: string, locationName: string, date: string): string {
  const day = parseEventDate(date);
  const text = day
    ? new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(day)
    : date;
  const place = locationName.trim();
  return place ? `${place} · ${text}` : text;
}
