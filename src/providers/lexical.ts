import type { Answer, Answerer, Claim, Doc, ExpectedFact, Judge, SupportVerdict } from "../types.js";

/**
 * Offline baseline. No model calls: answers by extracting the sentences that best
 * overlap the question, and judges with keyword and token-overlap rules.
 * Use it to test the pipeline, in CI, and as a floor to compare real models against.
 * Its scores are not a measure of any LLM.
 */

const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or that the this to was were what which who with how does did do".split(" "),
);

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9%.]+/g) ?? [])
    .map((t) => t.replace(/\.$/, ""))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function sentences(doc: Doc): string[] {
  return doc.text
    .replace(/^#.*$/gm, "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);
}

export class ExtractiveAnswerer implements Answerer {
  readonly name = "extractive-baseline";
  constructor(private readonly maxClaims = 3) {}

  async answer(question: string, context: Doc[]): Promise<Answer> {
    const q = new Set(tokens(question));
    const scored = context.flatMap((doc) =>
      sentences(doc).map((s) => ({ doc, s, score: tokens(s).filter((t) => q.has(t)).length })),
    );
    scored.sort((a, b) => b.score - a.score);
    const claims: Claim[] = scored
      .filter((x) => x.score > 0)
      .slice(0, this.maxClaims)
      .map((x) => ({ text: x.s, cites: [x.doc.id] }));
    return { claims };
  }
}

export class LexicalJudge implements Judge {
  readonly name = "lexical";
  constructor(private readonly supportThreshold = 0.6) {}

  async factPresent(fact: ExpectedFact, answer: Answer): Promise<boolean> {
    const text = answer.claims.map((c) => c.text).join(" ").toLowerCase();
    return fact.keywords.every((k) => text.includes(k.toLowerCase()));
  }

  async claimSupported(claim: Claim, cited: Doc[]): Promise<SupportVerdict> {
    const source = new Set(cited.flatMap((d) => tokens(d.text)));
    const claimTokens = tokens(claim.text);
    if (claimTokens.length === 0) return { supported: false, reason: "empty claim" };
    const covered = claimTokens.filter((t) => source.has(t)).length / claimTokens.length;
    return covered >= this.supportThreshold
      ? { supported: true, reason: `${Math.round(covered * 100)}% of claim tokens appear in the cited text` }
      : { supported: false, reason: `only ${Math.round(covered * 100)}% of claim tokens appear in the cited text` };
  }
}
