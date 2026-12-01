import { and, asc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { renderAnki, renderIcs, safeFilename, stableId, type AnkiCard, type IcsEvent } from "@/lib/export-formats";

const owned = async (userId: string, courseId: string) => {
  if (!/^[0-9a-f-]{36}$/.test(courseId)) return null;
  return (await db.select().from(schema.courses).where(and(eq(schema.courses.id, courseId), eq(schema.courses.userId, userId))).limit(1))[0] ?? null;
};

/** Flashcards from the study guide: what each concept is, its formulas, and what this course does differently. Only the student's own, ready concepts. */
export async function ankiExport(userId: string, courseId: string): Promise<{ filename: string; text: string; cards: number } | null> {
  const course = await owned(userId, courseId);
  if (!course) return null;
  const rows = await db.select({ c: schema.lmConcepts, module: schema.modules.name }).from(schema.lmConcepts)
    .leftJoin(schema.modules, eq(schema.modules.id, schema.lmConcepts.moduleId))
    .where(and(eq(schema.lmConcepts.courseId, courseId), eq(schema.lmConcepts.userId, userId), eq(schema.lmConcepts.status, "ready")))
    .orderBy(asc(schema.lmConcepts.position));
  const cards: AnkiCard[] = [];
  for (const { c, module } of rows) {
    const tags = module ? [module] : [];
    if (c.short) cards.push({ id: stableId(courseId, c.id, "idea"), front: `${c.title}: what is it?`, back: [c.short, c.why].filter(Boolean).join("\n\n"), tags });
    c.formulas.forEach((f, i) => cards.push({ id: stableId(courseId, c.id, "formula", String(i)), front: `${c.title}: ${f.name}`, back: [f.text, f.note].filter(Boolean).join("\n\n"), tags }));
    c.instructorRules.forEach((r, i) => cards.push({ id: stableId(courseId, c.id, "rule", String(i)), front: `${c.title}: what does this course do differently?`, back: r.rule, tags }));
  }
  const text = renderAnki(cards, `Klierly::${course.name}`);
  return { filename: `${safeFilename(course.name, "flashcards")}.txt`, text, cards: text.split("\n").filter((l) => l && !l.startsWith("#")).length };
}

/** The exam date and the study-plan sessions as all-day calendar events. Skipped sessions are left out. */
export async function planCalendar(userId: string, courseId: string): Promise<{ filename: string; text: string; events: number } | null> {
  const course = await owned(userId, courseId);
  if (!course) return null;
  const [plan] = await db.select().from(schema.examPlans).where(and(eq(schema.examPlans.courseId, courseId), eq(schema.examPlans.userId, userId))).limit(1);
  if (!plan) return { filename: `${safeFilename(course.name, "plan")}.ics`, text: renderIcs([], { name: `${course.name} study plan`, stampAt: new Date(0) }), events: 0 };
  const sessions = await db.select().from(schema.planSessions)
    .where(and(eq(schema.planSessions.planId, plan.id), eq(schema.planSessions.userId, userId), ne(schema.planSessions.status, "skipped")))
    .orderBy(asc(schema.planSessions.date));
  const topicNames = new Map((await db.select({ id: schema.topics.id, name: schema.topics.name }).from(schema.topics).where(eq(schema.topics.courseId, courseId))).map((t) => [t.id, t.name]));
  const events: IcsEvent[] = [{ id: `exam-${plan.id}`, date: plan.examDate, title: `Exam: ${course.name}` }];
  for (const s of sessions) {
    const topics = s.topicIds.map((id) => topicNames.get(id)).filter((n): n is string => Boolean(n));
    events.push({ id: s.id, date: s.date, title: `${s.status === "done" ? "Done: " : "Study: "}${s.title}`, description: [`${s.minutes} minutes`, topics.length ? `Topics: ${topics.join(", ")}` : ""].filter(Boolean).join("\n") });
  }
  return { filename: `${safeFilename(course.name, "plan")}.ics`, text: renderIcs(events, { name: `${course.name} study plan`, stampAt: plan.generatedAt }), events: events.length };
}
