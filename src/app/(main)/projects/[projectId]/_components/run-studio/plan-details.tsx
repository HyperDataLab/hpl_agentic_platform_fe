"use client";

import { cn } from "cn";
import { FlaskConical, Lock } from "lucide-react";

import type { ExperimentPlan } from "@/lib/run-stream/contract";
import { predictionInWords, zoneInWords } from "@/lib/run-stream/experiment-plan";

/** Every experiment result is a simulation on synthetic data for now, and says so. */
export function SimulationLabel({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit items-center gap-1 whitespace-nowrap rounded-full bg-violet-500/12 px-2 font-medium text-[11px] text-violet-700 dark:text-violet-300",
        className,
      )}
    >
      <FlaskConical className="size-3" />
      Simulation only · synthetic data
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:gap-3">
      <dt className="text-muted-foreground text-xs sm:pt-px">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

/** An experiment run's test plan: what is measured, the two arms, the seeds, and what would prove it wrong. */
export function PlanDetails({ plan, locked }: { plan: ExperimentPlan; locked?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-primary px-1.5 py-0.5 font-mono font-semibold text-primary-foreground text-xs">
          {plan.hypothesis_id}
        </span>
        <SimulationLabel />
        {locked && (
          <span className="inline-flex h-5 items-center gap-1 rounded-full bg-primary px-2 font-semibold text-[11px] text-primary-foreground">
            <Lock className="size-3" />
            Locked before any code runs
          </span>
        )}
      </div>
      <dl className="flex flex-col gap-2">
        <Row label="Metric">
          {plan.metric}
          {plan.unit && <span className="text-muted-foreground"> ({plan.unit})</span>}
        </Row>
        <Row label="Baseline arm">{plan.arms.baseline}</Row>
        <Row label="Treatment arm">{plan.arms.treatment}</Row>
        {plan.estimand && <Row label="Estimate">{plan.estimand}</Row>}
        {plan.setting && <Row label="Setting">{plan.setting}</Row>}
        <Row label="Seeds">
          {plan.seeds} seeds per arm
          {plan.per_seed_budget_s ? (
            <span className="text-muted-foreground"> · at most {plan.per_seed_budget_s} s each</span>
          ) : null}
        </Row>
        <Row label="Prediction">{predictionInWords(plan.prediction)}</Row>
      </dl>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-lg bg-rose-500/8 px-3 py-2 ring-1 ring-rose-500/20">
          <span className="font-medium text-rose-700 text-xs dark:text-rose-300">Falsification zone, set by code</span>
          <span className="text-sm">{zoneInWords(plan.zone, plan.unit)}</span>
        </div>
        <div className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2">
          <span className="font-medium text-muted-foreground text-xs">The hypothesis said it is wrong if</span>
          <span className="text-sm">
            {plan.falsification_text?.trim() ? plan.falsification_text : "No falsification text was given."}
          </span>
        </div>
      </div>
      {plan.simulable_reason && (
        <p className="text-muted-foreground text-xs">Why a simulation can test it: {plan.simulable_reason}</p>
      )}
    </div>
  );
}
