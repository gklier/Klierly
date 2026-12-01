# What Klierly took from DeepTutor (and what it did not)

[DeepTutor](https://github.com/HKUDS/DeepTutor) (Apache-2.0, by HKUDS) is a broad, general-purpose tutoring workspace: chat agents, books, multi-engine retrieval, partner bots, a CLI, MCP and skills. I read its README and a few implementations (the review scheduler, the Anki exporter, the calendar exporter). **No code was copied**; Klierly's versions are written for this codebase. What was adopted are ideas and file-format details.

## Adopted in this change
| Idea | In DeepTutor | In Klierly |
|---|---|---|
| **Anki export** | Notebook flashcards to a tab-separated text file with `#separator`, `#html`, `#notetype`, `#deck`, `#tags`, `#guid` columns; a stable id per card so re-import updates | `GET /api/courses/:id/learn/anki`: a card per concept idea, formula and instructor rule. Stable ids. Text is escaped for Anki's HTML mode, and the traps are handled: tabs, line breaks, a leading `#` (Anki treats the line as a comment) and double quotes (can switch Anki into CSV-style quoting) |
| **Calendar export** | RFC 5545 `.ics` with stable UIDs, CRLF, 75-octet folding | `GET /api/courses/:id/plan/calendar`: the exam date and study-plan sessions as all-day events; stable UIDs (`<id>@klierly`); lines folded between whole UTF-8 characters; text escaped so a title cannot add calendar lines; the DTSTAMP comes from when the plan was generated, so the same plan always yields the same file |
| **Cost shown before you commit** | A cost estimate before a Book outline is approved | The Learn module picker shows "About N AI requests for roughly M concepts" and compares it with what is left of today's allowance, with a plain warning when a build would stop partway (and that pressing Build again continues it) |

## Looked at, deliberately not adopted
- **Reviewing and approving generated outlines or learning-path changes.** Klierly's product rule is that students never vet generated content; quality is enforced by the validation pipeline.
- **Memory layers (L1 traces, L2 facts, L3 synthesis), partners, subagents, MCP, CLI apps, skills marketplace.** Large surface and large attack surface; nothing in Klierly's goals needs them yet.
- **Multi-engine RAG, GraphRAG, LightRAG.** Klierly's retrieval is Postgres full-text. A retrieval evaluation harness like DeepTutor's `kb eval` (Recall@k over a gold question set) is a good idea for later, to measure retrieval changes like the "JMP"/"jump" alias.
- **A spaced-review scheduler.** DeepTutor's is an SM-2-style cold-start policy that keeps every review event so the scheduler can be replaced later. Klierly already stores every answer (`lm_answers`), so a "review due today" queue can be added without a data change. Not built in this change.

## Not verified
The exports were tested by parsing and by round-trip checks (folding, escaping, ids, header). **I have not imported the files into real Anki, Apple Calendar, Google Calendar or Outlook.** Please try one import of each.
