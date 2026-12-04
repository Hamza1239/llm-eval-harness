import type { SweepResult } from "./types.js";

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function toMarkdown(r: SweepResult): string {
  const rows = r.summaries
    .map((s) => `| ${s.contextSize} | ${s.cases} | ${pct(s.missedFactRate)} | ${pct(s.unsupportedClaimRate)} | ${pct(s.errorRate)} |`)
    .join("\n");
  const failures = r.results
    .filter((x) => x.missedFacts.length || x.unsupportedClaims.length)
    .map((x) => {
      const missed = x.missedFacts.length ? `missed ${x.missedFacts.join(", ")}` : "";
      const unsup = x.unsupportedClaims.map((u) => `unsupported: "${u.claim.text.slice(0, 80)}" (${u.reason})`).join("; ");
      return `- **${x.caseId}** @ ${x.contextSize} docs: ${[missed, unsup].filter(Boolean).join("; ")}`;
    })
    .join("\n");

  return `# Eval report: ${r.dataset}

- Answerer: \`${r.answerer}\`
- Judge: \`${r.judge}\`
- Started: ${r.startedAt}

| Context docs | Cases | Missed facts | Unsupported claims | Cases with any error |
|---:|---:|---:|---:|---:|
${rows}

## Failures

${failures || "None."}
`;
}

/** Self-contained HTML report with an inline SVG line chart of the three rates against context size. */
export function toHtml(r: SweepResult): string {
  const W = 560, H = 260, P = 40;
  const xs = r.summaries.map((s) => s.contextSize);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const x = (v: number) => P + ((v - minX) / Math.max(1, maxX - minX)) * (W - 2 * P);
  const y = (v: number) => H - P - v * (H - 2 * P);
  const series: [keyof (typeof r.summaries)[number], string, string][] = [
    ["missedFactRate", "Missed facts", "#2563eb"],
    ["unsupportedClaimRate", "Unsupported claims", "#dc2626"],
    ["errorRate", "Cases with any error", "#6b7280"],
  ];
  const lines = series
    .map(([key, , color]) => {
      const pts = r.summaries.map((s) => `${x(s.contextSize)},${y(s[key] as number)}`).join(" ");
      return `<polyline fill="none" stroke="${color}" stroke-width="2" points="${pts}"/>`;
    })
    .join("");
  const legend = series
    .map(([, label, color], i) => `<text x="${P + i * 170}" y="18" fill="${color}" font-size="12">● ${label}</text>`)
    .join("");
  const ticks = xs.map((v) => `<text x="${x(v)}" y="${H - P + 16}" font-size="11" text-anchor="middle">${v}</text>`).join("");
  const yTicks = [0, 0.25, 0.5, 0.75, 1]
    .map((v) => `<text x="${P - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end">${v * 100}%</text><line x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e7eb"/>`)
    .join("");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

  return `<!doctype html><meta charset="utf-8"><title>Eval report: ${esc(r.dataset)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#111}table{border-collapse:collapse}td,th{border-bottom:1px solid #e5e7eb;padding:4px 10px;text-align:right}</style>
<h1>Eval report: ${esc(r.dataset)}</h1>
<p>Answerer <code>${esc(r.answerer)}</code> · Judge <code>${esc(r.judge)}</code> · ${esc(r.startedAt)}</p>
<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Error rates by context size">${yTicks}${lines}${legend}${ticks}
<text x="${W / 2}" y="${H - 4}" font-size="11" text-anchor="middle">documents in context</text></svg>
<table><tr><th>Context docs</th><th>Cases</th><th>Missed facts</th><th>Unsupported claims</th><th>Any error</th></tr>
${r.summaries.map((s) => `<tr><td>${s.contextSize}</td><td>${s.cases}</td><td>${pct(s.missedFactRate)}</td><td>${pct(s.unsupportedClaimRate)}</td><td>${pct(s.errorRate)}</td></tr>`).join("")}
</table>`;
}
