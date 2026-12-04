import type { Doc, EvalCase } from "./types.js";

/** Small deterministic PRNG (mulberry32) so context selection is reproducible across runs. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Builds the context for one case at a given size: every relevant document,
 * padded with distractor documents (the rest of the pool) up to `size`, then shuffled.
 * The same case, size and seed always produce the same context.
 */
export function buildContext(c: EvalCase, pool: Doc[], size: number, seed = 1): Doc[] {
  const relevant = pool.filter((d) => c.relevantDocs.includes(d.id));
  if (size < relevant.length) {
    throw new Error(`context size ${size} is smaller than the ${relevant.length} relevant docs of case ${c.id}`);
  }
  const rand = rng(seed ^ hash(c.id) ^ size);
  const distractors = pool.filter((d) => !c.relevantDocs.includes(d.id));
  shuffle(distractors, rand);
  const chosen = [...relevant, ...distractors.slice(0, size - relevant.length)];
  return shuffle(chosen, rand);
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}
