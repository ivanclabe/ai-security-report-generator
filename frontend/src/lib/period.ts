// Report periods: the presets of the form, and how a period reads on screen.

export type PeriodPreset = "previous" | "current" | "week" | "custom";

export interface DateRange {
  start: string; // YYYY-MM-DD
  end: string;
}

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const parts = (value: string) => value.split("-").map(Number) as [number, number, number];
const short = (month: number) => MONTHS[month - 1].slice(0, 3);
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const monthName = (value: string) => MONTHS[parts(value)[1] - 1];
export const monthLabel = (value: string) => `${capitalize(monthName(value))} ${parts(value)[0]}`;

export function presetRange(preset: Exclude<PeriodPreset, "custom">, today = new Date()): DateRange {
  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  if (preset === "current") return { start: iso(firstOfMonth), end: iso(today) };
  if (preset === "week") {
    return { start: iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)), end: iso(today) };
  }
  const lastOfPrevious = new Date(today.getFullYear(), today.getMonth(), 0);
  return { start: iso(new Date(lastOfPrevious.getFullYear(), lastOfPrevious.getMonth(), 1)), end: iso(lastOfPrevious) };
}

export function isFullMonth({ start, end }: DateRange): boolean {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  return y1 === y2 && m1 === m2 && d1 === 1 && d2 === new Date(y1, m1, 0).getDate();
}

/** "1–30 nov 2026" · "28 oct – 3 nov 2026" */
export function shortRange({ start, end }: DateRange): string {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  if (start === end) return `${d1} ${short(m1)} ${y1}`;
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${short(m2)} ${y2}`;
  return `${d1} ${short(m1)}${y1 === y2 ? "" : ` ${y1}`} – ${d2} ${short(m2)} ${y2}`;
}

/** "1 al 30 de noviembre de 2026" · "28 de octubre al 3 de noviembre de 2026" */
export function longRange({ start, end }: DateRange): string {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  const to = `${d2} de ${MONTHS[m2 - 1]} de ${y2}`;
  if (start === end) return to;
  if (y1 === y2 && m1 === m2) return `${d1} al ${to}`;
  return `${d1} de ${MONTHS[m1 - 1]}${y1 === y2 ? "" : ` de ${y1}`} al ${to}`;
}

/** "Noviembre 2026" for a whole month, else the dates. */
export const periodName = (range: DateRange) => (isFullMonth(range) ? monthLabel(range.start) : shortRange(range));

/**
 * The period a report covers, read from its title ("Informe Correspondiente al período de julio
 * de 2026." / "… del 01 de julio de 2026 al 15 de julio de 2026.", see specification.py).
 * `null` for titles that do not say it (e.g. very old reports).
 */
export function reportPeriod(title: string | null | undefined): DateRange | null {
  const match = /per[ií]odo\s+(?:de|del)\s+(.+?)\.?\s*$/i.exec(title ?? "");
  if (!match) return null;
  const month = (name: string) => MONTHS.indexOf(name.toLowerCase()) + 1;
  const pad = (n: number | string) => String(n).padStart(2, "0");
  const range = /^(\d{1,2}) de (\w+) de (\d{4}) al (\d{1,2}) de (\w+) de (\d{4})$/i.exec(match[1]);
  if (range) {
    const [, d1, n1, y1, d2, n2, y2] = range;
    if (!month(n1) || !month(n2)) return null;
    return { start: `${y1}-${pad(month(n1))}-${pad(d1)}`, end: `${y2}-${pad(month(n2))}-${pad(d2)}` };
  }
  const whole = /^(\w+) de (\d{4})$/i.exec(match[1]);
  if (!whole || !month(whole[1])) return null;
  const [, name, year] = whole;
  return {
    start: `${year}-${pad(month(name))}-01`,
    end: `${year}-${pad(month(name))}-${pad(new Date(Number(year), month(name), 0).getDate())}`,
  };
}

/** A form conversation is titled "Informe — ACME Corp — 2026-11-01 a 2026-11-30": company and period apart. */
export function conversationLabel(title: string | null | undefined): { name: string; detail: string | null } {
  const match = /^Informe — (.+) — (\d{4}-\d{2}-\d{2}) a (\d{4}-\d{2}-\d{2})$/.exec(title ?? "");
  if (!match) return { name: title || "Conversación sin título", detail: null };
  return { name: match[1], detail: periodName({ start: match[2], end: match[3] }) };
}

export const formatLabel = (format: string | null | undefined) => (format === "pdf" ? "PDF" : "Word");
