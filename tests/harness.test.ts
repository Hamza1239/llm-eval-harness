import { describe, expect, it } from "vitest";
import { buildContext } from "../src/context.js";
import { loadDataset } from "../src/dataset.js";
import { ExtractiveAnswerer, LexicalJudge } from "../src/providers/lexical.js";
import { summarize, sweep } from "../src/run.js";
import type { Answer, Answerer, CaseResult, Doc } from "../src/types.js";

const dataset = await loadDataset("data/sample");

describe("dataset", () => {
  it("loads docs and cases with titles", () => {
    expect(dataset.docs).toHaveLength(8);
    expect(dataset.cases.length).toBeGreaterThanOrEqual(6);
    expect(dataset.docs.find((d) => d.id === "trial-summary")?.title).toBe("VEL-301 trial summary (fictional)");
  });
});

describe("buildContext", () => {
  const c = dataset.cases.find((x) => x.id === "half-life-and-interactions")!;

  it("always includes every relevant document", () => {
    for (const size of [2, 4, 8]) {
      const ids = buildContext(c, dataset.docs, size).map((d) => d.id);
      expect(ids).toHaveLength(size);
      expect(ids).toEqual(expect.arrayContaining(c.relevantDocs));
    }
  });

  it("is deterministic for the same seed", () => {
    const a = buildContext(c, dataset.docs, 5, 7).map((d) => d.id);
    const b = buildContext(c, dataset.docs, 5, 7).map((d) => d.id);
    expect(a).toEqual(b);
  });

  it("rejects a context smaller than the relevant set", () => {
    expect(() => buildContext(c, dataset.docs, 1)).toThrow(/smaller than/);
  });
});

describe("LexicalJudge", () => {
  const judge = new LexicalJudge();
  const doc: Doc = { id: "d", title: "d", text: "Nausea occurred in 7% of patients and was mild." };

  it("finds a fact only when every keyword is present", async () => {
    const fact = { id: "f", text: "", keywords: ["nausea", "7%"] };
    expect(await judge.factPresent(fact, { claims: [{ text: "Nausea affected 7% of patients.", cites: ["d"] }] })).toBe(true);
    expect(await judge.factPresent(fact, { claims: [{ text: "Nausea was common.", cites: ["d"] }] })).toBe(false);
  });

  it("flags a claim the cited text does not support", async () => {
    expect((await judge.claimSupported({ text: "Nausea occurred in 7% of patients.", cites: ["d"] }, [doc])).supported).toBe(true);
    expect((await judge.claimSupported({ text: "Liver failure caused three deaths.", cites: ["d"] }, [doc])).supported).toBe(false);
  });
});

describe("sweep", () => {
  it("grades a hallucinating answerer as unsupported", async () => {
    const liar: Answerer = {
      name: "liar",
      async answer(_q: string, context: Doc[]): Promise<Answer> {
        return { claims: [{ text: "Veltrazine cured all patients within one week.", cites: [context[0]!.id] }] };
      },
    };
    const r = await sweep(dataset, liar, new LexicalJudge(), { contextSizes: [2] });
    expect(r.summaries[0]!.unsupportedClaimRate).toBe(1);
    expect(r.summaries[0]!.missedFactRate).toBe(1);
  });

  it("treats a citation outside the context as unsupported", async () => {
    const badCite: Answerer = {
      name: "bad-cite",
      async answer(): Promise<Answer> {
        return { claims: [{ text: "61% reached PASI 75.", cites: ["not-in-context"] }] };
      },
    };
    const r = await sweep(dataset, badCite, new LexicalJudge(), { contextSizes: [2] });
    expect(r.results[0]!.unsupportedClaims[0]!.reason).toMatch(/no document from the context/);
  });

  it("runs the offline baseline end to end", async () => {
    const r = await sweep(dataset, new ExtractiveAnswerer(), new LexicalJudge(), { contextSizes: [2, 8] });
    expect(r.summaries.map((s) => s.contextSize)).toEqual([2, 8]);
    expect(r.results).toHaveLength(dataset.cases.length * 2);
    for (const s of r.summaries) {
      expect(s.missedFactRate).toBeGreaterThanOrEqual(0);
      expect(s.missedFactRate).toBeLessThanOrEqual(1);
    }
  });
});

describe("summarize", () => {
  it("computes rates over facts, claims and cases", () => {
    const base = { contextSize: 3, contextDocs: [], answer: { claims: [] } };
    const results: CaseResult[] = [
      { ...base, caseId: "a", missedFacts: ["x"], totalFacts: 2, unsupportedClaims: [], totalClaims: 2 },
      { ...base, caseId: "b", missedFacts: [], totalFacts: 2, unsupportedClaims: [], totalClaims: 2 },
    ];
    expect(summarize(3, results)).toEqual({ contextSize: 3, cases: 2, missedFactRate: 0.25, unsupportedClaimRate: 0, errorRate: 0.5 });
  });
});
