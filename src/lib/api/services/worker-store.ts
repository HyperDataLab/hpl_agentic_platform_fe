import type { ReviewMode } from "@/lib/run-stream/contract";

import apiService from "../core";
import { projectPath, runPath } from "../request";

/** A project as the i2h-worker keeps it in D1. Emails are lower case. */
export interface WorkerProject {
  id: string;
  name: string;
  description: string;
  owner_email: string;
  member_emails: string[];
  status: "researching" | "completed" | "archived";
  created_at: string;
  updated_at: string;
}

/** A run in the project's run list (D1), with the worker's live state when it was read through the run itself. */
export interface WorkerRun {
  run_id: string;
  project_id?: string;
  topic?: string;
  review_mode?: ReviewMode;
  domains?: string[];
  /** `starting`, `running`, `paused`, `awaiting_review`, `completed` or `failed`. */
  status: string;
  message?: string | null;
  last_seq: number;
  /** A number in the list, a decimal string from the engine's live state, or null. */
  cost_usd: number | string | null;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
  /** `research` (stage 1, from a topic to hypotheses), `experiment` (stage 2, one hypothesis tested in a simulation)
   * or `external` (stage 2, results of an experiment run outside the platform, uploaded). Missing on older rows, which
   * are research runs. */
  kind?: RunKind;
  /** An experiment or external run's research run, and the hypothesis it tests. */
  parent_run_id?: string | null;
  hypothesis_id?: string | null;
}

export type RunKind = "research" | "experiment" | "external";

/** A run row's kind: rows from before experiment runs have none and are research runs. */
export const runKind = (run: { kind?: string | null }): RunKind =>
  run.kind === "experiment" || run.kind === "external" ? run.kind : "research";

export interface ProjectFields {
  name?: string;
  description?: string;
  status?: WorkerProject["status"];
  owner_email?: string;
}

/** Projects, members and run lists, all kept by the i2h-worker in Cloudflare D1. */
export const workerProjects = {
  list: async (signal?: AbortSignal) =>
    (await apiService.get<{ projects: WorkerProject[] }>("/projects", undefined, { signal })).data.projects,
  get: async (id: string, signal?: AbortSignal) =>
    (await apiService.get<WorkerProject>(projectPath(id), undefined, { signal })).data,
  create: async (input: { name: string; description: string }) =>
    (await apiService.post<WorkerProject>("/projects", input)).data,
  update: async (id: string, fields: ProjectFields) =>
    (await apiService.patch<WorkerProject>(projectPath(id), fields)).data,
  remove: async (id: string) => {
    await apiService.delete(projectPath(id));
  },
  addMember: async (id: string, email: string) =>
    (await apiService.post<WorkerProject>(`${projectPath(id)}/members`, { email })).data,
  removeMember: async (id: string, email: string) =>
    (await apiService.delete<WorkerProject>(`${projectPath(id)}/members/${encodeURIComponent(email)}`)).data,
};

export const workerRuns = {
  /**
   * The project's runs of one kind, newest first. The kind is asked for and checked again here, since a worker from
   * before experiment runs ignores the filter.
   */
  list: async (
    projectId: string,
    limit?: number,
    signal?: AbortSignal,
    filter: { kind: RunKind; parent?: string } = { kind: "research" },
  ) => {
    const params = {
      ...(limit ? { limit } : {}),
      kind: filter.kind,
      ...(filter.parent ? { parent: filter.parent } : {}),
    };
    const { runs } = (await apiService.get<{ runs: WorkerRun[] }>(`${projectPath(projectId)}/runs`, params, { signal }))
      .data;
    return runs.filter(
      (run) => runKind(run) === filter.kind && (!filter.parent || run.parent_run_id === filter.parent),
    );
  },
  /** The run's live state and its record. */
  get: async (projectId: string, runId: string, signal?: AbortSignal) =>
    (await apiService.get<WorkerRun>(runPath(projectId, runId), undefined, { signal })).data,
};
