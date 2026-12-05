import { type LlmPayload, toLlmPayload, withoutPersonalKey } from "@/lib/llm/settings";
import type { Verdict, VerdictLabel } from "@/lib/run-stream/contract";
import { isVerdictLabel, type VerdictDisplay, verdictDisplay } from "@/lib/run-stream/verdict-label";
import { ApiError } from "@/types/api";

import apiService from "../core";
import { runPath } from "../request";
import { type RunItem, toRunItem } from "./fetch-runs";
import { type RunKind, workerRuns } from "./worker-store";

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

/** The verdict of uploaded results measured on real or public data: they can support a hypothesis. */
export type ExternalVerdict = "supported" | "not_supported" | "inconclusive";

const EXTERNAL_VERDICTS: readonly string[] = ["supported", "not_supported", "inconclusive"] satisfies ExternalVerdict[];

/**
 * What an experiment or external run recorded in `stage-12/result.json`: the numbers come from code, never from the
 * model. An experiment run, and an upload of synthetic data, has a simulation's label; an upload of real or public
 * data has a plain verdict.
 */
export interface ExperimentResult {
  hypothesis_id: string;
  verdict: VerdictLabel | ExternalVerdict;
  estimate: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n_seeds: number;
  data_origin?: string;
  claim_scope?: string;
  /** External runs: `computed` from the uploaded values, or `author_reported`. */
  source?: string;
}

/** Whether a result rests on real or public data rather than a simulation. */
export const onExternalData = (result: Pick<ExperimentResult, "data_origin" | "claim_scope">) =>
  result.claim_scope === "external_data" || result.data_origin === "real" || result.data_origin === "public_dataset";

/**
 * How a result's verdict shows: a simulation's honest label, or for real or public data the plain verdict, so the bare
 * word "Supported" never stands for a simulation.
 */
export function resultVerdict(result: Pick<ExperimentResult, "verdict" | "data_origin" | "claim_scope">): {
  verdict?: Verdict;
  label?: VerdictLabel;
  scope?: "simulation";
} {
  if (onExternalData(result) && (result.verdict === "supported" || result.verdict === "not_supported"))
    return { verdict: result.verdict };
  if (isVerdictLabel(result.verdict))
    return { label: result.verdict, scope: onExternalData(result) ? undefined : "simulation" };
  return { label: "inconclusive" };
}

/** The words of a result's verdict, such as "Supported" or "Consistent in simulation". */
export const resultVerdictText = (result: Pick<ExperimentResult, "verdict" | "data_origin" | "claim_scope">) => {
  const shown = resultVerdict(result);
  return (verdictDisplay(shown.verdict, shown.label, shown.scope) as VerdictDisplay).text;
};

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

/**
 * Reads the result file; null when it holds no verdict this app knows. An experiment run's verdict is always a
 * simulation's label; an external run on real or public data may also say `supported` or `not_supported`.
 */
export function toExperimentResult(doc: unknown, kind: RunKind = "experiment"): ExperimentResult | null {
  const r = doc as Record<string, unknown> | null;
  if (!r) return null;
  const external =
    kind === "external" && onExternalData({ data_origin: text(r.data_origin), claim_scope: text(r.claim_scope) });
  const known = external ? EXTERNAL_VERDICTS.includes(text(r.verdict)) : isVerdictLabel(r.verdict);
  if (!known) return null;
  return {
    hypothesis_id: text(r.hypothesis_id),
    verdict: r.verdict as ExperimentResult["verdict"],
    estimate: finite(r.estimate),
    ci_low: finite(r.ci_low),
    ci_high: finite(r.ci_high),
    n_seeds: finite(r.n_seeds) ?? 0,
    data_origin: text(r.data_origin) || undefined,
    claim_scope: text(r.claim_scope) || undefined,
    source: text(r.source) || undefined,
  };
}

/** A figure the researcher uploaded with external results, as `stage-12/evidence_pack.json` lists it. */
export interface UploadedFigure {
  id: string;
  /** The run folder path, such as `stage-12/figures/U1.png`. */
  file: string;
  caption: string;
}

/** Reads the uploaded figures of an evidence pack; anything without a file under `stage-12/figures/` is left out. */
export function toUploadedFigures(doc: unknown): UploadedFigure[] {
  const list = (doc as { uploaded_figures?: unknown } | null)?.uploaded_figures;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const f = item as Record<string, unknown> | null;
    const file = text(f?.file);
    if (!file.startsWith("stage-12/figures/") || file.includes("..")) return [];
    return [{ id: text(f?.id) || file.slice("stage-12/figures/".length), file, caption: text(f?.caption) }];
  });
}

/** An older worker refuses `kind=external` with a 400: it has no uploaded results, so there are none to list. */
const noneOnOlderWorker = (error: unknown): RunItem[] => {
  if (error instanceof ApiError && error.status === 400) return [];
  throw error;
};

/** Newest first, by when the run was created. */
const newestFirst = (a: RunItem, b: RunItem) => b.created_at.localeCompare(a.created_at);

const artifact = async (projectId: string, runId: string, path: string, signal?: AbortSignal) =>
  (await apiService.get<unknown>(`${runPath(projectId, runId)}/artifacts/${path}`, undefined, { signal })).data;

/** Stage 2: experiment runs, each testing one hypothesis of a completed research run in a simulation. */
export const fetchExperiments = {
  /** The project's experiment runs, newest first; only those of one research run when `parent` is given. */
  list: async (projectId: string, parent?: string, signal?: AbortSignal): Promise<RunItem[]> =>
    (await workerRuns.list(projectId, undefined, signal, { kind: "experiment", parent })).map((run) =>
      toRunItem(projectId, run),
    ),
  /** The project's external runs (results uploaded from outside the platform), newest first. */
  listExternal: async (projectId: string, parent?: string, signal?: AbortSignal): Promise<RunItem[]> =>
    (await workerRuns.list(projectId, undefined, signal, { kind: "external", parent })).map((run) =>
      toRunItem(projectId, run),
    ),
  /** Experiment and external runs together, newest first: every stage-2 result of the project. */
  listStageTwo: async (projectId: string, parent?: string, signal?: AbortSignal): Promise<RunItem[]> => {
    const [experiments, external] = await Promise.all([
      fetchExperiments.list(projectId, parent, signal),
      fetchExperiments.listExternal(projectId, parent, signal).catch(noneOnOlderWorker),
    ]);
    return [...experiments, ...external].sort(newestFirst);
  },
  /** The hypotheses a research run wrote. */
  hypotheses: async (projectId: string, runId: string, signal?: AbortSignal) =>
    toStageHypotheses(await artifact(projectId, runId, "stage-08/hypotheses.json", signal)),
  /** What a completed experiment or external run recorded. */
  result: async (projectId: string, runId: string, signal?: AbortSignal, kind: RunKind = "experiment") =>
    toExperimentResult(await artifact(projectId, runId, "stage-12/result.json", signal), kind),
  /** The figures uploaded with an external run's results. */
  uploadedFigures: async (projectId: string, runId: string, signal?: AbortSignal) =>
    toUploadedFigures(await artifact(projectId, runId, "stage-12/evidence_pack.json", signal)),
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
