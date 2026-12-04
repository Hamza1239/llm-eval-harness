# llm-eval-harness

Measure two failure modes of document-grounded LLM answers, and how they change as you put more documents into the context:

- **Missed facts**: the answer leaves out something the source documents state.
- **Unsupported claims**: the answer states something its cited documents do not support (a hallucination, or a citation to the wrong document).

Giving an agent more "guardrail" documents feels safer, but it can make answers worse. This harness makes that measurable: it runs every question at several context sizes, padding the relevant documents with realistic distractors, and reports the error rates side by side.

```
llm-eval --provider claude --context 2,4,6,8

┌──────────────┬──────────────┬────────────────────┬──────────────────────┐
│ context docs │ missed facts │ unsupported claims │ cases with any error │
├──────────────┼──────────────┼────────────────────┼──────────────────────┤
│ 2            │ …            │ …                  │ …                    │
│ 8            │ …            │ …                  │ …                    │
└──────────────┴──────────────┴────────────────────┴──────────────────────┘
```

## How it works

```
dataset (docs + cases)
        │
        ▼
buildContext(case, size)   relevant docs + seeded distractors, shuffled
        │
        ▼
Answerer                   system under test; returns claims, each citing doc ids
        │
        ▼
Judge                      1) is each expected fact present?
                           2) is each claim supported by the documents it cites?
        │
        ▼
report.md / report.html / results.json
```

- **Answerer** and **Judge** are interfaces (`src/types.ts`). Two implementations ship:
  - `claude`: the answerer and an LLM-as-judge, using the Anthropic SDK with structured outputs (Zod schemas), so every answer is a typed list of claims with citations.
  - `baseline`: an offline extractive answerer and a lexical judge (keyword and token-overlap rules). It makes no API calls, so tests and CI run without a key. It is a pipeline check and a floor to compare models against, not a measure of any model.
- A claim that cites a document **outside its context** is always counted as unsupported, so the judge cannot be gamed by citing something the model never saw.
- Context selection is **deterministic** (seeded), so two runs with the same seed compare the same inputs.

## Quick start

```bash
npm install
npm test                 # 13 tests, no API key needed
npm run eval:baseline    # offline run on the sample dataset
```

Run it against Claude (needs `ANTHROPIC_API_KEY`):

```bash
export ANTHROPIC_API_KEY=...
npm run eval:claude -- --context 2,4,6,8
# or pick the model and effort, and use a cheaper judge:
npx tsx src/cli.ts --provider claude --model claude-opus-5-5 --effort high --judge claude --out reports/opus
```

Reports land in `reports/<run>/`: a Markdown summary with every failure listed, an HTML page with a chart of the three rates against context size, and the raw `results.json`.

## Bring your own data

A dataset is a folder:

```
my-dataset/
  docs/*.md        one document per file; the first "# " heading is its title
  cases.json       questions, the docs that answer them, and the facts a correct answer contains
```

```json
{
  "id": "hepatic-dosing",
  "question": "What dose is recommended in moderate hepatic impairment?",
  "relevantDocs": ["dosing-guidance"],
  "expectedFacts": [
    { "id": "hepatic-20mg", "text": "The dose is reduced to 20 mg once daily", "keywords": ["20 mg", "moderate hepatic"] }
  ]
}
```

`keywords` are used only by the offline lexical judge; the Claude judge grades the fact `text` and allows paraphrase.

The bundled `data/sample` set describes **veltrazine, a fictional drug**. Every name, number and trial in it is invented for testing.

## Results

| Run | 2 docs | 4 docs | 6 docs | 8 docs |
|---|---|---|---|---|
| Offline baseline, missed facts | 11.1% | 11.1% | 11.1% | 11.1% |
| Offline baseline, unsupported claims | 0.0% | 0.0% | 0.0% | 0.0% |

The baseline misses one fact (a two-document question where the half-life sentence never ranks in its top three). Claude results will be added here after a measured run.

## Using it as a library

```ts
import { loadDataset, sweep, ClaudeAnswerer, ClaudeJudge, toMarkdown } from "llm-eval-harness";

const data = await loadDataset("data/sample");
const result = await sweep(data, new ClaudeAnswerer(), new ClaudeJudge({ effort: "low" }), { contextSizes: [2, 6] });
console.log(toMarkdown(result));
```

Implement `Answerer` to evaluate your own agent or RAG pipeline: it only has to return `{ claims: [{ text, cites }] }`.

## Project layout

```
src/
  types.ts            data model and the Answerer / Judge interfaces
  dataset.ts          loads and validates a dataset folder (Zod)
  context.ts          seeded context builder with distractors
  run.ts              sweep runner, concurrency-limited, plus rate summaries
  report.ts           Markdown and HTML (inline SVG chart) reports
  providers/claude.ts Anthropic SDK answerer and judge (structured outputs)
  providers/lexical.ts offline baseline answerer and judge
  cli.ts              command-line entry point
tests/                Vitest suite (no network)
```

## License

MIT
