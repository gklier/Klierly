import { getUser } from "@/lib/auth";
import { planCalendar } from "@/lib/learn/export";
import { rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (message: string, status: number) => Response.json({ error: { message } }, { status, headers: { "Cache-Control": "private, no-store" } });

/** The exam date and study plan as an .ics file for Apple Calendar, Google Calendar or Outlook. Re-importing updates the entries. */
export async function GET(_req: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const user = await getUser();
  if (!user) return fail("Sign in to download your calendar.", 401);
  if (!rateLimit(`plan-ics:${user.id}`, 30, 15 * 60_000).ok) return fail("Too many downloads. Try again in a few minutes.", 429);
  const out = await planCalendar(user.id, (await params).courseId);
  if (!out) return fail("That course was not found.", 404);
  if (out.events === 0) return fail("Make a study plan first, then download it.", 404);
  return new Response(out.text, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${out.filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
