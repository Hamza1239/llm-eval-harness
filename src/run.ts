import { buildContext } from "./context.js";
import type { Answerer, CaseResult, Dataset, Judge, RunSummary, SweepResult } from "./types.js";

export interface SweepOptions {
  contextSizes: number[];
  seed?: number;
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
}

/** Runs every case once per context size and grades each answer. */
export async function sweep(
  dataset: Dataset,
  answerer: Answerer,
  judge: Judge,
  opts: SweepOptions,
): Promise<SweepResult> {
  const startedAt = new Date().toISOString();
  const jobs = opts.contextSizes.flatMap((size) => dataset.cases.map((c) => ({ c, size })));
  let done = 0;

  const results = await mapLimit(jobs, opts.concurrency ?? 4, async ({ c, size }) => {
    const context = buildContext(c, dataset.docs, size, opts.seed);
    const answer = await answerer.answer(c.question, context);
    const byId = new Map(dataset.docs.map((d) => [d.id, d]));

    const missedFacts: string[] = [];
    for (const fact of c.expectedFacts) {
      if (!(await judge.factPresent(fact, answer))) missedFacts.push(fact.id);
    }

    const unsupportedClaims: CaseResult["unsupportedClaims"] = [];
    for (const claim of answer.claims) {
      // A claim may only cite documents that were actually in its context.
      const cited = claim.cites.map((id) => byId.get(id)).filter((d) => d && context.includes(d)) as typeof context;
      const verdict =
        cited.length === 0
          ? { supported: false, reason: "cites no document from the context" }
          : await judge.claimSupported(claim, cited);
      if (!verdict.supported) unsupportedClaims.push({ claim, reason: verdict.reason });
    }

    opts.onProgress?.(++done, jobs.length);
    return {
      caseId: c.id,
      contextSize: size,
      contextDocs: context.map((d) => d.id),
      answer,
      missedFacts,
      totalFacts: c.expectedFacts.length,
      unsupportedClaims,
      totalClaims: answer.claims.length,
    } satisfies CaseResult;
  });

  return {
    dataset: dataset.name,
    answerer: answerer.name,
    judge: judge.name,
    startedAt,
    summaries: opts.contextSizes.map((size) => summarize(size, results.filter((r) => r.contextSize === size))),
    results,
  };
}

export function summarize(contextSize: number, results: CaseResult[]): RunSummary {
  const facts = sum(results, (r) => r.totalFacts);
  const claims = sum(results, (r) => r.totalClaims);
  return {
    contextSize,
    cases: results.length,
    missedFactRate: ratio(sum(results, (r) => r.missedFacts.length), facts),
    unsupportedClaimRate: ratio(sum(results, (r) => r.unsupportedClaims.length), claims),
    errorRate: ratio(results.filter((r) => r.missedFacts.length > 0 || r.unsupportedClaims.length > 0).length, results.length),
  };
}

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const ratio = (n: number, d: number) => (d === 0 ? 0 : n / d);

/** Promise.all with a concurrency cap; preserves input order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}
