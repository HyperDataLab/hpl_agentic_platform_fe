import { toLlmPayload, withoutPersonalKey } from "@/lib/llm/settings";
import type { Charter, GateAnswer, IntentKind, ReviewMode, RunInput } from "@/lib/run-stream/contract";
import { ApiError, type ApiResult } from "@/types/api";
import { RunStatus } from "@/types/enums";

import apiService from "../core";
import { projectPath, runPath } from "../request";
import type { ListParams } from "../types";
import { type RunKind, runKind, type WorkerRun, workerRuns } from "./worker-store";

export { RunStatus } from "@/types/enums";

/** Where a run reads papers from, besides the open literature search. */
export interface RunSources {
  /** A PaperLab corpus, used as seed papers. Engines that read `corpus_ids` take it as the first of them. */
  corpus_id?: string;
  /** Every PaperLab corpus picked, `corpus_id` included; older engines ignore it and read `corpus_id` only. */
  corpus_ids?: string[];
  /** The lab's knowledge graph of papers. */
  lab_kg?: boolean;
  sciatlas?: boolean;
  /** Read full texts (PaperFetchHub + GROBID) where a PDF is stored, instead of abstracts only. */
  fulltext?: boolean;
}

/** What the researcher said beyond the topic. Optional: old clients and old runs have none. */
export interface RunCase {
  intent: { kind: IntentKind; text: string };
  context?: string;
  constraints?: string[];
  references?: { citation: string }[];
}

/** The body of the worker's `POST /v1/projects/:p/runs`. */
export interface CreateRunRequest {
  topic: string;
  domains?: string[];
  case?: RunCase;
  review_mode: ReviewMode;
  budget_usd?: number;
  /** Left out when the person has no key of their own: the worker then uses the lab's shared 9router. */
  llm?: {
    base_url: string;
    api_key: string;
    model: string;
    role_models?: Partial<Record<"theorist" | "methodologist" | "skeptic" | "judge", string>>;
  };
  sources?: RunSources;
}

/** What `GET /v1/projects/:p/runs/:r` says about a run. */
export interface RunState {
  run_id: string;
  /** `starting` while the engine container comes up; the app shows it as queued. */
  status: "starting" | "running" | "paused" | "awaiting_review" | "completed" | "failed";
  last_seq: number;
  cost_usd: number | null;
  message?: string;
}

/** The one source of a run's aim, scope and limits. It is a draft until the PI's charter settles it. */
export interface ResearchCase {
  version: number;
  status: "draft" | "settled";
  intent: { kind: IntentKind; text: string };
  /** Null only while an explore_dataset run waits for the dataset stage to propose one. */
  problem: { text: string; source: "researcher" | "dataset_proposed" } | null;
  context: string;
  constraints: string[];
  references: { citation: string; note: string }[];
  domains: string[];
  dataset_version_id: string | null;
  clarifications?: { question: string; answer: string }[];
  amendments?: { version: number; fields: string[]; reason: string; at: string }[];
}

export interface RunItem {
  id: string;
  project_id: string;
  dataset_id: string | null;
  dataset_version_id: string | null;
  dataset_version_number: number | null;
  created_by_user_id: string;
  status: RunStatus;
  auto_review: boolean;
  budget_usd: string;
  cost_usd: string;
  failure_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
  label?: string;
  /** The research problem, or "Explore dataset <name>". */
  title?: string;
  case?: ResearchCase;
  /** Optional parts of the case left empty: a hint, never a block. */
  case_gaps?: string[];
  domains?: string[];
  review_mode?: ReviewMode | null;
  /** Highest event `seq` stored for the run. */
  last_seq?: number;
  /** Set when the run is a pipeline of stages on engines; null for a Popper run. */
  pipeline_key?: string | null;
  interaction_mode?: string | null;
  /** Pipeline runs count tokens rather than dollars. */
  tokens_used?: number;
  token_budget?: number;
  /** A pipeline run's open stage. */
  current_stage?: { stage_run_id: string; stage_key: string; status: string; phase?: string | null } | null;
  /** Whether the Platform repairs the run by itself, or needs someone to act. */
  recovery?: RunRecovery | null;
  /**
   * `research` (stage 1), `experiment` (stage 2: one hypothesis of a research run, tested in a simulation) or
   * `external` (stage 2: results of an experiment run outside the platform, uploaded for one hypothesis).
   */
  kind?: RunKind;
  parent_run_id?: string | null;
  hypothesis_id?: string | null;
}

/** The question a run answers, as the researcher wrote it; null for a run that explores a dataset. */
export const runProblem = (run: RunItem) => run.case?.problem?.text ?? null;
/** What a run is called: its problem, or the title the server gives a run without one. */
export const runTitle = (run: RunItem) => runProblem(run) ?? run.title ?? null;

export interface RunRecovery {
  state: "healing" | "needs_you" | "none";
  reason: string;
  attempt?: number | null;
  max_attempts?: number | null;
  next_try_at?: string | null;
  action?:
    | "wait"
    | "rerun"
    | "raise_budget"
    | "accept"
    | "answer_gate"
    | "redo"
    | "endorse_charter"
    | "answer_pi"
    | null;
}

/** An answer to a gate a pipeline stage opened. */
export interface StageGateAnswer {
  action: "answer" | "approve" | "comment";
  option_id?: string;
  text?: string;
  params?: Record<string, unknown>;
  /** For `comment`: what the hypotheses must answer, each anchored to the set under review. */
  findings?: Record<string, unknown>[];
}

/** Accepts a finished pipeline stage with what goes forward. */
export interface AcceptStageRequest {
  selection: { hypothesis_ids: string[] };
  note?: string;
}

/** What the worker's gate endpoint takes. */
export interface WorkerGateAnswer {
  option_id: "approve" | "drop" | "reject";
  dropped?: string[];
  note?: string;
}

export type RunListResponse = ApiResult<RunItem[]>;
export type RunDetailResponse = ApiResult<RunItem>;
/** Stored run events in `seq` order. Each one is checked by the run event reader before use. */
export type RunEventsResponse = ApiResult<unknown[]>;
export type GateAnswerResponse = ApiResult<{ gate_id: string; resolved_seq: number }>;

/** One question the run put to the PI, with its answer once it has one. */
export interface PiConsultation {
  id: string;
  kind: "charter" | "stage_review" | "stage_outcome" | "failure" | "close";
  authority: "pi" | "researcher";
  status: string;
  result: { decision?: { charter?: Charter | null; note?: string | null } | null } | null;
  failure: { code?: string; message?: string } | null;
  created_at: string;
  decided_at: string | null;
}

/** The worker's answer when it no longer has the person's key (after an engine restart). */
export const LLM_KEY_REQUIRED = "LLM_KEY_REQUIRED";

/**
 * A run's short label: `RUN-6566` for `run-65660351-…`, `EXT-C7DE` for an uploaded `run-ext-c7de91…`. Results uploaded
 * without a package get a plain `run-…` id, so a caller that knows the run is external passes `external`.
 */
export const runLabel = (runId: string, external = false) => {
  const id = runId.replace(/^run-/, "");
  if (id.startsWith("ext-")) return `EXT-${id.slice(4, 8).toUpperCase()}`;
  return `${external ? "EXT" : "RUN"}-${id.slice(0, 4).toUpperCase()}`;
};

const ok = <T>(data: T, total?: number): ApiResult<T> => ({
  success: true,
  message: "OK",
  data,
  meta: {
    request_id: "",
    pagination: total === undefined ? null : { total, limit: total, offset: 0 },
  },
});

const notSupported = (what: string) =>
  new ApiError(501, "NOT_SUPPORTED", `${what} isn't available with the i2h engine yet.`);

const STATUSES = new Set<string>(Object.values(RunStatus));
export function toRunStatus(status: string | null | undefined, message?: string | null): RunStatus {
  // A run a person cancelled (such as a rejected test plan) ends as stopped, whatever the engine calls it.
  if (status === "cancelled" || (status === "failed" && /^cancel/i.test(message?.trim() ?? "")))
    return RunStatus.Stopped;
  return status && STATUSES.has(status) ? (status as RunStatus) : RunStatus.Queued;
}

/** A run as the app shows it, from the worker's run list (D1) or its live state. */
export function toRunItem(projectId: string, run: WorkerRun): RunItem {
  const status = toRunStatus(run.status, run.message);
  const finished = [RunStatus.Completed, RunStatus.Failed, RunStatus.Stopped].includes(status);
  const topic = run.topic ?? "";
  const domains = run.domains ?? [];
  const created = run.created_at ?? new Date().toISOString();
  const updated = run.updated_at ?? created;
  return {
    id: run.run_id,
    project_id: run.project_id ?? projectId,
    dataset_id: null,
    dataset_version_id: null,
    dataset_version_number: null,
    created_by_user_id: run.created_by ?? "",
    status,
    auto_review: run.review_mode === "auto",
    budget_usd: "0",
    cost_usd: String(run.cost_usd ?? 0),
    failure_message: status === RunStatus.Failed ? (run.message ?? null) : null,
    created_at: created,
    started_at: created,
    finished_at: finished ? updated : null,
    updated_at: updated,
    title: topic,
    case: {
      version: 1,
      status: "settled",
      intent: { kind: "explain", text: topic },
      problem: { text: topic, source: "researcher" },
      context: "",
      constraints: [],
      references: [],
      domains,
      dataset_version_id: null,
    },
    domains,
    review_mode: run.review_mode ?? null,
    last_seq: run.last_seq,
    label: runLabel(run.run_id, runKind(run) === "external"),
    // The i2h engine sends the run studio's own events (run.started, stage.started, scope.goal, …), not the old
    // Platform's pipeline envelopes, so its runs must not go through the pipeline adapter.
    pipeline_key: null,
    current_stage: null,
    recovery: null,
    kind: runKind(run),
    parent_run_id: run.parent_run_id ?? null,
    hypothesis_id: run.hypothesis_id ?? null,
  };
}

/** Maps the run studio's answer onto the worker's three options. */
export function toWorkerGateAnswer(answer: GateAnswer): WorkerGateAnswer {
  const rejected = ["reject", "stop", "abandon", "cancel"].includes(answer.option_id);
  const dropped = answer.dropped?.filter(Boolean) ?? [];
  const note = answer.note?.trim();
  let option: WorkerGateAnswer["option_id"] = dropped.length ? "drop" : "approve";
  if (rejected) option = "reject";
  return {
    option_id: option,
    ...(!rejected && dropped.length ? { dropped } : {}),
    ...(note ? { note } : {}),
  };
}

/**
 * The researcher's case from the run studio's input. Empty parts are left out; null when the intent text is shorter
 * than the 12 characters the worker accepts (the dialog does not let that through).
 */
export function toRunCase(input: RunInput): RunCase | null {
  const text = input.intent.text.trim();
  if (text.length < 12) return null;
  const context = input.context?.trim();
  const constraints = (input.constraints ?? []).map((line) => line.trim()).filter(Boolean);
  const references = (input.references ?? [])
    .map((ref) => ({ citation: ref.citation.trim() }))
    .filter((ref) => ref.citation);
  return {
    intent: { kind: input.intent.kind, text },
    ...(context ? { context } : {}),
    ...(constraints.length ? { constraints } : {}),
    ...(references.length ? { references } : {}),
  };
}

/** The body of a start: the run studio's input, the language model (if the person has their own) and the sources. */
export function toCreateRunRequest(
  input: RunInput,
  mode: ReviewMode,
  llm: CreateRunRequest["llm"],
  sources?: RunSources,
  budgetUsd?: number,
): CreateRunRequest {
  const chosen = Object.entries(sources ?? {}).filter(([, value]) => value !== undefined && value !== false);
  const runCase = toRunCase(input);
  return {
    topic: input.problem.trim(),
    ...(input.domains.length ? { domains: input.domains } : {}),
    ...(runCase ? { case: runCase } : {}),
    review_mode: mode,
    ...(budgetUsd ? { budget_usd: budgetUsd } : {}),
    ...(llm ? { llm } : {}),
    ...(chosen.length ? { sources: Object.fromEntries(chosen) as RunSources } : {}),
  };
}

async function getState(projectId: string, runId: string, signal?: AbortSignal): Promise<RunState> {
  const response = await apiService.get<RunState>(`${runPath(projectId, runId)}`, undefined, { signal });
  return response.data;
}

/** The run's live state with its record; reading it also brings the run list (D1) up to date. */
async function detail(projectId: string, runId: string, signal?: AbortSignal): Promise<RunDetailResponse> {
  return ok(toRunItem(projectId, await workerRuns.get(projectId, runId, signal)));
}

async function control(projectId: string, runId: string, action: "pause" | "cancel" | "resume", body?: unknown) {
  await apiService.post(`${runPath(projectId, runId)}/${action}`, body ?? {});
  return detail(projectId, runId);
}

export const fetchRuns = {
  /** The project's research runs, newest first, from the worker's run list. Experiment runs are listed apart. */
  getList: async (projectId: string, params?: ListParams, signal?: AbortSignal): Promise<RunListResponse> => {
    const runs = await workerRuns.list(projectId, params?.limit, signal);
    return ok(
      runs.map((run) => toRunItem(projectId, run)),
      runs.length,
    );
  },
  getById: detail,
  /** The worker's view of a run: status, last event and cost. */
  getState,
  /** Starts a run on the worker, which also adds it to the project's run list. */
  create: async (projectId: string, data: CreateRunRequest, createdBy: string): Promise<RunDetailResponse> => {
    const sent = apiService.post<{ run_id: string; status: string }>(`${projectPath(projectId)}/runs`, data);
    const response = await (data.llm ? sent : withoutPersonalKey(sent));
    const now = new Date().toISOString();
    return ok(
      toRunItem(projectId, {
        run_id: response.data.run_id,
        status: response.data.status,
        topic: data.topic,
        review_mode: data.review_mode,
        domains: data.domains ?? [],
        created_by: createdBy,
        created_at: now,
        updated_at: now,
        last_seq: 0,
        cost_usd: null,
      }),
    );
  },
  /** Asks the worker where the run is: for a run that looks stuck. */
  sync: (projectId: string, runId: string) => detail(projectId, runId),
  /** Cancels the run; it ends as stopped. */
  stop: (projectId: string, runId: string) => control(projectId, runId, "cancel"),
  abandon: (projectId: string, runId: string) => control(projectId, runId, "cancel"),
  pause: (projectId: string, runId: string) => control(projectId, runId, "pause"),
  /** The worker never stores a personal key, so resuming sends it again; without one the shared 9router is used. */
  resume: (projectId: string, runId: string, llm: CreateRunRequest["llm"]) =>
    llm ? control(projectId, runId, "resume", { llm }) : withoutPersonalKey(control(projectId, runId, "resume")),
  /** Picks a failed run up again from its last checkpoint. */
  rerunStage: (projectId: string, runId: string, _stageRunId: string, llm: CreateRunRequest["llm"]) =>
    llm ? control(projectId, runId, "resume", { llm }) : withoutPersonalKey(control(projectId, runId, "resume")),
  raiseBudget: async (_projectId: string, _runId: string, _tokenBudget: number): Promise<RunDetailResponse> => {
    throw notSupported("Raising a run's budget");
  },
  getEvents: async (
    projectId: string,
    runId: string,
    params: { after: number; limit: number },
    signal?: AbortSignal,
  ): Promise<RunEventsResponse> => {
    const response = await apiService.get<{ events: unknown[] }>(
      `${runPath(projectId, runId)}/events`,
      { ...params, format: "json" },
      { signal },
    );
    return ok(response.data.events ?? []);
  },
  /**
   * Answers a gate. A personal key goes with every answer: an answer without `llm` lets the worker fill in the lab's
   * shared 9router, which would move a run started on a personal key onto the lab key. Without a personal key the
   * answer goes alone, and a 503 `LLM_KEY_REQUIRED` (no shared 9router either) says where to set one up.
   */
  answerGate: async (projectId: string, runId: string, gateId: string, answer: GateAnswer) => {
    const path = `${runPath(projectId, runId)}/gates/${encodeURIComponent(gateId)}`;
    const llm = toLlmPayload();
    const body = { ...toWorkerGateAnswer(answer), ...(llm ? { llm } : {}) };
    const sent = apiService.post<{ gate_id?: string; resolved_seq?: number }>(path, body);
    const response = await (llm ? sent : withoutPersonalKey(sent));
    return ok({ gate_id: response.data?.gate_id ?? gateId, resolved_seq: response.data?.resolved_seq ?? 0 });
  },
  /** The engine has no PI consultations: a charter is settled by the scope gate. */
  getConsultations: async (
    _projectId: string,
    _runId: string,
    _signal?: AbortSignal,
  ): Promise<ApiResult<PiConsultation[]>> => ok([]),
};
