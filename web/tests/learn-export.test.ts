import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, getPool, schema } from "@/db";
import { deleteAccount } from "@/lib/courses";
import { ankiExport, planCalendar } from "@/lib/learn/export";
import { makeCourse, makeUser, prepareDb } from "./helpers";

let a: Awaited<ReturnType<typeof makeUser>>, b: Awaited<ReturnType<typeof makeUser>>, courseId: string, planId: string;

beforeAll(async () => {
  await prepareDb();
  a = await makeUser("exporter"); b = await makeUser("outsider");
  courseId = (await makeCourse(a.id, "QMB 3250 – Statistics")).id;
  const [mod] = await db.insert(schema.modules).values({ userId: a.id, courseId, name: "Module 17: Time series", position: 1 }).returning();
  const base = { userId: a.id, courseId, moduleId: mod.id, minutes: 10 };
  await db.insert(schema.lmConcepts).values([
    { ...base, slug: "sma", title: "Simple moving average", position: 0, status: "ready", short: "Average of the last k values.", why: "A guaranteed exam calculation.", formulas: [{ name: "SMA forecast", text: "F(t+1) = (y_t + … + y_{t-k+1}) / k", note: "k < n" }], instructorRules: [{ rule: "Use the most recent k values, not the first k.", evidence: [] }] },
    { ...base, slug: "draft", title: "Not ready", position: 1, status: "draft", short: "should not appear", formulas: [{ name: "hidden", text: "hidden" }] },
    { ...base, slug: "hash", title: "# Hash heading", position: 2, status: "ready", short: "starts with a hash", why: "" },
  ]);
  const [plan] = await db.insert(schema.examPlans).values({ userId: a.id, courseId, examDate: "2026-12-09", minutesPerDay: 45, generatedAt: new Date("2026-11-20T01:02:03Z") }).returning();
  planId = plan.id;
  await db.insert(schema.planSessions).values([
    { userId: a.id, courseId, planId, date: "2026-12-01", kind: "learn", title: "Module 17 lesson", minutes: 45, status: "planned" },
    { userId: a.id, courseId, planId, date: "2026-12-02", kind: "drill", title: "Drill: smoothing", minutes: 30, status: "done" },
    { userId: a.id, courseId, planId, date: "2026-12-03", kind: "review", title: "Skipped one", minutes: 30, status: "skipped" },
  ]);
}, 60_000);

afterAll(async () => { await deleteAccount(a.id); await deleteAccount(b.id); await getPool().end(); });

describe("Anki export of the study guide", () => {
  it("has a card per idea, formula and instructor rule, only for ready concepts, in the student's deck", async () => {
    const out = (await ankiExport(a.id, courseId))!;
    expect(out.filename).toBe("klierly-qmb-3250-statistics-flashcards.txt");
    const rows = out.text.split("\n").filter((l) => l && !l.startsWith("#")).map((r) => r.split("\t"));
    expect(rows).toHaveLength(4); // SMA: idea + formula + rule; the # concept: idea. The draft concept is not exported.
    expect(out.cards).toBe(4);
    expect(rows.every((r) => r.length === 5)).toBe(true);
    expect(out.text).not.toContain("should not appear");
    const formula = rows.find((r) => r[0].includes("SMA forecast"))!;
    expect(formula[1]).toContain("F(t+1) = (y_t + …"); expect(formula[1]).toContain("k &lt; n"); // plain text is escaped for Anki's HTML mode
    expect(formula[2]).toBe("Klierly:QMB 3250 – Statistics");
    expect(formula[3]).toBe("Module_17:_Time_series");
    expect(rows.some((r) => r[0].startsWith("&#35;"))).toBe(true); // a title starting with # cannot turn the row into a comment
  });
  it("gives every card the same id each time, so re-importing updates instead of duplicating", async () => {
    const ids = (t: string) => t.split("\n").filter((l) => l && !l.startsWith("#")).map((r) => r.split("\t")[4]);
    const first = ids((await ankiExport(a.id, courseId))!.text), second = ids((await ankiExport(a.id, courseId))!.text);
    expect(first).toEqual(second);
    expect(new Set(first).size).toBe(first.length);
  });
  it("is private: another account, a malformed id and an unknown course all get nothing", async () => {
    expect(await ankiExport(b.id, courseId)).toBeNull();
    expect(await ankiExport(a.id, "not-a-uuid")).toBeNull();
    expect(await ankiExport(a.id, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});

describe("study-plan calendar", () => {
  it("contains the exam and the planned and finished sessions, not the skipped one, with stable ids", async () => {
    const out = (await planCalendar(a.id, courseId))!;
    expect(out.filename).toBe("klierly-qmb-3250-statistics-plan.ics");
    expect(out.events).toBe(3);
    expect(out.text).toContain("SUMMARY:Exam: QMB 3250 – Statistics");
    expect(out.text).toContain("DTSTART;VALUE=DATE:20261209");
    expect(out.text).toContain("SUMMARY:Study: Module 17 lesson");
    expect(out.text).toContain("SUMMARY:Done: Drill: smoothing");
    expect(out.text).not.toContain("Skipped one");
    expect(out.text).toContain("DTSTAMP:20261120T010203Z"); // from when the plan was generated, so the same plan gives the same file
    expect((await planCalendar(a.id, courseId))!.text).toBe(out.text);
    expect(out.text).toContain(`UID:exam-${planId}@klierly`);
  });
  it("is empty without a plan, and private", async () => {
    const other = (await makeCourse(a.id, "No plan yet")).id;
    expect((await planCalendar(a.id, other))!.events).toBe(0);
    expect(await planCalendar(b.id, courseId)).toBeNull();
  });
});
