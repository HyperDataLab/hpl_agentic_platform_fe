import type { LlmRole } from "@/lib/llm/settings";

/** The agents of the hypothesis stage that can each have their own model, as the settings forms name them. */
export const ROLE_LABELS: Record<LlmRole, { label: string; line: string }> = {
  theorist: { label: "Theorist", line: "Drafts the hypotheses." },
  methodologist: { label: "Methodologist", line: "Says how each one could be tested." },
  skeptic: { label: "Skeptic", line: "Argues against them in the debate." },
  judge: { label: "Judge", line: "Scores the debate, picks the survivors and reviews the final set." },
};
