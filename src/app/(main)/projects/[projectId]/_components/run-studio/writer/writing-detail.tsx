"use client";

import { ArrowLeft, Play, Square } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCancelWriting, useResumeWriting, useWriting } from "@/hooks/use-writings";
import type { WritingDetail as Detail } from "@/lib/api/services/writer-types";

import { perform } from "../../workspace-ui";
import { DraftView } from "./draft-view";
import { IssuesView } from "./issues-view";
import { QualityView } from "./quality-view";
import { ModelNote, Tag, WriterTrack } from "./writer-bits";
import { canCancel, canResume, formatTokens, KIND_LABEL, REVIEW_STATUS_TONE, trackStages } from "./writer-helpers";
import { WritingStatusTag } from "./writing-list";

function Sections({ writing }: { writing: Detail }) {
  return (
    <div className="flex flex-col gap-2">
      {writing.review > 0 && <ModelNote />}
      <ul className="flex flex-col gap-2">
        {writing.sections.map((s) => {
          const tone = REVIEW_STATUS_TONE[s.review_status];
          return (
            <li key={s.key} className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1 truncate font-medium">{s.title}</b>
                <span className="text-muted-foreground text-xs">{s.status === "drafted" ? "Drafted" : "Waiting"}</span>
                {writing.review > 0 && <Tag tone={tone.tone}>{tone.label}</Tag>}
              </div>
              {s.review_note && (
                <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-amber-800 text-xs dark:text-amber-300">
                  {s.review_note}
                </p>
              )}
              {s.warnings.length > 0 && (
                <ul className="list-disc pl-4 text-muted-foreground text-xs">
                  {s.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {writing.sections.length === 0 && (
        <p className="text-muted-foreground text-sm">The outline has no sections yet.</p>
      )}
    </div>
  );
}

/** One writing: stage track, status, actions, then its sections, issues, quality and draft. */
export function WritingDetail({
  projectId,
  writingId,
  onBack,
}: {
  projectId: string;
  writingId: string;
  onBack(): void;
}) {
  const { data: writing } = useWriting(projectId, writingId);
  const resume = useResumeWriting(projectId, writingId);
  const cancel = useCancelWriting(projectId, writingId);
  if (!writing) return <p className="text-muted-foreground text-sm">Loading writing…</p>;
  const completed = writing.status === "completed";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft />
          All writings
        </Button>
        <span className="ml-auto flex gap-2">
          {canResume(writing) && (
            <Button
              size="sm"
              disabled={resume.isPending}
              onClick={() => void perform(() => resume.mutateAsync(undefined), "Writing resumed.")}
            >
              <Play />
              {resume.isPending ? "Resuming…" : "Resume"}
            </Button>
          )}
          {canCancel(writing) && (
            <ConfirmDialog
              title="Cancel this writing?"
              description="The stage running now stops. What was written stays, and you can resume later."
              confirmLabel="Cancel writing"
              destructive
              disabled={cancel.isPending}
              onConfirm={() => void perform(() => cancel.mutateAsync(), "Writing cancelled.")}
              trigger={
                <Button variant="outline" size="sm" disabled={cancel.isPending}>
                  <Square />
                  Cancel
                </Button>
              }
            />
          )}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 font-heading font-semibold text-lg">{writing.title || KIND_LABEL[writing.kind]}</h2>
          <WritingStatusTag status={writing.status} />
        </div>
        <p className="text-muted-foreground text-xs">
          {KIND_LABEL[writing.kind]} · {writing.language.toUpperCase()} · {writing.model} ·{" "}
          {formatTokens(writing.input_tokens)} in / {formatTokens(writing.output_tokens)} out tokens
        </p>
      </div>

      <WriterTrack items={trackStages(writing)} />

      {Boolean(writing.message ?? writing.error_code) && (
        <p
          role="status"
          className={
            writing.status === "failed"
              ? "rounded-lg bg-destructive/10 px-3 py-2 text-destructive text-sm"
              : "text-muted-foreground text-sm"
          }
        >
          {writing.error_code && <b className="mr-1.5 font-medium font-mono text-xs">{writing.error_code}</b>}
          {writing.message}
        </p>
      )}

      <Tabs defaultValue="sections">
        <TabsList>
          <TabsTrigger value="sections">Sections</TabsTrigger>
          {writing.review > 0 && <TabsTrigger value="issues">Issues</TabsTrigger>}
          <TabsTrigger value="quality">Quality</TabsTrigger>
          <TabsTrigger value="draft">Draft</TabsTrigger>
        </TabsList>
        <TabsContent value="sections" className="pt-3">
          <Sections writing={writing} />
        </TabsContent>
        {writing.review > 0 && (
          <TabsContent value="issues" className="pt-3">
            <IssuesView projectId={projectId} writingId={writingId} sections={writing.sections} />
          </TabsContent>
        )}
        <TabsContent value="quality" className="pt-3">
          <QualityView projectId={projectId} writingId={writingId} enabled={completed} />
        </TabsContent>
        <TabsContent value="draft" className="pt-3">
          <DraftView projectId={projectId} writingId={writingId} ready={completed} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
