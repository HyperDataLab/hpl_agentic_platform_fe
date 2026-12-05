import { z } from "zod";

import { LLM_ROLES, type RoleModels } from "@/lib/llm/settings";
import { ApiError } from "@/types/api";

import apiService from "../core";

const PATH = "/settings/llm";

const roleModelsSchema = z
  .record(z.string(), z.unknown())
  .nullable()
  .catch(null)
  .transform((roles) => {
    const out: RoleModels = {};
    for (const role of LLM_ROLES) {
      const model = roles?.[role];
      if (typeof model === "string" && model.trim()) out[role] = model.trim();
    }
    return out;
  });

const sharedSchema = z.object({
  configured: z.boolean(),
  enabled: z.boolean().catch(false),
  base_url: z.string().nullable().catch(null),
  model: z.string().nullable().catch(null),
  role_models: roleModelsSchema,
  /** The key never comes back, only its last characters, like "…abcd". */
  key_hint: z.string().nullable().catch(null),
  updated_by: z.string().nullable().catch(null),
  updated_at: z.string().nullable().catch(null),
});

const testSchema = z.object({
  ok: z.boolean(),
  model: z.string().catch(""),
  error: z.string().optional().catch(undefined),
});

/** The lab's shared 9router, kept by the i2h-worker (`/v1/settings/llm`). Its key never reaches the browser. */
export type SharedLlm = z.infer<typeof sharedSchema>;
export type SharedLlmTest = z.infer<typeof testSchema>;

/**
 * What saving the shared setting sends. `api_key` left out keeps the saved key; it is needed only when none is saved.
 * `role_models` is always sent, so an agent's model cleared in the form is cleared on the server too.
 */
export interface SharedLlmInput {
  base_url: string;
  model: string;
  role_models: RoleModels;
  api_key?: string;
  enabled?: boolean;
}

function parse<T>(schema: z.ZodType<T>, body: unknown, status: number): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(status, "BAD_RESPONSE", "The server answered in an unexpected shape.");
  return parsed.data;
}

/** The lab-wide 9router every run uses when the person has no key of their own. */
export const fetchSharedLlm = {
  get: async (signal?: AbortSignal): Promise<SharedLlm> => {
    const response = await apiService.get<unknown>(PATH, undefined, { signal });
    return parse(sharedSchema, response.data, response.status);
  },
  save: async (input: SharedLlmInput): Promise<SharedLlm> => {
    const response = await apiService.put<unknown>(PATH, input);
    return parse(sharedSchema, response.data, response.status);
  },
  remove: async (): Promise<void> => {
    await apiService.delete<unknown>(PATH);
  },
  /** Calls the model once. With no input it tests what is saved; with the form's values, those (a missing key: the saved one). */
  test: async (input: Partial<SharedLlmInput> = {}): Promise<SharedLlmTest> => {
    const response = await apiService.post<unknown>(`${PATH}/test`, input);
    return parse(testSchema, response.data, response.status);
  },
};
