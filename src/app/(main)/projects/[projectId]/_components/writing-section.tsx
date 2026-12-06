"use client";

import { useState } from "react";

import { cn } from "cn";
import { FlaskConical, Upload } from "lucide-react";

import { type RunItem, RunStatus, runLabel, runTitle } from "@/lib/api/services/fetch-runs";

import { WriterPanel } from "./run-studio/writer";
import { ExperimentResultChip, runDate, StageEmpty, useCompletedResearchRuns, useExperimentRuns } from "./stage-runs";
import { ListState, type WorkspaceProps } from "./workspace-ui";

/** A finished research run to write from, with the experiment results it has so far, simulated or uploaded. */
function RunChoice({
  projectId,
  run,
  experiments,
  selected,
  onSelect,
}: {
  projectId: string;
  run: RunItem;
  experiments: RunItem[];
  selected: boolean;
  onSelect(): void;
}) {
  const done = experiments.filter((e) => e.status === RunStatus.Completed);
  const title = runTitle(run);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-3.5 py-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50",
        selected && "border-foreground ring-1 ring-foreground",
      )}
    >
      <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <b className="font-mono font-semibold text-xs">{run.label ?? runLabel(run.id)}</b>
        <span className="min-w-0 flex-1 truncate font-medium text-sm">{title ? title : "Research run"}</span>
        <span className="text-muted-foreground text-xs">{runDate(run.created_at)}</span>
      </span>
      {done.length > 0 ? (
        <span className="flex flex-col gap-1">
          {done.map((e) => (
            <span key={e.id} className="flex items-center gap-1.5">
              {e.kind === "external" ? (
                <Upload aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
              ) : (
                <FlaskConical aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
              )}
              <ExperimentResultChip
                projectId={projectId}
                run={e}
                prefix={e.kind === "external" ? "Uploaded results:" : "Results available:"}
              />
            </span>
          ))}
        </span>
      ) : (
        <span className="text-muted-foreground text-xs">No experiment results yet.</span>
      )}
    </button>
  );
}

/**
 * Stage 3: the Writer for every finished research run, not only inside a run's workspace. A run's completed experiment
 * runs and uploaded (external) results are listed with it; the writer Worker reads both for a paper.
 */
export function WritingSection({ project }: WorkspaceProps) {
  const projectId = project.id;
  const research = useCompletedResearchRuns(projectId);
  const experiments = useExperimentRuns(projectId);
  const [chosen, setChosen] = useState<string | null>(null);
  const runs = research.runs;
  const selected = runs.find((r) => r.id === chosen) ?? runs[0];

  if (research.isPending || research.isError)
    return (
      <ListState
        pending={research.isPending}
        failed={research.isError}
        empty={false}
        title="Runs"
        retry={research.refetch}
      />
    );
  if (runs.length === 0)
    return (
      <StageEmpty
        projectId={projectId}
        title="Nothing to write from yet"
        text="Needs a completed Research flow run with hypotheses. Once a run has finished, start a cited proposal, literature review or paper from it here."
      />
    );

  const byParent = (id: string) => (experiments.data ?? []).filter((e) => e.parent_run_id === id);
  return (
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <nav aria-label="Finished research runs" className="flex min-w-0 flex-col gap-2">
        <h2 className="font-semibold text-[15px]">Finished research runs</h2>
        {runs.map((run) => (
          <RunChoice
            key={run.id}
            projectId={projectId}
            run={run}
            experiments={byParent(run.id)}
            selected={run.id === selected?.id}
            onSelect={() => setChosen(run.id)}
          />
        ))}
      </nav>
      {selected && (
        <section
          aria-label={`Writer for ${selected.label ?? selected.id}`}
          className="min-w-0 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <h2 className="mb-3 font-semibold text-[15px]">
            Writer · <span className="font-mono text-sm">{selected.label ?? runLabel(selected.id)}</span>
          </h2>
          <WriterPanel key={selected.id} projectId={projectId} runId={selected.id} />
        </section>
      )}
    </div>
  );
}
