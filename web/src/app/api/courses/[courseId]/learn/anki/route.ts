import { getUser } from "@/lib/auth";
import { ankiExport } from "@/lib/learn/export";
import { rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (message: string, status: number) => Response.json({ error: { message } }, { status, headers: { "Cache-Control": "private, no-store" } });

/** Flashcards for Anki (File → Import). Re-importing the same file updates the cards instead of duplicating them. */
export async function GET(_req: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const user = await getUser();
  if (!user) return fail("Sign in to download your flashcards.", 401);
  if (!rateLimit(`anki-export:${user.id}`, 30, 15 * 60_000).ok) return fail("Too many downloads. Try again in a few minutes.", 429);
  const out = await ankiExport(user.id, (await params).courseId);
  if (!out) return fail("That course was not found.", 404);
  if (out.cards === 0) return fail("There are no flashcards yet. Build your study guide first.", 404);
  return new Response(out.text, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${out.filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
