import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { ClaudeAnswerer, ClaudeJudge } from "../src/providers/claude.js";

/** Minimal stand-in for the SDK client: returns queued parsed outputs and records requests. */
function fakeClient(outputs: unknown[], stop_reason = "end_turn") {
  const calls: any[] = [];
  const client = {
    messages: {
      parse: async (req: unknown) => {
        calls.push(req);
        return { stop_reason, parsed_output: outputs.shift() ?? null };
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const docs = [{ id: "trial-summary", title: "t", text: "61% reached PASI 75." }];

describe("ClaudeAnswerer", () => {
  it("sends the documents with their ids and returns the parsed claims", async () => {
    const { client, calls } = fakeClient([{ claims: [{ text: "61% reached PASI 75.", cites: ["trial-summary"] }] }]);
    const answer = await new ClaudeAnswerer({ client }).answer("What was the response?", docs);

    expect(answer.claims[0]!.cites).toEqual(["trial-summary"]);
    expect(calls[0].model).toBe("claude-opus-5-5");
    expect(calls[0].output_config.effort).toBe("medium");
    expect(calls[0].messages[0].content).toContain('<document id="trial-summary">');
  });

  it("raises on a refusal instead of returning an empty answer", async () => {
    const { client } = fakeClient([null], "refusal");
    await expect(new ClaudeAnswerer({ client }).answer("q", docs)).rejects.toThrow(/refused/);
  });
});

describe("ClaudeJudge", () => {
  it("returns the model's verdicts", async () => {
    const { client } = fakeClient([{ present: true, evidence: "stated" }, { supported: false, reason: "not in source" }]);
    const judge = new ClaudeJudge({ client, model: "claude-sonnet-5-5", effort: "low" });

    expect(judge.name).toBe("claude-judge:claude-sonnet-5-5:low");
    expect(await judge.factPresent({ id: "f", text: "61%", keywords: ["61%"] }, { claims: [] })).toBe(true);
    expect(await judge.claimSupported({ text: "x", cites: ["trial-summary"] }, docs)).toEqual({
      supported: false,
      reason: "not in source",
    });
  });
});
