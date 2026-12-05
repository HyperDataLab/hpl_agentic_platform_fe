import { type LlmPayload, toLlmPayload, withoutPersonalKey } from "@/lib/llm/settings";
import type { VerdictLabel } from "@/lib/run-stream/contract";
import { isVerdictLabel } from "@/lib/run-stream/verdict-label";

import apiService from "../core";
import { runPath } from "../request";
import { type RunItem, toRunItem } from "./fetch-runs";
import { workerRuns } from "./worker-store";

/** A hypothesis as a research run writes it to `stage-08/hypotheses.json`. */
export interface StageHypothesis {
  id: string;
  statement: string;
  /** `> 0`, `< 0` or `≠ 0`. */
  prediction: string;
  outcome: string;
  falsification_criteria: string;
  exposure?: string | null;
  method?: string | null;
}

/** What an experiment run recorded in `stage-12/result.json`: the numbers come from code, never from the model. */
export interface ExperimentResult {
  hypothesis_id: string;
  verdict: VerdictLabel;
  estimate: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n_seeds: number;
  data_origin?: string;
  claim_scope?: string;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Reads the hypotheses file; anything without an id and a statement is left out. */
export function toStageHypotheses(doc: unknown): StageHypothesis[] {
  const list = (doc as { hypotheses?: unknown } | null)?.hypotheses;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const h = item as Record<string, unknown>;
    const id = text(h?.id);
    const statement = text(h?.statement);
    if (!id || !statement) return [];
    return [
      {
        id,
        statement,
        prediction: text(h.prediction),
        outcome: text(h.outcome),
        falsification_criteria: text(h.falsification_criteria),
        exposure: text(h.exposure) || null,
        method: text(h.method) || null,
      },
    ];
  });
}

const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Reads the result file; null when it holds no verdict this app knows. */
export function toExperimentResult(doc: unknown): ExperimentResult | null {
  const r = doc as Record<string, unknown> | null;
  if (!r || !isVerdictLabel(r.verdict)) return null;
  return {
    hypothesis_id: text(r.hypothesis_id),
    verdict: r.verdict,
    estimate: finite(r.estimate),
    ci_low: finite(r.ci_low),
    ci_high: finite(r.ci_high),
    n_seeds: finite(r.n_seeds) ?? 0,
    data_origin: text(r.data_origin) || undefined,
    claim_scope: text(r.claim_scope) || undefined,
  };
}

const artifact = async (projectId: string, runId: string, path: string, signal?: AbortSignal) =>
  (await apiService.get<unknown>(`${runPath(projectId, runId)}/artifacts/${path}`, undefined, { signal })).data;

/** Stage 2: experiment runs, each testing one hypothesis of a completed research run in a simulation. */
export const fetchExperiments = {
  /** The project's experiment runs, newest first; only those of one research run when `parent` is given. */
  list: async (projectId: string, parent?: string, signal?: AbortSignal): Promise<RunItem[]> =>
    (await workerRuns.list(projectId, undefined, signal, { kind: "experiment", parent })).map((run) =>
      toRunItem(projectId, run),
    ),
  /** The hypotheses a research run wrote. */
  hypotheses: async (projectId: string, runId: string, signal?: AbortSignal) =>
    toStageHypotheses(await artifact(projectId, runId, "stage-08/hypotheses.json", signal)),
  /** What a completed experiment run recorded. */
  result: async (projectId: string, runId: string, signal?: AbortSignal) =>
    toExperimentResult(await artifact(projectId, runId, "stage-12/result.json", signal)),
  /**
   * Plans an experiment for one hypothesis of a completed research run. The person's own language model goes with it,
   * as with a run start, and is never stored by the worker; without one the worker uses the lab's shared 9router.
   */
  create: async (
    projectId: string,
    researchRunId: string,
    hypothesisId: string,
    llm: LlmPayload | undefined = toLlmPayload(),
  ) => {
    const sent = apiService.post<{ run_id: string; status: string }>(
      `${runPath(projectId, researchRunId)}/experiments`,
      {
        hypothesis_id: hypothesisId,
        ...(llm ? { llm } : {}),
      },
    );
    return (await (llm ? sent : withoutPersonalKey(sent))).data;
  },
};
