"use client";

import { useState } from "react";

import { Download, FlaskConical, Upload } from "lucide-react";
import { toast } from "sonner";

import { ManagementStatusBadge } from "@/components/management-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import { requestDownload, runPath } from "@/lib/api/request";
import { fetchExperiments } from "@/lib/api/services/fetch-experiments";
import { type RunItem, RunStatus, runLabel, runTitle } from "@/lib/api/services/fetch-runs";

import { saveProjectFile } from "./project-file-download";
import { ExperimentResultChip, MISSING, runDate } from "./stage-runs";

/** Where a stage-2 run's numbers come from: a simulation on the platform, or results uploaded from outside. */
export function RunOriginBadge({ run }: { run: RunItem }) {
  return run.kind === "external" ? (
    <Badge variant="outline">
      <Upload aria-hidden="true" />
      Uploaded
    </Badge>
  ) : (
    <Badge variant="secondary">
      <FlaskConical aria-hidden="true" />
      Simulated
    </Badge>
  );
}

const RESULT_FILES = [
  { path: "stage-12/result.md", label: "Result" },
  { path: "stage-12/result.json", label: "result.json" },
  { path: "stage-12/evidence_pack.json", label: "Evidence pack" },
] as const;

/** Downloads one file of a run, with the account's token. */
function FileLink({
  projectId,
  runId,
  path,
  label,
}: {
  projectId: string;
  runId: string;
  path: string;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const download = async () => {
    setBusy(true);
    try {
      saveProjectFile(await requestDownload(`${runPath(projectId, runId)}/artifacts/${path}`), name);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to download the file. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto gap-1 px-0 text-xs"
      disabled={busy}
      title={label}
      aria-label={`Download ${label === name ? name : `${label} (${name})`}`}
      onClick={() => void download()}
    >
      <Download aria-hidden="true" className="size-3" />
      <span className="max-w-56 truncate">{label}</span>
    </Button>
  );
}

/**
 * Results uploaded for one hypothesis, as a row of the experiment runs list: its verdict and links to the files the
 * platform wrote from the upload, the uploaded figures included. Nothing runs, so there is no workspace to open.
 */
export function ExternalRunRow({ projectId, run }: { projectId: string; run: RunItem }) {
  const completed = run.status === RunStatus.Completed;
  const figures = useApiQuery(
    [...projectKeys.artifacts(projectId, run.id), "uploaded-figures"],
    (signal) => fetchExperiments.uploadedFigures(projectId, run.id, signal),
    { enabled: completed, staleTime: Number.POSITIVE_INFINITY, silentErrorCodes: MISSING },
  );
  return (
    <div className="grid w-full grid-cols-[88px_auto_minmax(0,1fr)_auto_16px] items-start gap-4 px-4.5 py-3.5 text-sm max-md:grid-cols-[auto_auto_1fr]">
      <span className="pt-0.5 font-mono font-semibold text-xs">{run.label ?? runLabel(run.id)}</span>
      <ManagementStatusBadge status={run.status} />
      <span className="flex min-w-0 flex-col gap-1 max-md:col-span-3 max-md:row-start-2">
        <b className="truncate font-medium">
          {run.hypothesis_id ? `${run.hypothesis_id} · ` : ""}
          {runTitle(run) ? runTitle(run) : "Uploaded results"}
        </b>
        <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <RunOriginBadge run={run} />
          {run.parent_run_id && <span>from {runLabel(run.parent_run_id)}</span>}
          <ExperimentResultChip projectId={projectId} run={run} />
        </span>
        {completed && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {RESULT_FILES.map((file) => (
              <FileLink key={file.path} projectId={projectId} runId={run.id} path={file.path} label={file.label} />
            ))}
            {(figures.data ?? []).map((figure) => (
              <FileLink
                key={figure.file}
                projectId={projectId}
                runId={run.id}
                path={figure.file}
                label={figure.caption ? `${figure.id}: ${figure.caption}` : figure.id}
              />
            ))}
          </span>
        )}
      </span>
      <span className="whitespace-nowrap pt-0.5 text-muted-foreground text-xs max-md:justify-self-end">
        {runDate(run.created_at)}
      </span>
      <span aria-hidden="true" className="max-md:hidden" />
    </div>
  );
}
