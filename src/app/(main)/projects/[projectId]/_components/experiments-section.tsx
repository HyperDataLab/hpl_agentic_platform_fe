"use client";

import { useEffect } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { toast } from "sonner";

import { fetchRuns } from "@/lib/api/services/fetch-runs";
import { isActiveRun } from "@/lib/research-workspace";
import { useRunStudio } from "@/lib/run-stream/run-store";

import { RunStudio } from "./run-studio/run-studio";
import type { WorkspaceProps } from "./workspace-ui";

// Runs live on the backend; the workspace follows them through their events.
export function ExperimentsSection({ project, canWrite }: WorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedRun = searchParams.get("run");
  const attachRun = useRunStudio((s) => s.attachRun);
  const openWorkspace = useRunStudio((s) => s.openWorkspace);
  // `?run=` (from a notification or a link): the run opens in its workspace here.
  useEffect(() => {
    if (!selectedRun) return;
    let current = true;
    fetchRuns
      .getById(project.id, selectedRun)
      .then(({ data: run }) => {
        if (!current) return;
        // An experiment or external run opens here too, but never becomes the Research flow's run.
        attachRun(project.id, run, (run.kind ?? "research") === "research" && isActiveRun(run.status));
        openWorkspace(run.id);
        router.replace(`/projects/${encodeURIComponent(project.id)}/experiments`);
      })
      .catch((error: unknown) => {
        if (!current) return;
        toast.error(error instanceof Error ? error.message : "Unable to open the run. Please try again.");
        router.replace(`/projects/${encodeURIComponent(project.id)}/experiments`);
      });
    return () => {
      current = false;
    };
  }, [project.id, selectedRun, router, attachRun, openWorkspace]);
  if (selectedRun) return null;
  return <RunStudio projectId={project.id} canWrite={canWrite} />;
}
