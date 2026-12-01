"use client";

import { useContext, useRef } from "react";

import { cn } from "cn";
import { AlertTriangle, CircleCheck, Flag, X } from "lucide-react";
import { motion } from "motion/react";

import type { Falsifier, RecordedResult, Verdict } from "@/lib/run-stream/contract";
import type { EvidenceRow, FeedItem, InterpretContent } from "@/lib/run-stream/run-state";
import { signed } from "@/lib/run-stream/selectors";
import type { VerdictTone } from "@/lib/run-stream/verdict-label";

import { AXIS, wrongSpans } from "../falsify-line";
import { DECISION_LABEL, ForkDiagram } from "../fork-diagram";
import { AgentCursor, VerdictBadge } from "../run-bits";
import { VERDICT, VERDICT_TONE } from "../run-meta";
import { useReveal, WorkspaceContext } from "../workspace-context";
import { IntervalPlot } from "./interval-plot";
import { Pane, Placeholder, SceneNote } from "./scene-ui";
import { SimulationOutcome, SimulationResultCard } from "./simulation-results";

/** A result from an experiment run: its verdict or its numbers say it rests on a simulation. */
const isSimulated = (row: EvidenceRow) =>
  [row.scope, row.label, row.result.claim_scope, row.result.data_origin].some(Boolean);

export function InterpretScene({
  data,
  round,
  stageKey,
  decisions,
  live,
}: {
  data: InterpretContent;
  round: number;
  stageKey: string;
  decisions: FeedItem[];
  live: boolean;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const experimentRun = useContext(WorkspaceContext)?.session.kind === "experiment";
  const decideRef = useRef<HTMLDivElement>(null);
  useReveal(decideRef, Boolean(data.recommendation), live);
  const notes = decisions.filter((d) => d.stageKey === stageKey);
  const lastRow = data.rows[data.rows.length - 1];
  const checked = data.rows.filter((r) => r.checked).length;
  const verdicts = data.rows.filter((r) => r.verdict).length;

  let target: string | null = lastRow ? `row:${lastRow.hypothesis.id}` : null;
  let role: "code" | "interpreter" | "skeptic" | "pi" = "code";
  if (verdicts) {
    role = "interpreter";
    target = `verdict:${data.rows[verdicts - 1].hypothesis.id}`;
  }
  if (checked) {
    role = "skeptic";
    target = `check:${data.rows[checked - 1].hypothesis.id}`;
  }
  if (data.recommendation) {
    role = "pi";
    target = "recommendation";
  }
  const shownChoice = data.decision?.decision ?? data.recommendation?.recommendation;

  // An experiment run's results rest on a simulation: each one is a card of its own, and no PI decides what is next.
  if (experimentRun || data.rows.some(isSimulated))
    return (
      <div ref={scene} className="relative flex flex-col gap-4">
        {!data.rows.length && (
          <Placeholder icon={<Flag className="size-3.5" />}>
            The estimate, its interval and the verdict are computed by code from the values
          </Placeholder>
        )}
        {data.rows.map((row) => (
          <SimulationResultCard key={row.hypothesis.id} row={row} />
        ))}
        <SimulationOutcome rows={data.rows} />
        <AgentCursor
          agent={live ? role : null}
          container={scene}
          target={target}
          version={`${data.rows.length}-${verdicts}`}
        />
      </div>
    );

  return (
    <div ref={scene} className="relative flex flex-col gap-4">
      <Pane title={`Evidence · round ${round}`} aside="copied by code from results.json">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr className="border-b">
                {["Hypothesis", "Wrong if", "Result over its red zone", "Verdict", "Checks"].map((h) => (
                  <th key={h} className="whitespace-nowrap pr-3 pb-2 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <motion.tr
                  key={row.hypothesis.id}
                  data-cursor={`row:${row.hypothesis.id}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45 }}
                  className="border-b last:border-0"
                >
                  <td className="whitespace-nowrap py-2.5 pr-3">
                    <span
                      data-tag={row.hypothesis.id}
                      className="mr-1.5 rounded-md bg-primary px-1.5 py-0.5 font-mono font-semibold text-primary-foreground text-xs"
                    >
                      {row.hypothesis.id}
                    </span>
                    {row.hypothesis.short}
                  </td>
                  <td className="max-w-52 py-2.5 pr-3 text-muted-foreground text-xs">{row.hypothesis.falsify.text}</td>
                  <td className="py-2.5 pr-3">
                    <IntervalPlot result={row.result} verdict={row.verdict} falsify={row.hypothesis.falsify} />
                  </td>
                  <td data-cursor={`verdict:${row.hypothesis.id}`} className="py-2.5 pr-3">
                    {row.verdict ? (
                      <div className="flex flex-col gap-1">
                        <VerdictBadge verdict={row.verdict} />
                        <span className="max-w-64 text-muted-foreground text-xs">{row.reason}</span>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td data-cursor={`check:${row.hypothesis.id}`} className="py-2.5 text-xs">
                    {row.checked ? (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex flex-col gap-1"
                      >
                        <span className="flex items-center gap-1.5">
                          <CircleCheck className="size-3.5 text-emerald-600" />
                          Numbers match
                        </span>
                        {row.objection ? (
                          <span className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-orange-600" />
                            <span>
                              <b className="font-semibold text-orange-700 dark:text-orange-300">Skeptic objects:</b>{" "}
                              {row.objection}
                            </span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5">
                            <CircleCheck className="size-3.5 text-emerald-600" />
                            Skeptic agrees
                          </span>
                        )}
                      </motion.div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      </Pane>

      <div ref={decideRef}>
        {data.recommendation && shownChoice ? (
          <Pane
            title="What happens next"
            aside={
              <span className="inline-flex items-center gap-1.5" title="Going back is limited per run">
                {Array.from({ length: data.recommendation.goBacksAllowed }, (_, i) => (
                  <i
                    key={i}
                    className={cn(
                      "size-2.5 rounded-[3px] border",
                      i < (data.recommendation?.goBacksUsed ?? 0)
                        ? "border-foreground bg-foreground"
                        : "border-foreground/30",
                    )}
                  />
                ))}
                {data.recommendation.goBacksUsed} of {data.recommendation.goBacksAllowed} go-backs used
              </span>
            }
          >
            <div className="grid items-center gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
              <ForkDiagram choice={shownChoice} round={round} />
              <div data-cursor="recommendation" className="flex flex-col gap-1.5">
                <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">PI recommends</span>
                <b className="font-semibold text-base">{DECISION_LABEL[data.recommendation.recommendation]}</b>
                <p className="text-sm leading-relaxed">{data.recommendation.rationale}</p>
              </div>
            </div>
          </Pane>
        ) : (
          <Placeholder icon={<Flag className="size-3.5" />}>The PI decides what happens next</Placeholder>
        )}
      </div>
      {notes.map((n) => (
        <SceneNote
          key={n.seq}
          actor={n.actor}
          title={n.actor === "you" ? "Your decision" : "PI decision"}
          text={n.text}
          note={n.note}
        />
      ))}
      <AgentCursor
        agent={live ? role : null}
        container={scene}
        target={target}
        version={`${data.rows.length}-${verdicts}-${checked}`}
      />
    </div>
  );
}
