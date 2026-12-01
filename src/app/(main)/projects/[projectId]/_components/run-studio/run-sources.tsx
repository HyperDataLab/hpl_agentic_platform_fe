"use client";

import { useEffect, useId, useState } from "react";

import Link from "next/link";

import { useQueries, useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { z } from "zod";

import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field";
import { getPaperLabUrl } from "@/lib/api/config";
import { authHeaders } from "@/lib/api/request";
import type { RunSources } from "@/lib/api/services/fetch-runs";
import { getLlmSettings } from "@/lib/llm/settings";

const corporaSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string().optional(),
    kind: z.string().optional(),
    updatedAt: z.string().optional(),
  }),
);
export type Corpus = z.infer<typeof corporaSchema>[number];

/** The lab's corpora in PaperLab's PDF worker, signed in with the same lab account. */
async function fetchCorpora(signal: AbortSignal): Promise<Corpus[]> {
  const response = await fetch(`${getPaperLabUrl()}/corpora`, { headers: await authHeaders(), signal });
  if (!response.ok) throw new Error(`PaperLab answered ${response.status}.`);
  return corporaSchema.parse(await response.json());
}

/** A corpus stored before PaperLab kept titles in the listing: its own record has the title. */
async function fetchCorpusTitle(id: string, signal: AbortSignal): Promise<string | null> {
  const response = await fetch(`${getPaperLabUrl()}/corpora/${encodeURIComponent(id)}`, {
    headers: await authHeaders(),
    signal,
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { corpus?: { title?: unknown; name?: unknown } };
  const title = body.corpus?.title ?? body.corpus?.name;
  return typeof title === "string" && title.trim() ? title.trim() : null;
}

/** The ids a selection holds, `corpus_id` first. */
export function selectedCorpora(value: RunSources): string[] {
  return [...new Set([...(value.corpus_id ? [value.corpus_id] : []), ...(value.corpus_ids ?? [])])];
}

/** A selection of corpora as the sources carry it: the first as `corpus_id`, all of them as `corpus_ids`. */
export function withCorpora(value: RunSources, ids: string[]): RunSources {
  const { corpus_id: _, corpus_ids: __, ...rest } = value;
  return ids.length ? { ...rest, corpus_id: ids[0], corpus_ids: ids } : rest;
}
const TOGGLES: { key: "lab_kg" | "sciatlas" | "fulltext"; label: string; line: string }[] = [
  { key: "lab_kg", label: "Lab knowledge graph", line: "Papers the lab has already read and linked." },
  { key: "sciatlas", label: "SciAtlas", line: "A second search over SciAtlas, next to OpenAlex." },
  {
    key: "fulltext",
    label: "Full texts",
    line: "Read stored PDFs (PaperFetchHub) instead of abstracts only. On when a corpus is picked.",
  },
];

function corpusHint(corpora: { isPending: boolean; isError: boolean; data?: Corpus[] }) {
  if (corpora.isPending) return "Loading the lab's corpora…";
  if (corpora.isError) return "Unable to load PaperLab's corpora. The run can still start without one.";
  return corpora.data?.length
    ? "Pick any number. Their papers join the shortlist as anchors and are read in full text. Finding papers is OpenAlex, Semantic Scholar and arXiv's job."
    : "PaperLab has no corpora yet.";
}

/** What a run reads from: none of the extras until the person picks them. */
export function useRunSources() {
  return useState<RunSources>({});
}

/** The lab's PaperLab corpora as a checklist, by title. */
function CorpusPicker({ id, value, onChange }: { id: string; value: RunSources; onChange(value: RunSources): void }) {
  const corpora = useQuery({ queryKey: ["paperlab", "corpora"], queryFn: ({ signal }) => fetchCorpora(signal) });
  const untitled = (corpora.data ?? []).filter((corpus) => !corpus.title?.trim());
  const titles = useQueries({
    queries: untitled.map((corpus) => ({
      queryKey: ["paperlab", "corpus-title", corpus.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchCorpusTitle(corpus.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
      retry: false,
    })),
  });
  const looked = new Map(untitled.map((corpus, i) => [corpus.id, titles[i]] as const));
  const name = (corpus: Corpus) => {
    if (corpus.title?.trim()) return corpus.title.trim();
    const found = looked.get(corpus.id);
    if (found?.data) return found.data;
    return found?.isPending ? "Loading name…" : `Untitled corpus · ${corpus.id.slice(0, 8)}`;
  };
  const chosen = selectedCorpora(value);
  const toggle = (corpusId: string, on: boolean) =>
    onChange(withCorpora(value, on ? [...chosen, corpusId] : chosen.filter((c) => c !== corpusId)));
  const list = [...(corpora.data ?? [])].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return (
    <Field>
      <div className="flex items-baseline justify-between gap-2">
        <FieldLabel id={`${id}-label`}>PaperLab corpora</FieldLabel>
        {chosen.length > 0 && (
          <button
            type="button"
            onClick={() => onChange(withCorpora(value, []))}
            className="text-muted-foreground text-xs underline-offset-4 hover:underline"
          >
            {chosen.length} picked · clear
          </button>
        )}
      </div>
      {list.length > 0 && (
        <fieldset
          aria-labelledby={`${id}-label`}
          className="flex max-h-48 flex-col overflow-y-auto rounded-lg border bg-background p-1"
        >
          {list.map((corpus) => (
            <label
              key={corpus.id}
              htmlFor={`${id}-${corpus.id}`}
              title={corpus.id}
              className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60"
            >
              <Checkbox
                id={`${id}-${corpus.id}`}
                checked={chosen.includes(corpus.id)}
                onCheckedChange={(checked) => toggle(corpus.id, checked === true)}
              />
              <span className="min-w-0 flex-1 truncate">{name(corpus)}</span>
              {corpus.kind && <span className="shrink-0 text-muted-foreground text-xs">{corpus.kind}</span>}
            </label>
          ))}
        </fieldset>
      )}
      <FieldDescription>{corpusHint(corpora)}</FieldDescription>
    </Field>
  );
}

/** What the run reads beyond the open literature search (OpenAlex, Semantic Scholar, arXiv). */
export function SourcesInput({ value, onChange }: { value: RunSources; onChange(value: RunSources): void }) {
  const id = useId();
  const set = (patch: Partial<RunSources>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <CorpusPicker id={`${id}-corpus`} value={value} onChange={onChange} />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-medium text-sm">Other sources</legend>
        {TOGGLES.map((toggle) => (
          <Field key={toggle.key} orientation="horizontal">
            <Checkbox
              id={`${id}-${toggle.key}`}
              checked={Boolean(value[toggle.key])}
              onCheckedChange={(checked) => set({ [toggle.key]: checked === true })}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-${toggle.key}`}>{toggle.label}</FieldLabel>
              <FieldDescription>{toggle.line}</FieldDescription>
            </FieldContent>
          </Field>
        ))}
      </fieldset>
    </div>
  );
}

/** A start needs the 9router key from Settings: says so before the person types a topic for nothing. */
export function LlmKeyNotice() {
  const [missing, setMissing] = useState(false);
  useEffect(() => setMissing(!getLlmSettings().key), []);
  if (!missing) return null;
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-3 text-sm">
      <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="flex flex-col gap-0.5">
        <FieldTitle>Add your 9router key first</FieldTitle>
        <p className="text-muted-foreground">
          Runs use the key saved in this browser.{" "}
          <Link href="/settings" className="font-medium text-foreground underline underline-offset-4">
            Open Settings
          </Link>
        </p>
      </div>
    </div>
  );
}
