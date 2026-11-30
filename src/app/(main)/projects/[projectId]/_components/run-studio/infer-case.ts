import type { IntentKind } from "@/lib/run-stream/contract";

export type RunKind = Exclude<IntentKind, "explore_dataset">;

/** The Writing Bank's research-question framing types (`fr.question-*`), each tied to the kind of run it calls for. */
export type QuestionFraming = "causal" | "relational" | "comparative" | "design" | "exploratory" | "descriptive";

export const FRAMING_KIND: Record<QuestionFraming, RunKind> = {
  causal: "test",
  relational: "test",
  comparative: "compare",
  design: "explain",
  exploratory: "explain",
  descriptive: "explain",
};

export const FRAMING_LABEL: Record<QuestionFraming, string> = {
  causal: "Causal question",
  relational: "Relational question",
  comparative: "Comparative question",
  design: "Design question",
  exploratory: "Exploratory question",
  descriptive: "Descriptive question",
};

/** The bank id of a framing, as the Writing Bank names it. */
export const framingId = (framing: QuestionFraming) => `fr.question-${framing}`;

/**
 * Wording that marks each framing, following the definitions and examples in the Writing Bank, in English and
 * Vietnamese. Checked in order: an effect question stays causal even when it names alternatives ("the effect of A
 * versus B on …"), as in the bank's own causal example.
 */
const CUES: [QuestionFraming, RegExp][] = [
  ["causal", /\b(effects?|impacts?|influences?) of\b|what would happen|tác động của|ảnh hưởng của/i],
  [
    "comparative",
    /\b(vs\.?|versus|compar\w*|better than|worse than|outperform\w*|differ\w* (?:between|from)|which (?:is|works|performs) better)\b|so sánh|tốt hơn|khác (?:nhau|biệt)|hơn hay/i,
  ],
  [
    "relational",
    /\b(associat\w*|correlat\w*|relationship between|related to|predict\w*|linked to)\b|liên quan|tương quan|mối quan hệ/i,
  ],
  ["design", /^\s*how (?:can|could|should) (?:we |one )?(?:design|build|construct|develop)\b|thiết kế|xây dựng/i],
  [
    "descriptive",
    /^\s*(how (?:often|frequently|many|much)|what (?:is|are) the (?:prevalence|distribution|frequency|rate))\b|bao nhiêu|mức độ phổ biến|tỷ lệ/i,
  ],
  [
    "exploratory",
    /^\s*(why|how)\b|\b(mechanisms?|explain\w*|drivers? of|factors?)\b|tại sao|vì sao|cơ chế|yếu tố|giải thích|như thế nào|làm sao/i,
  ],
  // A yes/no question about an outcome asks for an effect.
  [
    "causal",
    /^\s*(does|do|is|are|can|will|did)\b|\b(whether|improv\w*|reduc\w*|increas\w*|caus\w*)\b|có\s.+\skhông|cải thiện|làm giảm|làm tăng/i,
  ],
];

/** The Writing Bank framing a question reads as. A question with no clear cue is treated as exploratory. */
export function inferFraming(question: string): QuestionFraming {
  const text = question.trim();
  return CUES.find(([, re]) => re.test(text))?.[0] ?? "exploratory";
}

/** The kind of run a question reads as, through its framing. */
export function inferKind(question: string): RunKind {
  return FRAMING_KIND[inferFraming(question)];
}

/** Example questions that start a run in one click, one per kind, written the way the Writing Bank frames them. */
export const EXAMPLE_QUESTIONS: { framing: QuestionFraming; text: string }[] = [
  {
    framing: "causal",
    text: "What is the effect of staleness-aware aggregation on convergence time in asynchronous federated learning with heterogeneous clients?",
  },
  {
    framing: "comparative",
    text: "How does spaced repetition compare with massed practice in long-term retention among undergraduate STEM students?",
  },
  {
    framing: "exploratory",
    text: "Why does sleep deprivation reduce working memory performance in young adults, and through which mechanisms?",
  },
];
