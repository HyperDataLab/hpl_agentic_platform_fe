"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { useCreateWriting } from "@/hooks/use-writings";
import type { Writing, WritingKind, WritingLanguage } from "@/lib/api/services/writer-types";
import { getLlmSettings } from "@/lib/llm/settings";

import { perform } from "../../workspace-ui";
import { KIND_LABEL } from "./writer-helpers";

const LANGUAGES: { value: WritingLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "vi", label: "Vietnamese" },
];

/** Starts a writing from a completed run, with the model the app's Language model settings name. */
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
  // The settings live in this browser only, so they are read after the first render and again whenever the user
  // comes back to this tab (they may have just added a key in Settings). Only the model name and whether a key
  // exists are kept: the key itself is read when the request is made and never held by this component.
  const [llm, setLlm] = useState<{ model: string; hasKey: boolean } | null>(null);
  useEffect(() => {
    const read = () => {
      const settings = getLlmSettings();
      setLlm((current) =>
        current?.model === settings.model && current.hasKey === Boolean(settings.key)
          ? current
          : { model: settings.model, hasKey: Boolean(settings.key) },
      );
    };
    read();
    window.addEventListener("focus", read);
    window.addEventListener("storage", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      window.removeEventListener("storage", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  const ready = Boolean(llm?.hasKey);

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
        <RadioGroup value={kind} onValueChange={(v) => setKind(v as WritingKind)} className="grid gap-2 sm:grid-cols-2">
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

      {llm && !ready ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-3 text-sm">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p className="text-muted-foreground">
            Add your 9router key first.{" "}
            <Link href="/settings" className="font-medium text-foreground underline underline-offset-4">
              Open Language model settings
            </Link>
          </p>
        </div>
      ) : (
        llm && (
          <p className="text-muted-foreground text-xs">
            Model: <b className="font-medium text-foreground">{llm.model}</b>.{" "}
            <Link href="/settings" className="underline underline-offset-4">
              Change in Language model settings
            </Link>
          </p>
        )
      )}

      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!ready || create.isPending}>
          {create.isPending ? "Starting…" : "Start writing"}
        </Button>
      </div>
    </form>
  );
}
