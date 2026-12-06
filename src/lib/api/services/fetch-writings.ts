import { z } from "zod";

import { toLlmPayload } from "@/lib/llm/settings";
import { ApiError } from "@/types/api";

import { getWriterUrl } from "../config";
import { authHeaders } from "../request";
import {
  type CreateWritingRequest,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  QUALITY_CHECKS,
  type QualityReport,
  REVIEW_STATUSES,
  type RemovedSentence,
  type ReviewIssue,
  WRITING_KINDS,
  WRITING_LANGUAGES,
  WRITING_STAGES,
  WRITING_STATUSES,
  type Writing,
  type WritingDetail,
  type WritingEvent,
  type WritingFile,
} from "./writer-types";

// An enum the Worker may grow must not crash the app: an unknown value falls back to a neutral one.
// A writing of an unknown status reads as failed (not running, so nothing polls it).
const status = z.enum(WRITING_STATUSES).catch("failed");
const stage = z.enum(WRITING_STAGES).catch("SNAPSHOT");
const kind = z.enum(WRITING_KINDS).catch("research_proposal");
const language = z.enum(WRITING_LANGUAGES).catch("en");
const reviewStatus = z.enum(REVIEW_STATUSES).catch("pending");
const severity = z.enum(ISSUE_SEVERITIES).catch("minor");
const category = z.enum(ISSUE_CATEGORIES).catch("clarity");
const issueStatus = z.enum(ISSUE_STATUSES).catch("open");
const qualityCheck = z.enum(QUALITY_CHECKS).catch("consistency");

const writingSchema = z
  .object({
    writing_id: z.string(),
    project_id: z.string(),
    run_id: z.string(),
    kind,
    language,
    title: z.string(),
    status,
    stage,
    message: z.string().nullable().optional().default(null),
    error_code: z.string().nullable().optional().default(null),
    model: z.string().optional().default(""),
    review: z.number().optional().default(1),
    input_tokens: z.number().optional().default(0),
    output_tokens: z.number().optional().default(0),
    created_by: z.string().optional().default(""),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .passthrough();

const sectionSchema = z
  .object({
    key: z.string(),
    title: z.string(),
    status: z.string(),
    attempts: z.number().optional().default(0),
    warnings: z.array(z.string()).optional().default([]),
    review_status: reviewStatus.optional().default("pending"),
    review_note: z.string().nullable().optional().default(null),
  })
  .passthrough();

const detailSchema = writingSchema.extend({
  sections: z.array(sectionSchema).optional().default([]),
  sections_planned: z.number().optional().default(0),
  inputs: z
    .array(z.object({ path: z.string(), sha256: z.string(), size_bytes: z.number() }).passthrough())
    .optional()
    .default([]),
});

const eventSchema = z
  .object({
    seq: z.number(),
    ts: z.string(),
    type: z.string(),
    stage: z.string().nullable().optional().default(null),
    payload: z.record(z.string(), z.unknown()).nullable().optional().default({}),
  })
  .passthrough();

const issueSchema = z
  .object({
    section_key: z.string(),
    issue_id: z.string(),
    severity,
    category,
    quote: z.string().optional().default(""),
    issue: z.string(),
    suggestion: z.string().optional().default(""),
    status: issueStatus,
    response: z.string().nullable().optional().default(null),
  })
  .passthrough();

const findingSchema = z
  .object({
    check: qualityCheck,
    severity: z.enum(["info", "warning"]).catch("info"),
    message: z.string().optional().default(""),
    quote: z.string().optional().default(""),
    start: z.number().optional().default(0),
    end: z.number().optional().default(0),
  })
  .passthrough();

/** output/quality.json; `null` when the Worker wrote no report. */
const qualitySchema = z
  .object({
    assessment: z.string().optional().default(""),
    language: z.string().optional().default(""),
    sections: z
      .array(
        z
          .object({
            key: z.string(),
            words: z.number().optional().default(0),
            sentences: z.number().optional().default(0),
            mean_sentence_words: z.number().optional().default(0),
            flesch_reading_ease: z.number().nullable().optional().default(null),
            boosters: z.number().optional().default(0),
            hedges: z.number().optional().default(0),
            findings: z.array(findingSchema).optional().default([]),
          })
          .passthrough(),
      )
      .optional()
      .default([]),
    counts: z.record(z.string(), z.number()).optional().default({}),
  })
  .passthrough()
  .nullable();

const listSchema = z.object({ writings: z.array(writingSchema) }).passthrough();
const eventsSchema = z.object({ events: z.array(eventSchema), last_seq: z.number() }).passthrough();
const removedSchema = z.object({
  section_key: z.string().nullable().catch(null),
  stage: z.string().nullable().catch(null),
  note: z.string(),
});
const issuesSchema = z
  .object({ issues: z.array(issueSchema), removed: z.array(removedSchema).catch([]).default([]) })
  .passthrough();

/**
 * The `llm` of a writer call: the person's own model settings without the run's role models. `undefined` without a
 * personal key: the writer then uses the lab's shared 9router.
 */
export function writerLlm(): CreateWritingRequest["llm"] {
  const llm = toLlmPayload();
  if (!llm) return undefined;
  const { base_url, api_key, model } = llm;
  return { base_url, api_key, model };
}

const base = (projectId: string) => {
  const url = getWriterUrl();
  if (!url) throw new ApiError(0, "WRITER_NOT_CONFIGURED", "Writer is not configured.");
  return `${url}/v1/projects/${encodeURIComponent(projectId)}/writings`;
};
const one = (projectId: string, writingId: string) => `${base(projectId)}/${encodeURIComponent(writingId)}`;

/** Maps the writer's `{error, message}` to the app's ApiError, as core.ts does for the i2h-worker. */
async function failure(response: Response): Promise<ApiError> {
  let body: { error?: unknown; message?: unknown } | null = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const text = typeof body?.error === "string" ? body.error : null;
  const code = text && /^[A-Za-z][A-Za-z0-9_]*$/.test(text) ? text.toUpperCase() : null;
  const fallback: Record<number, string> = {
    400: "VALIDATION_ERROR",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    409: "CONFLICT",
    429: "RATE_LIMITED",
  };
  const retry = Number(response.headers.get("retry-after"));
  if (response.status === 401 && typeof window !== "undefined") window.dispatchEvent(new Event("auth:expired"));
  return new ApiError(
    response.status,
    code ?? fallback[response.status] ?? "HTTP_ERROR",
    (typeof body?.message === "string" && body.message.trim()) ||
      (text?.trim() ?? "") ||
      "The writer encountered an error. Please try again.",
    [],
    response.headers.get("x-request-id"),
    Number.isFinite(retry) && response.headers.has("retry-after") ? Math.max(0, Math.ceil(retry)) : null,
  );
}

async function send(
  url: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...(await authHeaders()) };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Unable to connect to the server. Please try again.");
  }
  if (!response.ok) throw await failure(response);
  return response;
}

async function json<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new ApiError(response.status, "BAD_RESPONSE", "The writer answered in an unexpected shape.");
  return parsed.data;
}

/** The project's writings, newest first; `runId` keeps the writings of that run (the Worker filters before its limit). */
export async function listWritings(
  projectId: string,
  limit?: number,
  signal?: AbortSignal,
  runId?: string,
): Promise<Writing[]> {
  const params = new URLSearchParams();
  if (limit) params.set("limit", String(limit));
  if (runId) params.set("run_id", runId);
  const query = params.size ? `?${params}` : "";
  const body = await json(await send(`${base(projectId)}${query}`, { signal }), listSchema);
  return body.writings as unknown as Writing[];
}

export async function createWriting(projectId: string, { llm, ...rest }: CreateWritingRequest): Promise<Writing> {
  const body = llm ? { ...rest, llm } : rest;
  return (await json(await send(base(projectId), { method: "POST", body }), writingSchema)) as unknown as Writing;
}

export async function getWriting(projectId: string, writingId: string, signal?: AbortSignal): Promise<WritingDetail> {
  const response = await send(one(projectId, writingId), { signal });
  return (await json(response, detailSchema)) as unknown as WritingDetail;
}

export async function writingEvents(
  projectId: string,
  writingId: string,
  after = 0,
  signal?: AbortSignal,
): Promise<{ events: WritingEvent[]; last_seq: number }> {
  const response = await send(`${one(projectId, writingId)}/events?after=${after}`, { signal });
  return (await json(response, eventsSchema)) as unknown as { events: WritingEvent[]; last_seq: number };
}

export async function writingIssues(
  projectId: string,
  writingId: string,
  signal?: AbortSignal,
): Promise<{ issues: ReviewIssue[]; removed: RemovedSentence[] }> {
  const response = await send(`${one(projectId, writingId)}/issues`, { signal });
  return (await json(response, issuesSchema)) as unknown as { issues: ReviewIssue[]; removed: RemovedSentence[] };
}

const fileUrl = (projectId: string, writingId: string, name: WritingFile) =>
  `${one(projectId, writingId)}/files/${encodeURIComponent(name)}`;

/** A file of the writing: text for `.md` and `.bib`, parsed JSON for `.json`. */
export async function writingFile(projectId: string, writingId: string, name: WritingFile, signal?: AbortSignal) {
  const response = await send(fileUrl(projectId, writingId, name), { signal });
  if (!name.endsWith(".json")) return response.text();
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new ApiError(response.status, "BAD_RESPONSE", `${name} is not valid JSON.`);
  }
}

/** The file as a Blob with the name to save it under. */
export async function downloadWritingFile(
  projectId: string,
  writingId: string,
  name: WritingFile,
): Promise<{ blob: Blob; filename: string }> {
  const response = await send(fileUrl(projectId, writingId, name));
  return { blob: await response.blob(), filename: name };
}

export async function resumeWriting(projectId: string, writingId: string, llm = writerLlm()): Promise<unknown> {
  return (await send(`${one(projectId, writingId)}/resume`, { method: "POST", body: llm ? { llm } : {} }))
    .json()
    .catch(() => null);
}

export async function cancelWriting(projectId: string, writingId: string): Promise<unknown> {
  return (await send(`${one(projectId, writingId)}/cancel`, { method: "POST" })).json().catch(() => null);
}

/** quality.json, as the writer's checks wrote it; null when it holds no report. */
export async function writingQuality(
  projectId: string,
  writingId: string,
  signal?: AbortSignal,
): Promise<QualityReport | null> {
  const parsed = qualitySchema.safeParse(await writingFile(projectId, writingId, "quality.json", signal));
  if (!parsed.success) throw new ApiError(200, "BAD_RESPONSE", "quality.json is not in the expected shape.");
  return parsed.data as unknown as QualityReport | null;
}
