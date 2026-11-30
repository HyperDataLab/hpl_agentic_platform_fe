"use client";

import { useRef } from "react";

import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";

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
import type { CreateWritingRequest, WritingDetail } from "@/lib/api/services/writer-types";
import { ApiError } from "@/types/api";

import { type ApiQueryOptions, showApiError, useApiMutation, useApiQuery } from "./use-api";

const LIST_LIMIT = 50;
const POLL_FIRST_MS = 3000;
const POLL_MAX_MS = 10_000;

/**
 * How long until a running writing is read again, or false to stop.
 * It stops once the writing is no longer running or the Worker answered with a client error (4xx: the writing is
 * gone or not ours, asking again won't help). A transient error (network, 5xx) keeps polling, backing off from
 * 3 s to 10 s over consecutive failures.
 */
export function writingPollDelay(
  writing: Pick<WritingDetail, "status"> | undefined,
  error: Error | null,
  failures: number,
): number | false {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  if (writing && writing.status !== "running") return false;
  if (!writing && !error) return false;
  if (failures <= 0) return POLL_FIRST_MS;
  return Math.min(POLL_MAX_MS, POLL_FIRST_MS * 2 ** Math.min(failures - 1, 3));
}

/** True when the polled writing moved to another stage or status, so what was fetched for the old one is stale. */
export function writingMoved(previous: Pick<WritingDetail, "stage" | "status"> | undefined, next: WritingDetail) {
  return Boolean(previous) && (previous?.stage !== next.stage || previous?.status !== next.status);
}

function invalidateMoved(client: QueryClient, projectId: string, writingId: string) {
  return Promise.all(
    [
      writingKeys.issues(projectId, writingId),
      writingKeys.quality(projectId, writingId),
      writingKeys.draft(projectId, writingId),
      writingKeys.lists(projectId),
    ].map((queryKey) => client.invalidateQueries({ queryKey })),
  );
}

/** The project's writings, newest first; with `runId`, only those of that run (the Worker filters). */
export function useWritings(
  projectId: string,
  runId?: string,
  options?: ApiQueryOptions<Awaited<ReturnType<typeof listWritings>>>,
) {
  return useApiQuery(
    writingKeys.list(projectId, runId),
    (signal) => listWritings(projectId, LIST_LIMIT, signal, runId),
    { ...options, enabled: Boolean(projectId) && (options?.enabled ?? true) },
  );
}

/**
 * One writing; polls every 3 seconds while it runs (see writingPollDelay). When the stage or status changes, what
 * was cached for its issues, quality, draft and the lists is stale and is refetched.
 */
export function useWriting(
  projectId: string,
  writingId: string,
  options?: ApiQueryOptions<Awaited<ReturnType<typeof getWriting>>>,
) {
  const client = useQueryClient();
  const failures = useRef(0);
  const key = writingKeys.detail(projectId, writingId);
  return useApiQuery(
    key,
    async (signal) => {
      try {
        const next = await getWriting(projectId, writingId, signal);
        failures.current = 0;
        if (writingMoved(client.getQueryData<WritingDetail>(key), next))
          void invalidateMoved(client, projectId, writingId);
        return next;
      } catch (error) {
        if (!signal.aborted) failures.current += 1;
        throw error;
      }
    },
    {
      refetchInterval: (query) => writingPollDelay(query.state.data, query.state.error, failures.current),
      ...options,
      enabled: Boolean(projectId && writingId) && (options?.enabled ?? true),
    },
  );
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

/** The mutation functions read the key from the settings when they run, so it is never a variable or cached. */
export const createWritingFn = (projectId: string) => (body: Omit<CreateWritingRequest, "llm">) =>
  createWriting(projectId, { ...body, llm: writerLlm() });
export const resumeWritingFn = (projectId: string, writingId: string) => () =>
  resumeWriting(projectId, writingId, writerLlm());

/** Lists are refreshed when the call settles: a request that failed in transit may still have created the writing. */
export function useCreateWriting(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: createWritingFn(projectId),
    retry: false,
    onError: showApiError,
    onSettled: () => client.invalidateQueries({ queryKey: writingKeys.lists(projectId) }),
  });
}

export function useResumeWriting(projectId: string, writingId: string) {
  return useApiMutation(resumeWritingFn(projectId, writingId), [
    writingKeys.detail(projectId, writingId),
    writingKeys.lists(projectId),
  ]);
}

export function useCancelWriting(projectId: string, writingId: string) {
  return useApiMutation(
    () => cancelWriting(projectId, writingId),
    [writingKeys.detail(projectId, writingId), writingKeys.lists(projectId)],
  );
}
