"use client";

import Link from "next/link";

import { cn } from "cn";
import { Cpu, KeyRound } from "lucide-react";
import { toast } from "sonner";

import { FieldTitle } from "@/components/ui/field";
import type { LlmChoice } from "@/hooks/use-shared-llm";
import { NO_LLM_MESSAGE } from "@/lib/llm/settings";

/** Stops a start that has no language model to use, saying where to set one up. Lets it through while unknown. */
export function refuseWithoutLlm(choice: LlmChoice): boolean {
  if (choice.source !== "none") return false;
  toast.error(NO_LLM_MESSAGE);
  return true;
}

/** A start needs a language model: says so before the person types a topic for nothing. */
export function LlmKeyNotice({ choice }: { readonly choice: LlmChoice }) {
  if (choice.source !== "none") return null;
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-3 text-sm">
      <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="flex flex-col gap-0.5">
        <FieldTitle>Add a 9router key first</FieldTitle>
        <p className="text-muted-foreground">
          Runs need a language model: save your own key, or set up the lab's shared 9router for everyone.{" "}
          <Link href="/settings" className="font-medium text-foreground underline underline-offset-4">
            Open Settings → Language model
          </Link>
        </p>
      </div>
    </div>
  );
}

/** One quiet line: whose 9router a start here will use. Nothing while that isn't known, or when there is none. */
export function LlmChoiceLine({ choice, className }: { readonly choice: LlmChoice; readonly className?: string }) {
  if (choice.source !== "personal" && choice.source !== "shared") return null;
  const whose = choice.source === "personal" ? "Uses your 9router key" : "Uses the lab's shared 9router";
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs", className)}>
      <Cpu className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {whose}
        {choice.model ? (
          <>
            {" · "}
            <span className="font-mono">{choice.model}</span>
          </>
        ) : null}
      </span>
    </span>
  );
}
