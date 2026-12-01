import { createHash } from "node:crypto";

/**
 * File formats for taking study material out of Klierly: Anki's text import and iCalendar (RFC 5545).
 * Pure functions, no database, so every edge case can be tested. Both formats are written so that importing the same
 * file again updates what is already there instead of duplicating it (stable ids).
 */

// ------------------------------------------------------------------ Anki

export type AnkiCard = { front: string; back: string; tags?: string[]; id: string };

const htmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * One text field for Anki's import (HTML mode, tab separated). Tabs would split the field, line breaks would split the row,
 * a leading `#` would make the whole line a comment, and a leading or embedded double quote can switch Anki into CSV-style
 * quoting: so they are all turned into harmless HTML.
 */
export function ankiField(text: string): string {
  let out = htmlEscape(text.replace(/\r\n?/g, "\n").replace(/\t/g, " ")).replace(/\n/g, "<br>").trim();
  if (out.startsWith("#")) out = "&#35;" + out.slice(1);
  return out;
}

const ankiTag = (t: string) => t.normalize("NFKC").replace(/[^\p{L}\p{N}_:-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 60);
export const ankiDeckName = (name: string) => name.replace(/[\t\r\n]+/g, " ").replace(/:{2,}/g, ":").trim().slice(0, 80) || "Course";

/** Stable per card: the same concept and kind always gets the same id, so a second import updates the note. */
export const stableId = (...parts: string[]) => createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 20);

export function renderAnki(cards: AnkiCard[], deck: string): string {
  const lines = ["#separator:tab", "#html:true", "#notetype:Basic", "#deck column:3", "#tags column:4", "#guid column:5"];
  const deckName = ankiDeckName(deck);
  for (const c of cards) {
    const front = ankiField(c.front), back = ankiField(c.back);
    if (!front || !back) continue; // a card with an empty side is not a card
    const tags = [...new Set((c.tags ?? []).map(ankiTag).filter(Boolean))].join(" ");
    lines.push([front, back, ankiField(deckName), tags, c.id.replace(/[^\w-]/g, "")].join("\t"));
  }
  return lines.join("\n") + "\n";
}

// ------------------------------------------------------------------ iCalendar

export type IcsEvent = { id: string; date: string; title: string; description?: string };

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r\n?|\n/g, "\\n");

/** Fold a content line to at most 75 octets, splitting only between whole characters (never inside a UTF-8 sequence). */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "", size = 0, limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > limit) { parts.push(cur); cur = ""; size = 0; limit = 74; } // continuation lines start with a space
    cur += ch; size += n;
  }
  if (cur) parts.push(cur);
  return parts.join("\r\n ");
}

const ymd = (iso: string) => iso.replace(/-/g, "");
const nextDay = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

/**
 * All-day events. `stampAt` is the DTSTAMP (use something stored, such as when the plan was generated, so the same data
 * always produces the same file). UIDs are `<id>@klierly`: importing again updates the entries instead of duplicating them.
 */
export function renderIcs(events: IcsEvent[], opts: { name: string; stampAt: Date }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Klierly//Study plan//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(opts.name)}`];
  const when = stamp(opts.stampAt);
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    lines.push("BEGIN:VEVENT", `UID:${e.id.replace(/[^\w.-]/g, "")}@klierly`, `DTSTAMP:${when}`, `DTSTART;VALUE=DATE:${ymd(e.date)}`, `DTEND;VALUE=DATE:${ymd(nextDay(e.date))}`, `SUMMARY:${icsText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsText(e.description)}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** A download name that is safe in a header: ASCII letters, digits and dashes. */
export const safeFilename = (name: string, suffix: string) => `klierly-${name.normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 50) || "course"}-${suffix}`;
