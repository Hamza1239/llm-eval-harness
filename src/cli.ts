#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { loadDataset } from "./dataset.js";
import { ClaudeAnswerer, ClaudeJudge, DEFAULT_MODEL } from "./providers/claude.js";
import { ExtractiveAnswerer, LexicalJudge } from "./providers/lexical.js";
import { toHtml, toMarkdown } from "./report.js";
import { sweep } from "./run.js";

const HELP = `Usage: llm-eval [options]

  --data <dir>          dataset directory (default: data/sample)
  --provider <name>     "baseline" (offline, no API calls) or "claude" (default: baseline)
  --judge <name>        "lexical" or "claude" (default: same as provider)
  --context <list>      context sizes to sweep, e.g. 2,4,6,8 (default: 2,4,6,8)
  --model <id>          Claude model (default: ${DEFAULT_MODEL})
  --effort <level>      low | medium | high | xhigh | max (default: medium)
  --concurrency <n>     parallel cases (default: 4)
  --seed <n>            context shuffle seed (default: 1)
  --out <dir>           where to write report.md, report.html, results.json (default: reports)
`;

const { values } = parseArgs({
  options: {
    data: { type: "string", default: "data/sample" },
    provider: { type: "string", default: "baseline" },
    judge: { type: "string" },
    context: { type: "string", default: "2,4,6,8" },
    model: { type: "string", default: DEFAULT_MODEL },
    effort: { type: "string", default: "medium" },
    concurrency: { type: "string", default: "4" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "reports" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  process.stdout.write(HELP);
  process.exit(0);
}

const contextSizes = values.context!.split(",").map((s) => Number.parseInt(s, 10));
if (contextSizes.some((n) => !Number.isInteger(n) || n < 1)) throw new Error(`invalid --context "${values.context}"`);

const claudeOpts = { model: values.model, effort: values.effort as "medium" };
const answerer = values.provider === "claude" ? new ClaudeAnswerer(claudeOpts) : new ExtractiveAnswerer();
const judgeName = values.judge ?? (values.provider === "claude" ? "claude" : "lexical");
const judge = judgeName === "claude" ? new ClaudeJudge(claudeOpts) : new LexicalJudge();

const dataset = await loadDataset(values.data!);
const result = await sweep(dataset, answerer, judge, {
  contextSizes,
  seed: Number(values.seed),
  concurrency: Number(values.concurrency),
  onProgress: (done, total) => process.stderr.isTTY && process.stderr.write(`\r${done}/${total} cases`),
});
process.stderr.write("\n");

await mkdir(values.out!, { recursive: true });
await writeFile(path.join(values.out!, "results.json"), JSON.stringify(result, null, 2));
await writeFile(path.join(values.out!, "report.md"), toMarkdown(result));
await writeFile(path.join(values.out!, "report.html"), toHtml(result));

console.table(
  result.summaries.map((s) => ({
    "context docs": s.contextSize,
    "missed facts": `${(s.missedFactRate * 100).toFixed(1)}%`,
    "unsupported claims": `${(s.unsupportedClaimRate * 100).toFixed(1)}%`,
    "cases with any error": `${(s.errorRate * 100).toFixed(1)}%`,
  })),
);
console.log(`Reports written to ${values.out}/`);
