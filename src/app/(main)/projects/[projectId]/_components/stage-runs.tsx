"use client";

import Link from "next/link";

import { Workflow } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useApiQuery } from "@/hooks/use-api";
import { useRunsQuery } from "@/hooks/use-runs-query";
import { projectKeys } from "@/lib/api/query-keys";
import { fetchExperiments, resultVerdict, resultVerdictText } from "@/lib/api/services/fetch-experiments";
import { type RunItem, RunStatus } from "@/lib/api/services/fetch-runs";

import { VerdictBadge } from "./run-studio/run-bits";

/** Files a run may not have written: their absence is not an error worth a toast. */
export const MISSING = ["not_found", "NOT_FOUND"] as const;

const POLL = 15_000;

/** The project's finished research runs, newest first: the ones stages 2 and 3 build on. */
export function useCompletedResearchRuns(projectId: string) {
  const query = useRunsQuery(projectId, { limit: 100 }, { refetchInterval: (q) => (q.state.error ? false : POLL) });
  const runs = (query.data?.data ?? []).filter((run) => run.status === RunStatus.Completed);
  return { ...query, runs };
}

/** The project's experiment runs and external runs (uploaded results), newest first. */
export function useExperimentRuns(projectId: string) {
  return useApiQuery(
    projectKeys.experiments(projectId),
    (signal) => fetchExperiments.listStageTwo(projectId, undefined, signal),
    {
      enabled: Boolean(projectId),
      refetchInterval: (q) => (q.state.error ? false : POLL),
    },
  );
}

/** What a stage needs before it has anything to show. */
export function StageEmpty({ projectId, title, text }: { projectId: string; title: string; text: string }) {
  return (
    <Empty className="rounded-xl border border-dashed py-14">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <Button asChild variant="outline">
        <Link href={`/projects/${encodeURIComponent(projectId)}/experiments`}>
          <Workflow />
          Go to Research flow
        </Link>
      </Button>
    </Empty>
  );
}

export const runDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * The verdict a completed experiment or external run recorded in `stage-12/result.json`, such as "H1 · Consistent in
 * simulation", or "H1 · Supported" for results uploaded from real or public data. Nothing shows until the run has
 * completed and its file is there.
 */
export function ExperimentResultChip({
  projectId,
  run,
  prefix,
}: {
  projectId: string;
  run: RunItem;
  /** Words before the verdict, such as "Results available:". */
  prefix?: string;
}) {
  const completed = run.status === RunStatus.Completed;
  const { data } = useApiQuery(
    projectKeys.experimentResult(projectId, run.id),
    (signal) => fetchExperiments.result(projectId, run.id, signal, run.kind),
    { enabled: completed, staleTime: Number.POSITIVE_INFINITY, silentErrorCodes: MISSING },
  );
  if (!completed || !data) return null;
  const id = data.hypothesis_id || run.hypothesis_id;
  const words = resultVerdictText(data);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
      {prefix && (
        <span className="text-muted-foreground">
          {prefix} {id} {words.charAt(0).toLowerCase() + words.slice(1)}
        </span>
      )}
      {!prefix && id && <b className="font-mono font-semibold">{id}</b>}
      {!prefix && <VerdictBadge {...resultVerdict(data)} />}
    </span>
  );
}
