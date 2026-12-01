import { describe, expect, it } from "vitest";

import { initialRunState, type RunState } from "@/lib/run-stream/run-state";

import { stepCast, stepDigest } from "./digest";

function state(): RunState {
  const s = initialRunState("run-1");
  s.topic = "Sleep and memory";
  s.stages.screen = {
    plan: { title: "Screen", purpose: "Keep relevant papers", cast: ["librarian"], steps: [] } as never,
    status: "done",
    currentStepId: null,
    doneStepIds: [],
    skills: [],
    content: {
      stage: "screen",
      points: [],
      rejected: [],
      kept: Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, title: `Paper ${i}`, relevance: 0.8 })) as never,
      dropped: [],
    },
  };
  s.feed = [
    { seq: 1, actor: "librarian", text: "Kept 30 papers.", kind: "message", stageKey: "screen" },
    { seq: 2, actor: "pi", text: "Elsewhere.", kind: "message", stageKey: "scope" },
  ];
  return s;
}

describe("stepDigest", () => {
  it("keeps the step's content and activity, trimmed and stable", () => {
    const a = stepDigest(state(), "screen");
    expect(a?.activity).toEqual([{ actor: "librarian", text: "Kept 30 papers." }]);
    const kept = (a?.content as { kept: unknown[] } | undefined)?.kept ?? [];
    expect(kept).toHaveLength(13);
    expect(kept.at(-1)).toBe("(+18 more)");
    expect(JSON.stringify(stepDigest(state(), "screen"))).toBe(JSON.stringify(a));
  });

  it("lists who speaks in the step", () => {
    expect(stepCast(state(), "screen")).toEqual(["librarian"]);
  });
});
