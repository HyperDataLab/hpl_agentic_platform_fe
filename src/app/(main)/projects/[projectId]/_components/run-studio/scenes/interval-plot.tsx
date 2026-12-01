"use client";

import { cn } from "cn";
import { X } from "lucide-react";
import { motion } from "motion/react";

import type { Falsifier, RecordedResult, Verdict } from "@/lib/run-stream/contract";
import { signedValue } from "@/lib/run-stream/experiment-plan";
import { signed as oneDecimal } from "@/lib/run-stream/selectors";
import type { VerdictTone } from "@/lib/run-stream/verdict-label";

import { AXIS, wrongSpans } from "../falsify-line";
import { VERDICT, VERDICT_TONE } from "../run-meta";

/**
 * The axis a result is drawn on: the shared scale from −4 to +9 when the result, zero and the zone fit in it, otherwise
 * one fitted around them with a margin. `fit` always fits it, for a result in a unit of its own.
 */
export function resultAxis(result: RecordedResult, falsify?: Falsifier, fit = false): [number, number] {
  const ends = [result.estimate, result.ci_low, result.ci_high, 0, ...(falsify?.zone ?? [])].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const lo = Math.min(...ends);
  const hi = Math.max(...ends);
  if (!fit && lo >= AXIS[0] && hi <= AXIS[1]) return AXIS;
  const pad = (hi - lo) * 0.12 || 1;
  return [lo - pad, hi + pad];
}

/** A point estimate with its 95% range, over the zone that would prove it wrong. */
export function IntervalPlot({
  result,
  verdict,
  tone,
  falsify,
  fit = false,
}: {
  result: RecordedResult;
  verdict?: Verdict;
  /** Colours the result by what its label means, for a verdict shown by its label. */
  tone?: VerdictTone;
  falsify?: Falsifier;
  /** A simulation's result, in the unit its plan measures: the axis is fitted and values keep three figures. */
  fit?: boolean;
}) {
  if (result.estimate === null || result.ci_low === null || result.ci_high === null)
    return (
      <span className="inline-flex h-5 items-center gap-1 rounded-full bg-rose-500/12 px-2 font-medium text-rose-700 text-xs dark:text-rose-300">
        <X className="size-3" />
        No result: the test crashed
      </span>
    );
  const axis = resultAxis(result, falsify, fit);
  const signed = fit ? signedValue : oneDecimal;
  const x = (v: number) => 6 + ((v - axis[0]) / (axis[1] - axis[0])) * 228;
  const colours = tone ? VERDICT_TONE[tone] : verdict ? VERDICT[verdict] : null;
  const stroke = colours?.stroke ?? "stroke-blue-600";
  const fill = colours?.fill ?? "fill-blue-600";
  const spans = falsify ? wrongSpans(falsify, axis) : [];
  return (
    <div className="flex items-center gap-2.5">
      <svg
        viewBox="0 0 240 34"
        className="h-[34px] w-[240px] shrink-0"
        role="img"
        aria-label={`${signed(result.estimate)}, range ${signed(result.ci_low)} to ${signed(result.ci_high)}`}
      >
        <line x1={6} x2={234} y1={26} y2={26} className="stroke-border" />
        {spans.map(([a, b]) =>
          a === b ? (
            <line key={a} x1={x(a)} x2={x(a)} y1={8} y2={24} className="stroke-rose-500/60" strokeWidth={3} />
          ) : (
            <rect
              key={`${a}-${b}`}
              x={x(a)}
              width={x(b) - x(a)}
              y={8}
              height={16}
              rx={2}
              className="fill-rose-500/12"
            />
          ),
        )}
        <line x1={x(0)} x2={x(0)} y1={4} y2={30} className="stroke-muted-foreground/60" strokeDasharray="2 2" />
        <text x={x(0)} y={33} textAnchor="middle" className="fill-muted-foreground font-mono text-[7px]">
          0
        </text>
        <motion.line
          key={verdict ?? "raw"}
          x1={x(result.ci_low)}
          x2={x(result.ci_high)}
          y1={15}
          y2={15}
          className={cn("transition-colors", stroke)}
          strokeWidth={3}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        />
        <motion.circle
          cx={x(result.estimate)}
          cy={15}
          r={5}
          className={cn("stroke-card", fill)}
          strokeWidth={1.5}
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.3, type: "spring", stiffness: 500, damping: 20 }}
          style={{ transformOrigin: `${x(result.estimate)}px 15px` }}
        />
      </svg>
      <span className="whitespace-nowrap font-mono text-xs tabular-nums">
        {signed(result.estimate)}{" "}
        <span className="text-muted-foreground">
          [{signed(result.ci_low)}, {signed(result.ci_high)}]
        </span>
      </span>
    </div>
  );
}
