import { describe, expect, it } from "vitest";
import { ankiField, foldLine, renderAnki, renderIcs, safeFilename, stableId } from "@/lib/export-formats";
import { CONCEPTS_PER_MODULE, estimateAdvice, estimateBuild } from "@/lib/learn/estimate";

const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const octets = (s: string) => new TextEncoder().encode(s).length;

describe("Anki text import", () => {
  it("writes the header Anki needs, one row per card, and a stable id per card", () => {
    const out = renderAnki([{ id: "abc123", front: "SMA: formula", back: "Average of the last k values", tags: ["Module 17: Time series"] }], "Klierly::QMB 3250");
    const lines = out.split("\n");
    expect(lines.slice(0, 6)).toEqual(["#separator:tab", "#html:true", "#notetype:Basic", "#deck column:3", "#tags column:4", "#guid column:5"]);
    expect(lines[6].split("\t")).toEqual(["SMA: formula", "Average of the last k values", "Klierly:QMB 3250", "Module_17:_Time_series", "abc123"]);
    expect(out.endsWith("\n")).toBe(true);
    expect(stableId("c", "k", "idea")).toBe(stableId("c", "k", "idea"));
    expect(stableId("c", "k", "idea")).not.toBe(stableId("c", "k", "rule"));
  });
  it("cannot be broken by the text it carries", () => {
    expect(ankiField("a\tb")).toBe("a b"); // a tab would split the field
    expect(ankiField("line1\nline2\r\nline3")).toBe("line1<br>line2<br>line3"); // a line break would split the row
    expect(ankiField("# not a comment")).toBe("&#35; not a comment"); // a leading # makes Anki skip the whole line
    expect(ankiField('say "hi"')).toBe("say &quot;hi&quot;"); // quotes can switch Anki into CSV-style quoting
    expect(ankiField("x < 5 && y > 2")).toBe("x &lt; 5 &amp;&amp; y &gt; 2");
    const out = renderAnki([{ id: "i", front: "q\twith\ttabs", back: "multi\nline", tags: [] }, { id: "j", front: "", back: "empty front" }, { id: "k", front: "only front", back: "  " }], "D");
    const rows = out.split("\n").filter((l) => l && !l.startsWith("#"));
    expect(rows).toHaveLength(1); // cards with an empty side are dropped
    expect(rows[0].split("\t")).toHaveLength(5); // exactly five fields, whatever the text contained
  });
});

describe("iCalendar export", () => {
  const stampAt = new Date("2026-11-20T01:02:03Z");
  it("writes valid all-day events with CRLF line ends, stable UIDs and a deterministic stamp", () => {
    const ics = renderIcs([{ id: "s1", date: "2026-12-31", title: "Study: Module 17", description: "45 minutes\nTopics: SMA, SES" }], { name: "QMB 3250 study plan", stampAt });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(ics).toContain("UID:s1@klierly\r\n");
    expect(ics).toContain("DTSTAMP:20261120T010203Z\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n"); // end is exclusive and rolls over the year
    expect(ics).toContain("DESCRIPTION:45 minutes\\nTopics: SMA\\, SES\r\n");
    expect(renderIcs([{ id: "s1", date: "2026-12-31", title: "Study: Module 17", description: "45 minutes\nTopics: SMA, SES" }], { name: "QMB 3250 study plan", stampAt })).toBe(ics); // same data, same file
  });
  it("escapes text, skips bad dates, and cannot inject extra calendar lines", () => {
    const ics = renderIcs([{ id: "x y;z", date: "2026-02-28", title: "a;b,c\\d" }, { id: "bad", date: "tomorrow", title: "nope" }, { id: "inj", date: "2026-03-01", title: "x\r\nEND:VEVENT\r\nBEGIN:VEVENT" }], { name: "n", stampAt });
    expect(ics).toContain("SUMMARY:a\;b\\,c\\\\d");
    expect(ics).toContain("UID:xyz@klierly");
    expect(ics).toContain("DTEND;VALUE=DATE:20260301\r\n");
    expect(ics).not.toContain("nope");
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2); // the injected line break did not create a third event (it is only escaped text inside the summary)
    expect(unfold(ics)).toContain("SUMMARY:x\\nEND:VEVENT\\nBEGIN:VEVENT");
  });
  it("folds long lines at 75 octets without ever splitting a character", () => {
    const text = "Étude de la variance ".repeat(10) + "📈".repeat(30);
    const folded = foldLine(`SUMMARY:${text}`);
    for (const line of folded.split("\r\n")) expect(octets(line)).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").slice(1).every((l) => l.startsWith(" "))).toBe(true);
    expect(unfold(folded)).toBe(`SUMMARY:${text}`); // nothing lost, no broken emoji
    expect(foldLine("short")).toBe("short");
  });
  it("makes safe download names", () => {
    expect(safeFilename("QMB 3250 – Statistics/Business", "plan")).toBe("klierly-qmb-3250-statistics-business-plan");
    expect(safeFilename("日本語", "flashcards")).toBe("klierly-course-flashcards");
    expect(safeFilename('a"b\r\nc', "x")).not.toMatch(/["\r\n]/);
  });
});

describe("cost estimate shown before a build", () => {
  const base = { numericGenerators: 6, mcqItems: 8 };
  it("grows with the modules chosen and with calculation questions", () => {
    const one = estimateBuild({ modules: 1, ...base, solverEnabled: false }), three = estimateBuild({ modules: 3, ...base, solverEnabled: false });
    expect(three.requests).toBeGreaterThan(one.requests);
    expect(three.concepts).toBe(3 * CONCEPTS_PER_MODULE);
    const calc = estimateBuild({ modules: 3, ...base, solverEnabled: true });
    expect(calc.requests).toBeGreaterThan(three.requests * 2);
    expect(calc.requests % 5).toBe(0);
    expect(estimateBuild({ modules: 0, ...base, solverEnabled: true }).requests).toBeLessThanOrEqual(5);
    expect(one.note).toContain("conceptual questions only");
  });
  it("tells the student plainly whether today's allowance covers it", () => {
    const e = estimateBuild({ modules: 2, ...base, solverEnabled: false });
    expect(estimateAdvice(e, { used: 0, limit: 500 })).toMatchObject({ tight: false, text: expect.stringContaining("left today.") });
    const tight = estimateAdvice(e, { used: 490, limit: 500 });
    expect(tight.tight).toBe(true);
    expect(tight.text).toContain("stop partway");
    expect(tight.text).toContain("press Build again");
    expect(estimateAdvice(e, { used: 600, limit: 500 }).text).toContain("0 left today");
    expect(estimateAdvice(e, null)).toMatchObject({ tight: false });
  });
});
