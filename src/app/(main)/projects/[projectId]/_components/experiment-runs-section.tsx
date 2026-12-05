"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronRight, FlaskConical, Upload } from "lucide-react";

import { ManagementStatusBadge } from "@/components/management-status-badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { type LlmChoice, useLlmChoice } from "@/hooks/use-shared-llm";
import { projectKeys } from "@/lib/api/query-keys";
import { fetchExperiments, type StageHypothesis } from "@/lib/api/services/fetch-experiments";
import { type RunItem, runLabel, runTitle, toRunItem } from "@/lib/api/services/fetch-runs";
import { useRunStudio } from "@/lib/run-stream/run-store";

import { ExternalRunRow, RunOriginBadge } from "./external-run-row";
import { LlmChoiceLine, LlmKeyNotice, refuseWithoutLlm } from "./run-studio/llm-choice";
import { SimulationLabel } from "./run-studio/plan-details";
import {
  ExperimentResultChip,
  MISSING,
  runDate,
  StageEmpty,
  useCompletedResearchRuns,
  useExperimentRuns,
} from "./stage-runs";
import { UploadResultsDialog } from "./upload-results-dialog";
import { ListState, perform, type WorkspaceProps } from "./workspace-ui";

interface Pick {
  runId: string;
  hypothesis: StageHypothesis;
}

function SectionTitle({ title, aside }: { title: string; aside?: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <h2 className="font-semibold text-[15px]">{title}</h2>
      {aside && <span className="text-muted-foreground text-xs">{aside}</span>}
    </div>
  );
}

/** A finished research run and its hypotheses, one of which can be picked to test. */
function ResearchRunCard({
  projectId,
  run,
  picked,
  onPick,
  canWrite,
  llm,
  planning,
  onPlan,
}: {
  projectId: string;
  run: RunItem;
  picked: Pick | null;
  onPick(pick: Pick): void;
  canWrite: boolean;
  llm: LlmChoice;
  planning: boolean;
  onPlan(): void;
}) {
  const { data, isPending } = useApiQuery(
    projectKeys.hypotheses(projectId, run.id),
    (signal) => fetchExperiments.hypotheses(projectId, run.id, signal),
    { staleTime: Number.POSITIVE_INFINITY, silentErrorCodes: MISSING },
  );
  const hypotheses = data ?? [];
  const mine = picked?.runId === run.id ? picked.hypothesis.id : "";
  const [uploadOpen, setUploadOpen] = useState(false);
  // A fresh form each time the dialog opens.
  const [uploadKey, setUploadKey] = useState(0);
  const runName = run.label ?? runLabel(run.id);
  let footerHint = "Pick one hypothesis, or upload results of your own experiment.";
  if (hypotheses.length === 0) footerHint = "You can still upload results of your own experiment for a new hypothesis.";
  else if (mine) footerHint = `${mine} is picked. Plan a simulation, or upload results of your own experiment.`;
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <header className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <b className="font-mono font-semibold text-xs">{run.label ?? runLabel(run.id)}</b>
        <span className="min-w-0 flex-1 font-medium text-sm">{runTitle(run) ? runTitle(run) : "Research run"}</span>
        <span className="text-muted-foreground text-xs">{runDate(run.created_at)}</span>
      </header>
      {isPending ? (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading hypotheses">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : hypotheses.length === 0 ? (
        <p className="text-muted-foreground text-sm">This run wrote no hypotheses to test.</p>
      ) : (
        <RadioGroup
          value={mine}
          onValueChange={(id) => {
            const hypothesis = hypotheses.find((h) => h.id === id);
            if (hypothesis) onPick({ runId: run.id, hypothesis });
          }}
          aria-label={`Hypotheses of ${run.label ?? run.id}`}
          className="gap-2"
        >
          {hypotheses.map((h) => {
            const inputId = `hyp-${run.id}-${h.id}`;
            return (
              <label
                key={h.id}
                htmlFor={inputId}
                className={cn(
                  "grid cursor-pointer grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-xl border px-3.5 py-2.5 transition-colors hover:bg-muted/60",
                  mine === h.id && "border-foreground ring-1 ring-foreground",
                )}
              >
                <RadioGroupItem id={inputId} value={h.id} className="mt-0.5" />
                <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                  {h.id}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm leading-snug">{h.statement}</span>
                  {h.falsification_criteria && (
                    <span className="text-muted-foreground text-xs">
                      <b className="font-medium">Wrong if:</b> {h.falsification_criteria}
                    </span>
                  )}
                  {h.prediction && (
                    <span className="font-mono text-[11px] text-muted-foreground">prediction {h.prediction}</span>
                  )}
                </span>
              </label>
            );
          })}
        </RadioGroup>
      )}
      {!isPending && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-muted-foreground text-xs">{footerHint}</span>
            {hypotheses.length > 0 && <LlmChoiceLine choice={llm} />}
          </span>
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!canWrite}
              onClick={() => {
                setUploadKey((key) => key + 1);
                setUploadOpen(true);
              }}
            >
              <Upload />
              Upload results
            </Button>
            {hypotheses.length > 0 && (
              <Button size="sm" disabled={!canWrite || llm.source === "none" || !mine || planning} onClick={onPlan}>
                <FlaskConical />
                {planning && mine ? "Planning…" : "Plan experiment"}
              </Button>
            )}
          </span>
        </div>
      )}
      {uploadKey > 0 && (
        <UploadResultsDialog
          key={uploadKey}
          projectId={projectId}
          runId={run.id}
          runName={runName}
          hypotheses={hypotheses}
          initialHypothesis={mine || undefined}
          open={uploadOpen}
          onOpenChange={setUploadOpen}
        />
      )}
    </section>
  );
}

function ExperimentRunRow({ projectId, run, onOpen }: { projectId: string; run: RunItem; onOpen(el: Element): void }) {
  return (
    <button
      type="button"
      onClick={(event) => onOpen(event.currentTarget)}
      className="grid w-full grid-cols-[88px_auto_minmax(0,1fr)_auto_16px] items-center gap-4 px-4.5 py-3.5 text-left text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 max-md:grid-cols-[auto_auto_1fr]"
    >
      <span className="font-mono font-semibold text-xs">{run.label ?? runLabel(run.id)}</span>
      <ManagementStatusBadge status={run.status} />
      <span className="flex min-w-0 flex-col gap-1 max-md:col-span-3 max-md:row-start-2">
        <b className="truncate font-medium">
          {run.hypothesis_id ? `${run.hypothesis_id} · ` : ""}
          {runTitle(run) ? runTitle(run) : "Experiment run"}
        </b>
        <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <RunOriginBadge run={run} />
          {run.parent_run_id && <span>from {runLabel(run.parent_run_id)}</span>}
          <ExperimentResultChip projectId={projectId} run={run} />
        </span>
      </span>
      <span className="whitespace-nowrap text-muted-foreground text-xs max-md:justify-self-end">
        {runDate(run.created_at)}
      </span>
      <ChevronRight className="size-4 text-muted-foreground max-md:hidden" />
    </button>
  );
}

/**
 * Stage 2: test one hypothesis of a finished research run in a simulation, or upload results of an experiment run
 * outside the platform, and follow the experiment runs of both kinds.
 */
export function ExperimentRunsSection({ project, canWrite }: WorkspaceProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const research = useCompletedResearchRuns(projectId);
  const experiments = useExperimentRuns(projectId);
  const attachRun = useRunStudio((s) => s.attachRun);
  const openWorkspace = useRunStudio((s) => s.openWorkspace);
  const [picked, setPicked] = useState<Pick | null>(null);
  const plan = useApiMutation((pick: Pick) => fetchExperiments.create(projectId, pick.runId, pick.hypothesis.id));
  const llm = useLlmChoice();

  const open = (run: RunItem, from?: Element | null) => {
    // An experiment run is never the project's run: the Research flow keeps its own.
    attachRun(projectId, run, false);
    openWorkspace(run.id, from);
  };

  const start = async () => {
    if (!picked || refuseWithoutLlm(llm)) return;
    const created = await perform(() => plan.mutateAsync(picked), `Experiment planned for ${picked.hypothesis.id}.`);
    if (!created) return;
    void queryClient.invalidateQueries({ queryKey: projectKeys.experiments(projectId) });
    const now = new Date().toISOString();
    open(
      toRunItem(projectId, {
        run_id: created.run_id,
        status: created.status,
        kind: "experiment",
        parent_run_id: picked.runId,
        hypothesis_id: picked.hypothesis.id,
        topic: picked.hypothesis.statement,
        created_at: now,
        updated_at: now,
        last_seq: 0,
        cost_usd: null,
      }),
    );
    setPicked(null);
  };

  if (research.isSuccess && research.runs.length === 0)
    return (
      <StageEmpty
        projectId={projectId}
        title="No hypotheses to test yet"
        text="Needs a completed Research flow run with hypotheses. Once a run has finished, pick one of its hypotheses here and test it in a simulation, or upload results of your own experiment."
      />
    );

  const runs = experiments.data ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
        <SimulationLabel />
        <span>
          The model writes the code; the numbers and the verdict are computed by code from what the code returns.
        </span>
      </div>
      <LlmKeyNotice choice={llm} />
      <SectionTitle title="Pick a hypothesis" aside="One hypothesis per experiment" />
      <ListState
        pending={research.isPending}
        failed={research.isError}
        empty={false}
        title="Runs"
        retry={research.refetch}
      />
      {research.runs.map((run) => (
        <ResearchRunCard
          key={run.id}
          projectId={projectId}
          run={run}
          picked={picked}
          onPick={setPicked}
          canWrite={canWrite}
          llm={llm}
          planning={plan.isPending}
          onPlan={() => void start()}
        />
      ))}
      <SectionTitle title="Experiment runs" aside={runs.length ? String(runs.length) : undefined} />
      {experiments.isPending ? (
        <Skeleton className="h-16 w-full" aria-label="Loading experiment runs" />
      ) : runs.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No experiment yet. Pick a hypothesis above and plan one, or upload results of your own.
        </p>
      ) : (
        <ul className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          {runs.map((run) => (
            <li key={run.id} className="border-b last:border-0">
              {run.kind === "external" ? (
                <ExternalRunRow projectId={projectId} run={run} />
              ) : (
                <ExperimentRunRow projectId={projectId} run={run} onOpen={(el) => open(run, el)} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
