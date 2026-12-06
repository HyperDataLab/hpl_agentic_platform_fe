"use client";

import { useState } from "react";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { useLlmChoice } from "@/hooks/use-shared-llm";
import { useCreateWriting } from "@/hooks/use-writings";
import { RunStatus } from "@/lib/api/services/fetch-runs";
import type { Writing, WritingKind, WritingLanguage } from "@/lib/api/services/writer-types";

import { useExperimentRuns } from "../../stage-runs";
import { perform } from "../../workspace-ui";
import { LlmChoiceLine, LlmKeyNotice } from "../llm-choice";
import { KIND_LABEL } from "./writer-helpers";

const LANGUAGES: { value: WritingLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "vi", label: "Vietnamese" },
];

/** Starts a writing from a completed run, with the person's own 9router key or else the lab's shared one. */
export function StartWritingForm({
  projectId,
  runId,
  onStarted,
  onCancel,
}: {
  projectId: string;
  runId: string;
  onStarted(writing: Writing): void;
  onCancel?: () => void;
}) {
  const create = useCreateWriting(projectId);
  const [kind, setKind] = useState<WritingKind>("research_proposal");
  const [language, setLanguage] = useState<WritingLanguage>("en");
  const [title, setTitle] = useState("");
  const [review, setReview] = useState(true);
  // Only the model name and which 9router a writing will use are known here: the personal key is read from this
  // browser when the request is made, and the lab's shared key never leaves the server.
  const llm = useLlmChoice();
  const ready = llm.source === "personal" || llm.source === "shared";
  // A paper reports experiment results: it needs a completed experiment or uploaded results on this run.
  const experiments = useExperimentRuns(projectId);
  const hasResults = (experiments.data ?? []).some(
    (e) => e.parent_run_id === runId && e.status === RunStatus.Completed,
  );
  const blocked = kind === "paper" && !hasResults;

  const submit = async () => {
    const created = await perform(
      () =>
        create.mutateAsync({ run_id: runId, kind, language, review, ...(title.trim() ? { title: title.trim() } : {}) }),
      "Writing started.",
    );
    if (created) onStarted(created);
  };

  return (
    <form
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-col gap-0.5">
        <b className="font-semibold text-sm">Write from this run</b>
        <p className="text-muted-foreground text-xs">
          Turns the finished run into a cited document. Every claim is tied to evidence from the run.
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium text-xs">Kind</legend>
        <RadioGroup value={kind} onValueChange={(v) => setKind(v as WritingKind)} className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(KIND_LABEL) as WritingKind[]).map((k) => (
            <Label
              key={k}
              htmlFor={`writer-kind-${k}`}
              className="flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 font-normal text-sm"
            >
              <RadioGroupItem id={`writer-kind-${k}`} value={k} />
              {KIND_LABEL[k]}
            </Label>
          ))}
        </RadioGroup>
        {kind === "paper" && (
          <p className="text-muted-foreground text-xs">
            {hasResults
              ? "A full manuscript: introduction, related work, methods, results with figures, discussion and statements, from this run and its experiment results."
              : experiments.isPending
                ? "Checking this run's experiment results…"
                : "A paper needs a completed experiment or uploaded results on this run. Run an experiment or upload results in Experiments first."}
          </p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium text-xs">Language</legend>
        <RadioGroup
          value={language}
          onValueChange={(v) => setLanguage(v as WritingLanguage)}
          className="grid gap-2 sm:grid-cols-2"
        >
          {LANGUAGES.map((l) => (
            <Label
              key={l.value}
              htmlFor={`writer-lang-${l.value}`}
              className="flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 font-normal text-sm"
            >
              <RadioGroupItem id={`writer-lang-${l.value}`} value={l.value} />
              {l.label}
            </Label>
          ))}
        </RadioGroup>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="writer-title" className="text-xs">
          Title <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id="writer-title"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Taken from the outline when left empty"
        />
      </div>

      <div className="flex items-start gap-3">
        <Switch id="writer-review" checked={review} onCheckedChange={setReview} className="mt-0.5" />
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="writer-review" className="text-sm">
            Model review and revision
          </Label>
          <p className="text-muted-foreground text-xs">
            A model reviews each section against its quotes, then revises the draft. Slower and uses more tokens.
          </p>
        </div>
      </div>

      <LlmKeyNotice choice={llm} />
      {ready && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <LlmChoiceLine choice={llm} />
          <Link href="/settings" className="text-muted-foreground underline underline-offset-4">
            Change in Language model settings
          </Link>
        </p>
      )}

      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!ready || blocked || create.isPending}>
          {create.isPending ? "Starting…" : "Start writing"}
        </Button>
      </div>
    </form>
  );
}
