import type { LlmPayload } from "@/lib/llm/settings";
import type { StepDigest } from "@/lib/narration/digest";
import type { NarrationVoices } from "@/lib/narration/voices";

import { authorizedFetch, runPath } from "../request";

export type NarrationMode = "explain" | "dialogue";

export interface NarrationScript {
  script_key: string;
  stage_key: string;
  mode: NarrationMode;
  segments: { speaker: string; text: string }[];
  /** Numbers the model wrote that the step does not hold; the sentences with them were left out. */
  dropped_numbers: string[];
  cached: boolean;
  /** The worker can make audio (its ElevenLabs secret is set). */
  tts: boolean;
}

export class NarrationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "NarrationError";
  }
}

async function failure(response: Response): Promise<NarrationError> {
  const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
  return new NarrationError(body.error ?? "error", body.message ?? `The worker answered ${response.status}.`);
}

/**
 * The script of one step's explanation. The worker reuses one it already wrote for the same content, so `llm` is only
 * used the first time; send it only when the person pressed the button.
 */
export async function fetchNarrationScript(
  projectId: string,
  runId: string,
  body: { stage_key: string; mode: NarrationMode; digest: StepDigest; cast: string[]; llm?: LlmPayload },
): Promise<NarrationScript> {
  const response = await authorizedFetch(`${runPath(projectId, runId)}/narration`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await failure(response);
  return (await response.json()) as NarrationScript;
}

/** One segment as audio (made once by ElevenLabs, then served from the worker's cache). */
export async function fetchNarrationAudio(
  projectId: string,
  runId: string,
  scriptKey: string,
  index: number,
  voices: NarrationVoices,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await authorizedFetch(`${runPath(projectId, runId)}/narration/${scriptKey}/audio/${index}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voices }),
    signal,
  });
  if (!response.ok) throw await failure(response);
  return response.blob();
}
