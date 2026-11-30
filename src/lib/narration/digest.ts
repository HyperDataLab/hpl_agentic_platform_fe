import type { AgentRole } from "@/lib/run-stream/contract";
import type { RunState } from "@/lib/run-stream/run-state";

/**
 * What a step's spoken explanation is written from: the step's own content (papers, scores, cards, gaps,
 * hypotheses), what its agents said, and the person's decisions there. Trimmed so it stays small, and built the same
 * way every time, so the worker can reuse a script it already wrote for the same content.
 */
export interface StepDigest {
  topic: string;
  stage: { key: string; title: string; purpose: string; summary?: string; status: string };
  content: unknown;
  /** What the agents said and did in this step, oldest first. */
  activity: { actor: string; text: string }[];
  decisions: { actor: string; text: string; note?: string }[];
}

/** Fields that are bulky and say nothing to a listener: raw table rows, code, logs, request grids. */
const SKIP = new Set(["cells", "code", "logs", "rows", "replaced", "raw_text", "tei", "embedding", "svg", "blocks"]);
const MAX_CHARS = 40_000;

function prune(value: unknown, items: number, chars: number, depth = 0): unknown {
  if (typeof value === "string") return value.length > chars ? `${value.slice(0, chars)}…` : value;
  if (typeof value !== "object" || value === null) return value;
  if (depth > 6) return undefined;
  if (Array.isArray(value)) {
    const kept = value.slice(0, items).map((v) => prune(v, items, chars, depth + 1));
    return value.length > items ? [...kept, `(+${value.length - items} more)`] : kept;
  }
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (SKIP.has(key) || v === undefined || v === null || v === "") continue;
    const pruned = prune(v, items, chars, depth + 1);
    if (pruned !== undefined) out[key] = pruned;
  }
  return out;
}

export function stepDigest(state: RunState, stageKey: string): StepDigest | null {
  const stage = state.stages[stageKey];
  if (!stage) return null;
  const activity = state.feed
    .filter((f) => f.stageKey === stageKey && f.kind !== "decision" && f.text.trim())
    .map((f) => ({ actor: f.actor, text: f.text }));
  const decisions = state.decisions
    .filter((d) => d.stageKey === stageKey)
    .map((d) => ({ actor: d.actor, text: d.text, ...(d.note ? { note: d.note } : {}) }));
  // Tighter and tighter until it fits.
  for (const [items, chars, feed] of [
    [12, 600, 40],
    [8, 400, 25],
    [5, 250, 15],
    [3, 160, 8],
  ] as const) {
    const digest: StepDigest = {
      topic: state.topic,
      stage: {
        key: stageKey,
        title: stage.plan.title,
        purpose: stage.plan.purpose,
        ...(stage.summary ? { summary: stage.summary } : {}),
        status: stage.status,
      },
      content: prune(stage.content, items, chars),
      activity: activity.slice(-feed).map((a) => ({ actor: a.actor, text: a.text.slice(0, chars) })),
      decisions: decisions.slice(-10),
    };
    if (JSON.stringify(digest).length <= MAX_CHARS) return digest;
  }
  return null;
}

/** The agents who speak in the step's dialogue: its cast, and anyone who said something there. */
export function stepCast(state: RunState, stageKey: string): AgentRole[] {
  const stage = state.stages[stageKey];
  if (!stage) return [];
  const said = state.feed.filter((f) => f.stageKey === stageKey && f.actor !== "you").map((f) => f.actor as AgentRole);
  const turns = stage.content.stage === "hypothesize" ? stage.content.turns.map((t) => t.actor) : [];
  return [...new Set([...stage.plan.cast, ...said, ...turns])];
}
