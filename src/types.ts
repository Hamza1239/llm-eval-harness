/** A source document the agent may read. `id` is the file name without extension. */
export interface Doc {
  id: string;
  title: string;
  text: string;
}

/** A fact the answer must contain. `keywords` drive the offline (lexical) judge. */
export interface ExpectedFact {
  id: string;
  text: string;
  keywords: string[];
}

/** One evaluation case: a question, the documents that answer it, and the facts a correct answer contains. */
export interface EvalCase {
  id: string;
  question: string;
  relevantDocs: string[];
  expectedFacts: ExpectedFact[];
}

export interface Dataset {
  name: string;
  docs: Doc[];
  cases: EvalCase[];
}

/** A single statement in the agent's answer, with the documents it cites as support. */
export interface Claim {
  text: string;
  cites: string[];
}

export interface Answer {
  claims: Claim[];
}

/** Produces an answer to a question from a set of context documents. */
export interface Answerer {
  readonly name: string;
  answer(question: string, context: Doc[]): Promise<Answer>;
}

export interface SupportVerdict {
  supported: boolean;
  reason: string;
}

/** Grades an answer: is each expected fact present, and is each claim backed by what it cites? */
export interface Judge {
  readonly name: string;
  factPresent(fact: ExpectedFact, answer: Answer): Promise<boolean>;
  claimSupported(claim: Claim, cited: Doc[]): Promise<SupportVerdict>;
}

export interface CaseResult {
  caseId: string;
  contextSize: number;
  contextDocs: string[];
  answer: Answer;
  missedFacts: string[];
  totalFacts: number;
  unsupportedClaims: { claim: Claim; reason: string }[];
  totalClaims: number;
}

export interface RunSummary {
  contextSize: number;
  cases: number;
  missedFactRate: number;
  unsupportedClaimRate: number;
  /** Share of cases with at least one missed fact or unsupported claim. */
  errorRate: number;
}

export interface SweepResult {
  dataset: string;
  answerer: string;
  judge: string;
  startedAt: string;
  summaries: RunSummary[];
  results: CaseResult[];
}
