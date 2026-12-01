/**
 * What a study-guide build will ask of the AI provider, shown BEFORE the student presses Build, so a build is never a surprise
 * (and never silently stops halfway on a daily limit). It is an estimate: concepts per module are not known until the build reads the material.
 */
export type BuildEstimate = { requests: number; concepts: number; note: string };

export const CONCEPTS_PER_MODULE = 5;       // typical; the real number comes from the course material
const SHARE_WITH_FORMULAS = 0.6;             // concepts that have calculations (only these need numeric generators)

export function estimateBuild(opts: { modules: number; numericGenerators: number; mcqItems: number; solverEnabled: boolean }): BuildEstimate {
  const modules = Math.max(0, Math.floor(opts.modules));
  const concepts = modules * CONCEPTS_PER_MODULE;
  // analysis once; concept graph per module; per concept: lesson + conceptual questions (write, blind answer, critic)
  let requests = 1 + modules + concepts * (1 + 3);
  // per calculation concept: each generator is written and independently re-solved (2 requests), allowing for some retries
  if (opts.solverEnabled) requests += Math.round(concepts * SHARE_WITH_FORMULAS * opts.numericGenerators * 2 * 1.3);
  requests = Math.ceil(requests / 5) * 5;
  return { requests, concepts, note: opts.solverEnabled ? "includes calculation questions" : "conceptual questions only (calculation questions need the isolated solver)" };
}

/** Plain-language comparison with what is left of today's allowance. `limit` is the daily request limit, `used` what is already spent. */
export function estimateAdvice(e: BuildEstimate, quota: { used: number; limit: number } | null): { text: string; tight: boolean } {
  const base = `About ${e.requests} AI requests for roughly ${e.concepts} concepts (${e.note}).`;
  if (!quota) return { text: base, tight: false };
  const left = Math.max(0, quota.limit - quota.used);
  if (e.requests <= left) return { text: `${base} You have ${left} left today.`, tight: false };
  return { text: `${base} You have ${left} left today, so the build will stop partway. Finished work is kept; press Build again after your allowance resets to continue.`, tight: true };
}
