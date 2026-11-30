/**
 * The ElevenLabs voice each speaker of a step explanation uses in this browser: the narrator and each agent, by
 * voice id or by a voice name in the lab's ElevenLabs account. Empty means the worker's default
 * (`NARRATOR_VOICE`, `AGENT_VOICES` in its wrangler.toml).
 */
export type NarrationVoices = Record<string, string>;

export const VOICES_KEY = "i2h.narration.voices";

export function getNarrationVoices(): NarrationVoices {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(VOICES_KEY) || "{}");
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => typeof v === "string" && v.trim()),
    ) as NarrationVoices;
  } catch {
    return {};
  }
}

export function saveNarrationVoices(voices: NarrationVoices): void {
  const clean = Object.fromEntries(
    Object.entries(voices)
      .map(([k, v]) => [k, v.trim()])
      .filter(([, v]) => v),
  );
  window.localStorage.setItem(VOICES_KEY, JSON.stringify(clean));
}
