"use client";

import { useState } from "react";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { writerConfigured } from "@/lib/api/config";

import { StartWritingForm } from "./start-writing-form";
import { WritingDetail } from "./writing-detail";
import { WritingList } from "./writing-list";

/** The Writer of a completed run: start a writing, see the run's writings, open one. */
export function WriterPanel({ projectId, runId }: { projectId: string; runId: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (!writerConfigured())
    return (
      <p role="status" className="rounded-xl border bg-card p-4 text-muted-foreground text-sm">
        Writer is not configured. The app was built without the address of the writer service.
      </p>
    );
  if (openId) return <WritingDetail projectId={projectId} writingId={openId} onBack={() => setOpenId(null)} />;
  return (
    <div className="flex flex-col gap-5">
      <StartWritingForm projectId={projectId} runId={runId} onStarted={(w) => setOpenId(w.writing_id)} />
      <section className="flex flex-col gap-2">
        <h3 className="font-semibold text-sm">Writings from this run</h3>
        <WritingList projectId={projectId} runId={runId} onOpen={setOpenId} />
      </section>
    </div>
  );
}

/** The Writer in a side sheet over the run workspace. */
export function WriterSheet({
  open,
  onOpenChange,
  projectId,
  runId,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  projectId: string;
  runId: string;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="border-b">
          <SheetTitle>Writer</SheetTitle>
          <SheetDescription>Turn this run into a cited proposal, literature review or paper.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {open && <WriterPanel projectId={projectId} runId={runId} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
