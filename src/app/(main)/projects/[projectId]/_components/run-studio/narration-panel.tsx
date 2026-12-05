"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { FileText, Headphones, Pause, Play, Settings2, Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useProjectId } from "@/hooks/use-project-id";
import {
  fetchNarrationAudio,
  fetchNarrationScript,
  NarrationError,
  type NarrationMode,
  type NarrationScript,
} from "@/lib/api/services/fetch-narration";
import { explainNoLlm, getLlmSettings, toLlmPayload } from "@/lib/llm/settings";
import { stepCast, stepDigest } from "@/lib/narration/digest";
import { getNarrationVoices, type NarrationVoices, saveNarrationVoices } from "@/lib/narration/voices";
import type { AgentRole } from "@/lib/run-stream/contract";
import type { RunState } from "@/lib/run-stream/run-state";

import { AgentAvatar } from "./run-bits";
import { AGENTS } from "./run-meta";

const speakerName = (speaker: string) =>
  speaker === "narrator" ? "Narrator" : (AGENTS[speaker as AgentRole]?.name ?? speaker);

function showError(error: unknown, fallback: string) {
  toast.error(error instanceof Error && error.message ? error.message : fallback);
}

/** Voice per speaker (an ElevenLabs voice id or name), kept in this browser. */
function VoiceSettings({ speakers }: { speakers: string[] }) {
  const [voices, setVoices] = useState<NarrationVoices>({});
  return (
    <Popover onOpenChange={(open) => open && setVoices(getNarrationVoices())}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Narration voices">
          <Settings2 />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            saveNarrationVoices(voices);
            toast.success("Narration voices saved.");
          }}
        >
          <p className="text-muted-foreground text-xs">
            ElevenLabs voice id or voice name per speaker. Leave empty for the lab default.
          </p>
          {speakers.map((speaker) => (
            <div key={speaker} className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-2">
              <Label htmlFor={`voice-${speaker}`} className="truncate text-xs">
                {speakerName(speaker)}
              </Label>
              <Input
                id={`voice-${speaker}`}
                value={voices[speaker] ?? ""}
                placeholder={speaker === "narrator" ? "Jm5cgWlt6F9yZdt6v8PC" : "Default"}
                onChange={(event) => setVoices((v) => ({ ...v, [speaker]: event.target.value }))}
                className="h-7 text-xs"
              />
            </div>
          ))}
          <Button type="submit" size="sm" className="self-end">
            Save voices
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A Vietnamese explanation of one finished step, written from the step's own papers, scores and agent messages, in
 * two steps that each cost only when the person asks: "Xem giải thích" writes and shows the text (LLM only), and
 * "Nghe audio" turns audio on, which makes each line with ElevenLabs only when it is played. Scripts and audio made
 * before are reused from the worker's R2 cache.
 */
export function NarrationPanel({ state, stageKey }: { state: RunState; stageKey: string }) {
  const projectId = useProjectId();
  const stage = state.stages[stageKey];
  const [mode, setMode] = useState<NarrationMode>("explain");
  const [script, setScript] = useState<NarrationScript | null>(null);
  const [writing, setWriting] = useState(false);
  const [current, setCurrent] = useState<number | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [paused, setPaused] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const clips = useRef(new Map<number, Promise<string>>());
  const abort = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    abort.current?.abort();
    audio.current?.pause();
    for (const clip of clips.current.values()) clip.then(URL.revokeObjectURL, () => undefined);
    clips.current.clear();
    setCurrent(null);
    setPaused(false);
  }, []);

  // Another step or mode: what was playing belongs to the old one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the step or mode changes
  useEffect(() => {
    reset();
    setScript(null);
  }, [stageKey, mode, reset]);
  useEffect(() => reset, [reset]);

  if (!stage) return null;
  const done = stage.status === "done";
  const cast = stepCast(state, stageKey);

  const clip = (made: NarrationScript, index: number) => {
    let pending = clips.current.get(index);
    if (!pending) {
      pending = fetchNarrationAudio(
        projectId,
        state.runId,
        made.script_key,
        index,
        getNarrationVoices(),
        abort.current?.signal,
      ).then((blob) => URL.createObjectURL(blob));
      clips.current.set(index, pending);
      pending.catch(() => clips.current.delete(index));
    }
    return pending;
  };

  const play = async (made: NarrationScript, index: number) => {
    if (index >= made.segments.length) {
      setCurrent(null);
      return;
    }
    setCurrent(index);
    setLoadingAudio(true);
    try {
      const url = await clip(made, index);
      const player = audio.current ?? new Audio();
      audio.current = player;
      player.src = url;
      player.onended = () => void play(made, index + 1);
      setPaused(false);
      await player.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        setCurrent(null);
        toast.info("The browser blocked autoplay. Click a speaker name to play from that line.");
        return;
      }
      setCurrent(null);
      if (error instanceof NarrationError && error.code === "tts_not_configured") toast.warning(error.message);
      else showError(error, "Could not play the explanation.");
    } finally {
      setLoadingAudio(false);
    }
  };

  const listen = (made: NarrationScript, index = 0) => {
    if (!made.tts) {
      toast.warning("Audio is not set up yet: the worker has no ElevenLabs key.");
      return;
    }
    reset();
    abort.current = new AbortController();
    void play(made, index);
  };

  const start = async () => {
    if (script) return;
    const digest = stepDigest(state, stageKey);
    if (!digest) {
      toast.error("This step has too much content to explain in one go.");
      return;
    }
    setWriting(true);
    try {
      // A personal key goes only with this request; without one the worker uses the lab's shared 9router, and a script
      // written before is reused without either.
      let llm: ReturnType<typeof toLlmPayload>;
      try {
        llm = toLlmPayload(getLlmSettings());
      } catch {
        llm = undefined;
      }
      const made = await fetchNarrationScript(projectId, state.runId, {
        stage_key: stageKey,
        mode,
        digest,
        cast,
        llm,
      });
      // Text first; ElevenLabs is called only when the person turns audio on.
      setScript(made);
    } catch (error) {
      showError(explainNoLlm(error), "Could not write the explanation.");
    } finally {
      setWriting(false);
    }
  };

  const togglePause = () => {
    const player = audio.current;
    if (!player) return;
    if (player.paused) {
      void player.play();
      setPaused(false);
    } else {
      player.pause();
      setPaused(true);
    }
  };

  const playing = current !== null;
  return (
    <section aria-label="Spoken explanation" className="flex flex-col gap-3 rounded-xl border bg-card px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onClick={() => void start()}
          disabled={!done || writing || Boolean(script)}
          title={done ? undefined : "Available once this step is done"}
        >
          {writing ? <Spinner /> : <FileText />}
          Xem giải thích
        </Button>
        {script && !playing && (
          <Button size="sm" variant="outline" onClick={() => listen(script)} disabled={loadingAudio}>
            <Headphones />
            Nghe audio
          </Button>
        )}
        {playing && (
          <>
            <Button size="icon-sm" variant="outline" onClick={togglePause} aria-label={paused ? "Resume" : "Pause"}>
              {paused ? <Play /> : <Pause />}
            </Button>
            <Button size="icon-sm" variant="outline" onClick={reset} aria-label="Stop">
              <Square />
            </Button>
          </>
        )}
        {loadingAudio && <Spinner className="text-muted-foreground" />}
        <div role="radiogroup" aria-label="Explanation style" className="ml-auto flex items-center gap-1">
          {(
            [
              ["explain", "Explanation"],
              ["dialogue", "Agents talk"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              role="radio"
              aria-checked={mode === value}
              size="xs"
              variant={mode === value ? "secondary" : "ghost"}
              onClick={() => setMode(value)}
              disabled={writing}
            >
              {label}
            </Button>
          ))}
          <VoiceSettings speakers={["narrator", ...(mode === "dialogue" ? cast : [])]} />
        </div>
      </div>
      {script && (
        <ol className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
          {script.segments.map((segment, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a script's lines never move
              key={index}
              className={cn(
                "grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors",
                current === index && "bg-sky-500/10 ring-1 ring-sky-500/30",
              )}
            >
              {segment.speaker === "narrator" ? (
                <span className="inline-grid size-7 place-items-center rounded-full bg-muted">
                  <Headphones className="size-3.5 text-muted-foreground" />
                </span>
              ) : (
                <AgentAvatar agent={segment.speaker as AgentRole} />
              )}
              <div className="min-w-0">
                <button
                  type="button"
                  className="font-medium text-muted-foreground text-xs hover:text-foreground"
                  title="Play from this line"
                  onClick={() => listen(script, index)}
                >
                  {speakerName(segment.speaker)}
                </button>
                <p className="leading-relaxed">{segment.text}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
