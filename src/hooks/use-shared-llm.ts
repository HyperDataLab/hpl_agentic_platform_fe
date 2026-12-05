"use client";

import { useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";

import { sharedLlmKeys } from "@/lib/api/query-keys";
import { fetchSharedLlm, type SharedLlmInput } from "@/lib/api/services/fetch-shared-llm";
import { getLlmSettings, type LlmSource, llmSource } from "@/lib/llm/settings";

import { shouldRetryApiQuery, useApiMutation, useApiQuery } from "./use-api";

/** The lab's shared 9router, from `GET /v1/settings/llm`. */
export function useSharedLlmQuery() {
  return useApiQuery(sharedLlmKeys.all, (signal) => fetchSharedLlm.get(signal));
}

export function useSaveSharedLlm() {
  return useApiMutation((input: SharedLlmInput) => fetchSharedLlm.save(input), [sharedLlmKeys.all]);
}

export function useDeleteSharedLlm() {
  return useApiMutation(() => fetchSharedLlm.remove(), [sharedLlmKeys.all]);
}

export function useTestSharedLlm() {
  return useApiMutation((input: Partial<SharedLlmInput>) => fetchSharedLlm.test(input));
}

/** What this browser holds: the personal model name and whether a key is saved, never the key itself. */
function usePersonalLlm() {
  const [personal, setPersonal] = useState<{ model: string; hasKey: boolean } | null>(null);
  // localStorage is read after hydration, and again when the person comes back (they may have just saved a key).
  useEffect(() => {
    const read = () => {
      const settings = getLlmSettings();
      const hasKey = Boolean(settings.key);
      setPersonal((current) =>
        current?.model === settings.model && current.hasKey === hasKey ? current : { model: settings.model, hasKey },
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
  return personal;
}

export interface LlmChoice {
  /** `null` while it is not known yet: nothing should be shown or blocked then. */
  source: LlmSource | null;
  /** The default model the run will use, when known. */
  model: string | null;
}

/**
 * Which language model a run started here will use: the person's own key wins, else the lab's shared 9router when it
 * is saved and on. The shared setting is read quietly: a failure only means it can't be counted on.
 */
export function useLlmChoice(): LlmChoice {
  const personal = usePersonalLlm();
  const shared = useQuery({
    queryKey: sharedLlmKeys.all,
    queryFn: ({ signal }) => fetchSharedLlm.get(signal),
    retry: shouldRetryApiQuery,
    staleTime: 60_000,
    enabled: typeof window !== "undefined" && personal !== null && !personal.hasKey,
  });
  if (!personal) return { source: null, model: null };
  if (personal.hasKey) return { source: "personal", model: personal.model };
  if (shared.isPending) return { source: null, model: null };
  const source = llmSource(false, shared.data);
  return { source, model: source === "shared" ? (shared.data?.model ?? null) : null };
}
