"use client";

import { useContext } from "react";

import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ArrowLeft, Info, PenLine, RefreshCw } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { signedValue } from "@/lib/run-stream/experiment-plan";
import type { EvidenceRow } from "@/lib/run-stream/run-state";
import { useRunStudio } from "@/lib/run-stream/run-store";
import { verdictDisplay } from "@/lib/run-stream/verdict-label";

import { SimulationLabel } from "../plan-details";
import { VerdictBadge } from "../run-bits";
import { WorkspaceContext } from "../workspace-context";
import { IntervalPlot } from "./interval-plot";

const ORIGIN: Record<string, string> = { synthetic: "Synthetic (simulated)" };

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 bg-card px-3 py-2.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="font-mono font-semibold text-base tabular-nums">{value}</span>
      {hint && <span className="text-muted-foreground text-[11px]">{hint}</span>}
    </div>
  );
}

/** One hypothesis's result from a simulation: the estimate, its 95% interval, the seeds and the honest verdict. */
export function SimulationResultCard({ row }: { row: EvidenceRow }) {
  const { hypothesis, result } = row;
  // Nothing is said about the verdict until it is written.
  const shown =
    row.verdict || row.label ? verdictDisplay(row.verdict, row.label, row.scope ?? "simulation") : undefined;
  const level = Math.round((result.ci_level ?? 0.95) * 100);
  const hasValue = result.estimate !== null && result.ci_low !== null && result.ci_high !== null;
  const unit = hypothesis.falsify?.unit;
  return (
    <motion.section
      data-cursor={`row:${hypothesis.id}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "flex min-w-0 flex-col gap-3.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10",
        shown?.tone === "positive" && "ring-emerald-500/40",
        shown?.tone === "negative" && "ring-rose-500/40",
        shown?.tone === "neutral" && "ring-amber-500/40",
      )}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span
          data-tag={hypothesis.id}
          className="rounded-md bg-primary px-1.5 py-0.5 font-mono font-semibold text-primary-foreground text-xs"
        >
          {hypothesis.id}
        </span>
        <b className="min-w-0 flex-1 font-semibold text-sm">{hypothesis.short || hypothesis.statement}</b>
        <span data-cursor={`verdict:${hypothesis.id}`}>
          {row.verdict || row.label ? (
            <VerdictBadge verdict={row.verdict} label={row.label} scope={row.scope ?? "simulation"} />
          ) : (
            <span className="text-muted-foreground text-xs">Verdict pending</span>
          )}
        </span>
      </header>
      <SimulationLabel />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border sm:grid-cols-4">
        <Stat
          label="Estimate"
          value={result.estimate === null ? "none" : signedValue(result.estimate)}
          hint={unit ? `treatment − baseline, ${unit}` : "treatment − baseline"}
        />
        <Stat
          label={`${level}% interval`}
          value={
            result.ci_low === null || result.ci_high === null
              ? "none"
              : `[${signedValue(result.ci_low)}, ${signedValue(result.ci_high)}]`
          }
        />
        <Stat
          label="Seeds"
          value={result.n_seeds ?? result.n_paired ?? "—"}
          hint={result.n_paired !== undefined ? `${result.n_paired} paired` : undefined}
        />
        <Stat label="Data" value={ORIGIN[result.data_origin ?? "synthetic"] ?? result.data_origin} />
      </div>
      {hasValue && (
        <IntervalPlot result={result} verdict={row.verdict} tone={shown?.tone} falsify={hypothesis.falsify} fit />
      )}
      {row.reason && <p className="text-sm leading-relaxed">{row.reason}</p>}
      {hypothesis.falsify?.text && (
        <p className="text-muted-foreground text-xs">
          <b className="font-medium">Wrong if:</b> {hypothesis.falsify.text}
        </p>
      )}
    </motion.section>
  );
}

/**
 * What a finished experiment run offers next. An inconclusive, contradicted or failed result is a result too: it is
 * kept, and the way on is back to the hypotheses. Running more seeds comes later.
 */
export function SimulationOutcome({ rows }: { rows: EvidenceRow[] }) {
  const workspace = useContext(WorkspaceContext);
  const closeWorkspace = useRunStudio((s) => s.closeWorkspace);
  const router = useRouter();
  // The way on is offered once every result has its verdict.
  if (!rows.length || rows.some((r) => !r.verdict && !r.label)) return null;
  const labels = rows.map((r) => verdictDisplay(r.verdict, r.label, r.scope ?? "simulation")?.label);
  const projectId = workspace?.session.projectId;
  const go = (section: string) => {
    closeWorkspace();
    if (projectId) router.push(`/projects/${encodeURIComponent(projectId)}/${section}`);
  };
  const consistent = labels.every((l) => l === "consistent_in_simulation");
  if (consistent)
    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl bg-emerald-500/8 px-4 py-3 ring-1 ring-emerald-500/30">
        <Info className="mt-0.5 size-4 text-emerald-700 dark:text-emerald-300" />
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            <b className="font-semibold">Consistent in simulation.</b> This is evidence from synthetic data that the
            model wrote, not a test on real data. The Writing page lists it with the run it came from.
          </p>
          {projectId && (
            <Button size="sm" variant="outline" className="w-fit" onClick={() => go("writing")}>
              <PenLine />
              Go to Writing
            </Button>
          )}
        </div>
      </div>
    );
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl bg-amber-500/10 px-4 py-3 ring-1 ring-amber-500/35">
      <Info className="mt-0.5 size-4 text-amber-800 dark:text-amber-300" />
      <div className="flex flex-col gap-2.5">
        <p className="text-sm">
          <b className="font-semibold">This result is kept as it is.</b> An inconclusive or contradicted simulation is a
          finding too. Go back to the Research flow to rethink the hypothesis, or pick another one to test.
        </p>
        <div className="flex flex-wrap gap-2">
          {projectId && (
            <Button size="sm" onClick={() => go("experiments")}>
              <ArrowLeft />
              Back to Research flow
            </Button>
          )}
          <Button size="sm" variant="outline" disabled title="Coming soon">
            <RefreshCw />
            Run more seeds · coming soon
          </Button>
        </div>
      </div>
    </div>
  );
}
