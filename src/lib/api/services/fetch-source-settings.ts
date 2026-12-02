import { z } from "zod";

import { ApiError } from "@/types/api";

import apiService from "../core";

/** The literature sources the engine searches. The Worker may add more; unknown ids still parse. */
export type KnownSourceId = "openalex" | "semantic_scholar" | "crossref" | "arxiv";
export type SourceField = "api_key" | "email";

const accountSchema = z.object({
  id: z.string(),
  label: z.string().catch(""),
  email: z.string().catch(""),
  /** The key never comes back, only its last characters, like "••••ab12". */
  key_hint: z.string().catch(""),
  has_key: z.boolean().catch(false),
  enabled: z.boolean().catch(true),
  position: z.number().catch(0),
  updated_at: z.string().catch(""),
  updated_by: z.string().catch(""),
});

const sourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  // A field this app does not know yet is left out rather than failing the whole list.
  fields: z.array(z.string()).transform((fields) => fields.filter((field): field is SourceField => isField(field))),
  key_url: z.string().catch(""),
  help: z.string().catch(""),
  accounts: z.array(accountSchema).catch([]),
});

const listSchema = z.object({ sources: z.array(sourceSchema) });

export type SourceAccount = z.infer<typeof accountSchema>;
export type LiteratureSource = z.infer<typeof sourceSchema>;

function isField(field: string): field is SourceField {
  return field === "api_key" || field === "email";
}

/**
 * What adding or changing an account sends. Every field is optional. On a change, `api_key` left out keeps the saved
 * key and `""` clears it.
 */
export interface SourceAccountInput {
  label?: string;
  email?: string;
  api_key?: string;
  enabled?: boolean;
}

function parse<T>(schema: z.ZodType<T>, body: unknown, status: number): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(status, "BAD_RESPONSE", "The server answered in an unexpected shape.");
  return parsed.data;
}

const accountsPath = (source: string) => `/settings/sources/${encodeURIComponent(source)}/accounts`;
const accountPath = (source: string, accountId: string) => `${accountsPath(source)}/${encodeURIComponent(accountId)}`;

/** The keys and emails each literature source uses, kept by the i2h-worker (`/v1/settings/sources`). */
export const fetchSourceSettings = {
  /** Every source, its accounts in the order the engine tries them. */
  list: async (signal?: AbortSignal): Promise<LiteratureSource[]> => {
    const response = await apiService.get<unknown>("/settings/sources", undefined, { signal });
    const { sources } = parse(listSchema, response.data, response.status);
    return sources.map((source) => ({
      ...source,
      accounts: [...source.accounts].sort((a, b) => a.position - b.position),
    }));
  },
  createAccount: async (source: string, input: SourceAccountInput): Promise<SourceAccount> => {
    const response = await apiService.post<unknown>(accountsPath(source), input);
    return parse(accountSchema, response.data, response.status);
  },
  updateAccount: async (source: string, accountId: string, input: SourceAccountInput): Promise<SourceAccount> => {
    const response = await apiService.patch<unknown>(accountPath(source, accountId), input);
    return parse(accountSchema, response.data, response.status);
  },
  deleteAccount: async (source: string, accountId: string): Promise<void> => {
    await apiService.delete<unknown>(accountPath(source, accountId));
  },
};
