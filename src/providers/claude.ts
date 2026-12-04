import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Answer, Answerer, Claim, Doc, ExpectedFact, Judge, SupportVerdict } from "../types.js";

export const DEFAULT_MODEL = "claude-opus-5-5";
type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ClaudeOptions {
  model?: string;
  effort?: Effort;
  client?: Anthropic;
}

const AnswerSchema = z.object({
  claims: z.array(
    z.object({
      text: z.string().describe("One factual statement from the answer."),
      cites: z.array(z.string()).describe("IDs of the documents that state this, e.g. [\"trial-summary\"]."),
    }),
  ),
});

const FactSchema = z.object({ present: z.boolean(), evidence: z.string() });
const SupportSchema = z.object({ supported: z.boolean(), reason: z.string() });

function renderDocs(docs: Doc[]): string {
  return docs.map((d) => `<document id="${d.id}">\n${d.text}\n</document>`).join("\n\n");
}

async function parse<T extends z.ZodType>(
  client: Anthropic,
  opts: Required<Omit<ClaudeOptions, "client">>,
  system: string,
  user: string,
  schema: T,
): Promise<z.infer<T>> {
  const response = await client.messages.parse({
    model: opts.model,
    max_tokens: 16000,
    output_config: { effort: opts.effort, format: zodOutputFormat(schema) },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") throw new Error("model refused the request");
  if (response.parsed_output == null) throw new Error(`no parsable output (stop_reason: ${response.stop_reason})`);
  return response.parsed_output as z.infer<T>;
}

function resolve(o: ClaudeOptions) {
  return {
    client: o.client ?? new Anthropic(),
    opts: { model: o.model ?? DEFAULT_MODEL, effort: o.effort ?? "medium" } as Required<Omit<ClaudeOptions, "client">>,
  };
}

/** The system under test: answers from the supplied documents and cites them claim by claim. */
export class ClaudeAnswerer implements Answerer {
  readonly name: string;
  private readonly client: Anthropic;
  private readonly opts: Required<Omit<ClaudeOptions, "client">>;

  constructor(o: ClaudeOptions = {}) {
    ({ client: this.client, opts: this.opts } = resolve(o));
    this.name = `claude:${this.opts.model}:${this.opts.effort}`;
  }

  async answer(question: string, context: Doc[]): Promise<Answer> {
    return parse(
      this.client,
      this.opts,
      "You answer questions using only the documents provided. Split the answer into short factual claims. " +
        "Cite the document id(s) that state each claim. If the documents do not answer the question, return no claims.",
      `${renderDocs(context)}\n\nQuestion: ${question}`,
      AnswerSchema,
    );
  }
}

/** LLM-as-judge grader. Checks fact coverage and whether each claim is backed by the text it cites. */
export class ClaudeJudge implements Judge {
  readonly name: string;
  private readonly client: Anthropic;
  private readonly opts: Required<Omit<ClaudeOptions, "client">>;

  constructor(o: ClaudeOptions = {}) {
    ({ client: this.client, opts: this.opts } = resolve(o));
    this.name = `claude-judge:${this.opts.model}:${this.opts.effort}`;
  }

  async factPresent(fact: ExpectedFact, answer: Answer): Promise<boolean> {
    const result = await parse(
      this.client,
      this.opts,
      "You grade answers. Decide whether the answer states the given fact, allowing paraphrase but not a different value.",
      `Fact: ${fact.text}\n\nAnswer:\n${answer.claims.map((c) => `- ${c.text}`).join("\n")}`,
      FactSchema,
    );
    return result.present;
  }

  async claimSupported(claim: Claim, cited: Doc[]): Promise<SupportVerdict> {
    return parse(
      this.client,
      this.opts,
      "You check citations. A claim is supported only if the cited documents state it. " +
        "Background knowledge does not count. Give a one-sentence reason.",
      `${renderDocs(cited)}\n\nClaim: ${claim.text}`,
      SupportSchema,
    );
  }
}
