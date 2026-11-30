"use client";

import { writingKeys } from "@/lib/api/query-keys";
import {
  cancelWriting,
  createWriting,
  getWriting,
  listWritings,
  resumeWriting,
  writerLlm,
  writingIssues,
  writingQuality,
} from "@/lib/api/services/fetch-writings";
import type { CreateWritingRequest } from "@/lib/api/services/writer-types";

import { type ApiQueryOptions, useApiMutation, useApiQuery } from "./use-api";

const LIST_LIMIT = 50;

/** The project's writings, newest first; with `runId`, only those of that run. */
export function useWritings(
  projectId: string,
  runId?: string,
  options?: ApiQueryOptions<Awaited<ReturnType<typeof listWritings>>>,
) {
  return useApiQuery(
    writingKeys.list(projectId, runId),
    async (signal) => {
      const writings = await listWritings(projectId, LIST_LIMIT, signal);
      return runId ? writings.filter((writing) => writing.run_id === runId) : writings;
    },
    { ...options, enabled: Boolean(projectId) && (options?.enabled ?? true) },
  );
}

/** One writing; polls every 3 seconds while it runs. */
export function useWriting(
  projectId: string,
  writingId: string,
  options?: ApiQueryOptions<Awaited<ReturnType<typeof getWriting>>>,
) {
  return useApiQuery(writingKeys.detail(projectId, writingId), (signal) => getWriting(projectId, writingId, signal), {
    refetchInterval: (query) => (!query.state.error && query.state.data?.status === "running" ? 3000 : false),
    ...options,
    enabled: Boolean(projectId && writingId) && (options?.enabled ?? true),
  });
}

export function useWritingIssues(
  projectId: string,
  writingId: string,
  options?: ApiQueryOptions<Awaited<ReturnType<typeof writingIssues>>>,
) {
  return useApiQuery(
    writingKeys.issues(projectId, writingId),
    (signal) => writingIssues(projectId, writingId, signal),
    {
      ...options,
      enabled: Boolean(projectId && writingId) && (options?.enabled ?? true),
    },
  );
}

/** quality.json, read once the writing has completed (`enabled`). */
export function useWritingQuality(
  projectId: string,
  writingId: string,
  enabled: boolean,
  options?: ApiQueryOptions<Awaited<ReturnType<typeof writingQuality>>>,
) {
  return useApiQuery(
    writingKeys.quality(projectId, writingId),
    (signal) => writingQuality(projectId, writingId, signal),
    {
      ...options,
      enabled: Boolean(projectId && writingId) && enabled && (options?.enabled ?? true),
    },
  );
}

export function useCreateWriting(projectId: string) {
  return useApiMutation(
    (body: Omit<CreateWritingRequest, "llm">) => createWriting(projectId, { ...body, llm: writerLlm() }),
    [writingKeys.lists(projectId)],
  );
}

export function useResumeWriting(projectId: string, writingId: string) {
  return useApiMutation(
    () => resumeWriting(projectId, writingId, writerLlm()),
    [writingKeys.detail(projectId, writingId), writingKeys.lists(projectId)],
  );
}

export function useCancelWriting(projectId: string, writingId: string) {
  return useApiMutation(
    () => cancelWriting(projectId, writingId),
    [writingKeys.detail(projectId, writingId), writingKeys.lists(projectId)],
  );
}
