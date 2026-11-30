"use client";

import { ChevronRight, FileText } from "lucide-react";

import { useWritings } from "@/hooks/use-writings";
import type { Writing } from "@/lib/api/services/writer-types";

import { StateNote, Tag } from "./writer-bits";
import { formatTokens, kindLabel, statusTone } from "./writer-helpers";

const when = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString() : iso;
};

export function WritingStatusTag({ status }: { status: Writing["status"] }) {
  const t = statusTone(status);
  return <Tag tone={t.tone}>{t.label}</Tag>;
}

/** The run's writings, newest first. */
export function WritingList({
  projectId,
  runId,
  onOpen,
}: {
  projectId: string;
  runId: string;
  onOpen(writingId: string): void;
}) {
  const { data, isPending, error, refetch } = useWritings(projectId, runId);
  const writings = [...(data ?? [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (error && !data) return <StateNote onRetry={() => void refetch()}>The writings could not be loaded.</StateNote>;
  if (isPending) return <p className="text-muted-foreground text-sm">Loading writings…</p>;
  if (writings.length === 0)
    return <p className="text-muted-foreground text-sm">No writing from this run yet. Start one above.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {writings.map((w) => (
        <li key={w.writing_id}>
          <button
            type="button"
            onClick={() => onOpen(w.writing_id)}
            className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-medium text-sm">{w.title || kindLabel(w.kind)}</span>
              <span className="truncate text-muted-foreground text-xs">
                {kindLabel(w.kind)} · {w.language.toUpperCase()} · {w.review ? "with review" : "no review"} ·{" "}
                {formatTokens(w.input_tokens + w.output_tokens)} tokens · {when(w.created_at)}
              </span>
            </span>
            <WritingStatusTag status={w.status} />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
