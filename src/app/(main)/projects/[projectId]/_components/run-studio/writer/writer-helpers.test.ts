import { describe, expect, it } from "vitest";

import type { ReviewIssue } from "@/lib/api/services/writer-types";

import {
  canCancel,
  canResume,
  filterIssues,
  formatTokens,
  groupIssues,
  NO_FILTER,
  REVIEW_STATUS_TONE,
  trackStages,
  WRITING_STATUS_TONE,
} from "./writer-helpers";

const state = (items: ReturnType<typeof trackStages>) => Object.fromEntries(items.map((i) => [i.stage, i.state]));

describe("trackStages", () => {
  it("marks review and revise skipped without the model review", () => {
    const s = state(trackStages({ stage: "ASSEMBLE", status: "running", review: 0 }));
    expect(s.REVIEW).toBe("skipped");
    expect(s.REVISE).toBe("skipped");
    expect(s.QUALITY).toBe("done");
    expect(s.ASSEMBLE).toBe("active");
  });

  it("follows the current stage with the review on", () => {
    const s = state(trackStages({ stage: "REVIEW", status: "running", review: 1 }));
    expect(s.QUALITY).toBe("done");
    expect(s.REVIEW).toBe("active");
    expect(s.REVISE).toBe("pending");
  });

  it("shows where a paused or failed writing stopped", () => {
    expect(state(trackStages({ stage: "OUTLINE", status: "paused", review: 1 })).OUTLINE).toBe("paused");
    expect(state(trackStages({ stage: "OUTLINE", status: "failed", review: 1 })).OUTLINE).toBe("failed");
  });

  it("is all done when completed", () => {
    const items = trackStages({ stage: "DONE", status: "completed", review: 1 });
    expect(items.every((i) => i.state === "done")).toBe(true);
  });
});

const issue = (over: Partial<ReviewIssue>): ReviewIssue => ({
  section_key: "intro",
  issue_id: "i1",
  severity: "major",
  category: "evidence",
  quote: "q",
  issue: "x",
  suggestion: "y",
  status: "open",
  response: null,
  ...over,
});

describe("issues", () => {
  const issues = [
    issue({ issue_id: "a", section_key: "methods", severity: "minor", status: "addressed" }),
    issue({ issue_id: "b", section_key: "intro" }),
    issue({ issue_id: "c", section_key: "ghost", status: "unresolved" }),
  ];
  const sections = [
    { key: "intro", title: "Introduction" },
    { key: "methods", title: "Methods" },
    { key: "results", title: "Results" },
  ];

  it("filters by status and severity", () => {
    expect(filterIssues(issues, { status: "addressed", severity: "all" }).map((i) => i.issue_id)).toEqual(["a"]);
    expect(filterIssues(issues, { status: "all", severity: "major" }).map((i) => i.issue_id)).toEqual(["b", "c"]);
  });

  it("groups in section order, drops empty sections and keeps unknown ones", () => {
    const groups = groupIssues(issues, sections, NO_FILTER);
    expect(groups.map((g) => g.key)).toEqual(["intro", "methods", "ghost"]);
    expect(groups[0]?.title).toBe("Introduction");
  });
});

describe("badges and helpers", () => {
  it("maps statuses to tones", () => {
    expect(WRITING_STATUS_TONE.failed.tone).toBe("danger");
    expect(REVIEW_STATUS_TONE.kept.label).toBe("Kept");
  });
  it("knows what can be resumed or cancelled", () => {
    expect(canResume({ status: "failed" })).toBe(true);
    expect(canResume({ status: "completed" })).toBe(false);
    expect(canCancel({ status: "running" })).toBe(true);
    expect(canCancel({ status: "failed" })).toBe(false);
  });
  it("formats tokens", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_400)).toBe("12.4k");
    expect(formatTokens(250_000)).toBe("250k");
  });
});
