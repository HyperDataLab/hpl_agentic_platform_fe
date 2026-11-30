import type { IntentKind } from "@/lib/run-stream/contract";

export type RunKind = Exclude<IntentKind, "explore_dataset">;

/** Cues for each kind of run, in English and Vietnamese. Checked in order: compare, then explain, then test. */
const CUES: [RunKind, RegExp][] = [
  [
    "compare",
    /\b(vs\.?|versus|compar\w*|better than|worse than|outperform\w*|differ\w*|which (?:is|works) better)\b|so sánh|tốt hơn|khác (?:nhau|biệt)|hơn hay/i,
  ],
  [
    "explain",
    /^\s*(why|how|what (?:explains|drives|causes|factors|determines|mechanism))\b|\b(mechanism|explain\w*|drivers? of|factors?)\b|tại sao|vì sao|cơ chế|yếu tố nào|giải thích|như thế nào|làm sao/i,
  ],
  [
    "test",
    /^\s*(does|do|is|are|can|will|did)\b|\b(whether|effect of|impact of|improv\w*|reduc\w*|increas\w*|caus\w*|predict\w*|associated)\b|có\s.+\skhông|ảnh hưởng|tác động|cải thiện|làm giảm|làm tăng|liên quan/i,
  ],
];

/** The kind of run a question reads as. A question with no clear cue is treated as one to explain. */
export function inferKind(question: string): RunKind {
  const text = question.trim();
  return CUES.find(([, re]) => re.test(text))?.[0] ?? "explain";
}

/** Example questions that start a run in one click, one per kind. */
export const EXAMPLE_QUESTIONS: { kind: RunKind; text: string }[] = [
  {
    kind: "test",
    text: "Does staleness-aware aggregation speed up convergence in asynchronous federated learning?",
  },
  {
    kind: "compare",
    text: "Spaced repetition vs. massed practice: which improves long-term retention in undergraduate STEM courses?",
  },
  {
    kind: "explain",
    text: "Why does sleep deprivation reduce working memory performance in young adults?",
  },
];
