"use client";

import { sourceSettingsKeys } from "@/lib/api/query-keys";
import { fetchSourceSettings, type SourceAccountInput } from "@/lib/api/services/fetch-source-settings";

import { useApiMutation, useApiQuery } from "./use-api";

/** The literature sources and their accounts, from `GET /v1/settings/sources`. */
export function useSourceSettingsQuery() {
  return useApiQuery(sourceSettingsKeys.all, (signal) => fetchSourceSettings.list(signal));
}

export function useCreateSourceAccount(source: string) {
  return useApiMutation(
    (input: SourceAccountInput) => fetchSourceSettings.createAccount(source, input),
    [sourceSettingsKeys.all],
  );
}

export function useUpdateSourceAccount(source: string) {
  return useApiMutation(
    ({ accountId, input }: { accountId: string; input: SourceAccountInput }) =>
      fetchSourceSettings.updateAccount(source, accountId, input),
    [sourceSettingsKeys.all],
  );
}

export function useDeleteSourceAccount(source: string) {
  return useApiMutation(
    (accountId: string) => fetchSourceSettings.deleteAccount(source, accountId),
    [sourceSettingsKeys.all],
  );
}
