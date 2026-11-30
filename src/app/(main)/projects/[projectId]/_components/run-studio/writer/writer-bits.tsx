import { cn } from "cn";
import { Check, Loader2, Minus, Pause, X } from "lucide-react";

import { TONE_CLASS, type Tone, type TrackItem } from "./writer-helpers";

/** A small tinted label, the same shape as the run status pill. */
export function Tag({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center rounded-full px-2 font-medium text-xs",
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Content a model wrote or judged, as opposed to what the platform checked. */
export function ModelNote({ children = "Model judgement, not reviewed." }: { children?: React.ReactNode }) {
  return <p className="text-muted-foreground text-xs italic">{children}</p>;
}

const ICON: Record<TrackItem["state"], React.ReactNode> = {
  done: <Check className="size-3" aria-hidden="true" />,
  active: <Loader2 className="size-3 animate-spin" aria-hidden="true" />,
  paused: <Pause className="size-3" aria-hidden="true" />,
  failed: <X className="size-3" aria-hidden="true" />,
  pending: null,
  skipped: <Minus className="size-3" aria-hidden="true" />,
};

const DOT: Record<TrackItem["state"], string> = {
  done: "bg-emerald-500 text-white",
  active: "bg-sky-500 text-white",
  paused: "bg-amber-500 text-white",
  failed: "bg-destructive text-white",
  pending: "bg-muted text-muted-foreground",
  skipped: "bg-muted text-muted-foreground",
};

/** The writing's stages in a row; skipped ones are struck through. */
export function WriterTrack({ items }: { items: TrackItem[] }) {
  return (
    <ol className="flex gap-1.5 overflow-x-auto pb-1" aria-label="Writing stages">
      {items.map((item) => (
        <li key={item.stage} className="min-w-20 flex-1" aria-current={item.state === "active" ? "step" : undefined}>
          <div
            className={cn("h-1 rounded-full", {
              "bg-emerald-500": item.state === "done",
              "bg-sky-500": item.state === "active",
              "bg-muted": item.state !== "done" && item.state !== "active",
            })}
          />
          <span
            className={cn(
              "mt-1.5 flex items-center gap-1.5 text-xs",
              item.state === "pending" || item.state === "skipped"
                ? "text-muted-foreground"
                : "font-medium text-foreground",
              item.state === "skipped" && "line-through",
            )}
          >
            <span className={cn("grid size-4 shrink-0 place-items-center rounded-full", DOT[item.state])}>
              {ICON[item.state]}
            </span>
            <span className="truncate">{item.label}</span>
            {item.state === "skipped" && <span className="sr-only">skipped</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
