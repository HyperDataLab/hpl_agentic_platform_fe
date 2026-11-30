"use client";

import { useState } from "react";

import dynamic from "next/dynamic";

import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/hooks/use-api";
import { writingKeys } from "@/lib/api/query-keys";
import { downloadWritingFile, writingFile } from "@/lib/api/services/fetch-writings";
import type { WritingFile } from "@/lib/api/services/writer-types";

import { saveProjectFile } from "../../project-file-download";
import { perform } from "../../workspace-ui";
import { ModelNote, StateNote } from "./writer-bits";
import { DOWNLOADS } from "./writer-helpers";

const ArtifactMarkdown = dynamic(() => import("../../artifact-markdown"), {
  loading: () => <p className="text-muted-foreground text-sm">Loading…</p>,
});

function DownloadButton({ projectId, writingId, name }: { projectId: string; writingId: string; name: WritingFile }) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await perform(async () => {
        const { blob, filename } = await downloadWritingFile(projectId, writingId, name);
        saveProjectFile({ blob, filename, contentType: blob.type }, name);
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" size="xs" disabled={busy} onClick={() => void save()}>
      <Download />
      {name}
    </Button>
  );
}

/** draft.md rendered, and the writing's output files to download. */
export function DraftView({ projectId, writingId, ready }: { projectId: string; writingId: string; ready: boolean }) {
  const draft = useApiQuery(
    writingKeys.draft(projectId, writingId),
    async (signal) => (await writingFile(projectId, writingId, "draft.md", signal)) as string,
    { enabled: ready },
  );
  return (
    <div className="flex flex-col gap-4">
      <ModelNote>
        Written by a model from the run's evidence. The audit and review are model judgement, not reviewed by a person.
      </ModelNote>
      {ready && (
        <div className="flex flex-wrap gap-2">
          {DOWNLOADS.map((name) => (
            <DownloadButton key={name} projectId={projectId} writingId={writingId} name={name} />
          ))}
        </div>
      )}
      {!ready && <p className="text-muted-foreground text-sm">The draft is ready once the writing completes.</p>}
      {ready && draft.error && !draft.data && (
        <StateNote onRetry={() => void draft.refetch()}>The draft could not be loaded.</StateNote>
      )}
      {ready && draft.isPending && !draft.error && <p className="text-muted-foreground text-sm">Loading draft…</p>}
      {draft.data !== undefined && <ArtifactMarkdown source={draft.data} truncated={false} />}
    </div>
  );
}
