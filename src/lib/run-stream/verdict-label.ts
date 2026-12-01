import type { Verdict, VerdictLabel, VerdictScope } from "./contract";

/** How a verdict looks: its words and its colour. */
export type VerdictTone = "positive" | "negative" | "neutral" | "failed";

export interface VerdictDisplay {
  text: string;
  tone: VerdictTone;
  /** The honest label of a simulation, when the verdict has one. */
  label?: VerdictLabel;
}

export const VERDICT_LABEL_TEXT: Record<VerdictLabel, string> = {
  consistent_in_simulation: "Consistent in simulation",
  contradicted_in_simulation: "Contradicted in simulation",
  inconclusive: "Inconclusive",
  failed: "Failed",
};

const LABEL_TONE: Record<VerdictLabel, VerdictTone> = {
  consistent_in_simulation: "positive",
  contradicted_in_simulation: "negative",
  inconclusive: "neutral",
  failed: "failed",
};

const PLAIN: Record<Verdict, VerdictDisplay> = {
  supported: { text: "Supported", tone: "positive" },
  not_supported: { text: "Not supported", tone: "negative" },
  insufficient: { text: "Not enough evidence", tone: "neutral" },
};

/** The label a simulation's verdict stands for when the engine sent none: `insufficient` reads as inconclusive. */
const FROM_VERDICT: Record<Verdict, VerdictLabel> = {
  supported: "consistent_in_simulation",
  not_supported: "contradicted_in_simulation",
  insufficient: "inconclusive",
};

export const isVerdictLabel = (value: unknown): value is VerdictLabel =>
  typeof value === "string" && Object.hasOwn(VERDICT_LABEL_TEXT, value);

/**
 * What a verdict says on screen. A verdict that rests on a simulation (`scope` set, or a label sent) always shows its
 * honest label, derived from the verdict when the label is missing or unknown: never the bare word "Supported".
 */
export function verdictDisplay(
  verdict: Verdict | undefined,
  label?: string | null,
  scope?: VerdictScope | string | null,
) {
  const known = isVerdictLabel(label) ? label : undefined;
  const simulated = Boolean(scope) || Boolean(label);
  if (!simulated) return verdict ? PLAIN[verdict] : undefined;
  const shown = known ?? (verdict ? FROM_VERDICT[verdict] : "inconclusive");
  return { text: VERDICT_LABEL_TEXT[shown], tone: LABEL_TONE[shown], label: shown } satisfies VerdictDisplay;
}
