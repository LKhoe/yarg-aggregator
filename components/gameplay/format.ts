/** `2026-12-07T19:30` in the browser's time zone, for <input type="datetime-local">. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function formatEventWhen(locale: string, startsAt: string, endsAt: string | null): string {
  const start = new Date(startsAt);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" });
  if (!endsAt) return date.format(start);
  const end = new Date(endsAt);
  const sameDay = start.toDateString() === end.toDateString();
  const endText = sameDay
    ? new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(end)
    : date.format(end);
  return `${date.format(start)} – ${endText}`;
}

/**
 * An event's title: "<place> · <date>", the date numeric in the viewer's locale
 * ("Bar do Zé · 12/10/2026" in en-US, "Bar do Zé · 10/12/2026" in pt-BR).
 * Events have no stored title; the place is required for this reason.
 */
export function formatEventTitle(locale: string, locationName: string, startsAt: string): string {
  const date = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(
    new Date(startsAt),
  );
  const place = locationName.trim();
  return place ? `${place} · ${date}` : date;
}
