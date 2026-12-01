import type { ExperimentPlan } from "./contract";

/**
 * A signed value with three significant figures, for results in whatever unit a plan measures: 0.034 reads +0.0340,
 * −10.7 reads −10.7. `signed` rounds to one decimal, which suits scores but hides small effects.
 */
export function signedValue(v: number): string {
  if (v === 0) return "0";
  const abs = Math.abs(v);
  const text = abs >= 1000 ? Math.round(abs).toLocaleString("en-US") : abs.toPrecision(3);
  return `${v > 0 ? "+" : "−"}${text}`;
}

const num = (v: number, unit?: string) => `${Number(v.toPrecision(4))}${unit ? ` ${unit}` : ""}`;

/** What the plan predicts, in words: the sign of treatment − baseline. */
export function predictionInWords(prediction: string): string {
  const p = prediction.replace(/\s+/g, "");
  if (p === ">0") return "Treatment above baseline (difference > 0)";
  if (p === "<0") return "Treatment below baseline (difference < 0)";
  if (p === "≠0" || p === "!=0") return "Treatment differs from baseline (difference ≠ 0)";
  return `Difference ${prediction}`;
}

/**
 * The falsification zone in words, matching the engine's verdict rule: the 95% interval wholly inside the zone
 * contradicts the hypothesis, wholly outside it is consistent with it, and an interval across its edge is inconclusive.
 */
export function zoneInWords(zone: ExperimentPlan["zone"], unit?: string): string {
  const [lo, hi] = zone;
  if (lo !== null && hi !== null && lo === hi)
    return `The zone is the single value ${num(lo, unit)}. An interval can never lie wholly on it, so this test cannot contradict the hypothesis: it is consistent if the interval leaves out ${num(lo, unit)}, inconclusive otherwise.`;
  let where: string;
  if (lo === null && hi === null) where = "anywhere";
  else if (lo === null && hi !== null) where = `at or below ${num(hi, unit)}`;
  else if (hi === null && lo !== null) where = `at or above ${num(lo, unit)}`;
  else where = `between ${num(lo as number, unit)} and ${num(hi as number, unit)}`;
  return `Wrong if the whole 95% interval of the difference lies ${where}. Wholly outside that zone it is consistent in simulation; across its edge it is inconclusive.`;
}
