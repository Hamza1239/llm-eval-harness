import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Dataset, Doc, EvalCase } from "./types.js";

const CaseSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  relevantDocs: z.array(z.string()).min(1),
  expectedFacts: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
        keywords: z.array(z.string().min(1)).min(1),
      }),
    )
    .min(1),
});

/**
 * Loads a dataset directory:
 *   docs/*.md   - one document per file; the first `# ` heading is the title
 *   cases.json  - array of evaluation cases
 */
export async function loadDataset(dir: string): Promise<Dataset> {
  const docsDir = path.join(dir, "docs");
  const files = (await readdir(docsDir)).filter((f) => f.endsWith(".md")).sort();
  const docs: Doc[] = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(path.join(docsDir, file), "utf8");
      const heading = text.match(/^#\s+(.+)$/m);
      return { id: file.replace(/\.md$/, ""), title: heading?.[1]?.trim() ?? file, text };
    }),
  );

  const raw = JSON.parse(await readFile(path.join(dir, "cases.json"), "utf8"));
  const cases: EvalCase[] = z.array(CaseSchema).parse(raw);

  const ids = new Set(docs.map((d) => d.id));
  for (const c of cases) {
    for (const ref of c.relevantDocs) {
      if (!ids.has(ref)) throw new Error(`case ${c.id} references unknown doc "${ref}"`);
    }
  }
  return { name: path.basename(path.resolve(dir)), docs, cases };
}
