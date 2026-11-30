// Fixtures that mirror what the writer Worker really sends: state() in hpl_agentic_writer/src/app.ts and the
// output files built in src/render.ts. If the Worker changes a shape, change the fixture to match it, then the client.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../request", () => ({ authHeaders: async () => ({ Authorization: "Bearer t" }) }));

import { getWriting, listWritings, writingFile, writingIssues, writingQuality } from "./fetch-writings";

// A Writing row, as the Worker's D1 store returns it.
const row = {
  writing_id: "wrt-1",
  project_id: "prj-1",
  run_id: "run-1",
  kind: "research_proposal",
  language: "en",
  title: "Sparse attention for long documents",
  status: "running",
  stage: "DRAFT_AND_AUDIT",
  message: null,
  error_code: null,
  model: "cx/gpt-6-luna",
  review: 1,
  input_tokens: 1200,
  output_tokens: 3400,
  created_by: "uid-1",
  created_at: "2026-11-11T08:00:00.000Z",
  updated_at: "2026-11-11T08:05:00.000Z",
};

// GET /v1/projects/:p/writings/:w, as state() builds it.
const state = {
  ...row,
  sections: [
    {
      key: "introduction",
      title: "Introduction",
      status: "drafted",
      attempts: 1,
      warnings: ["paragraph 1: the figure '90%' appears in no card, hypothesis or gap"],
      review_status: "reviewed",
      review_note: null,
    },
    {
      key: "method",
      title: "Method",
      status: "drafted",
      attempts: 2,
      warnings: [],
      review_status: "pending",
      review_note: "review failed: answer still invalid",
    },
    {
      key: "results",
      title: "Results",
      status: "pending",
      attempts: 0,
      warnings: [],
      review_status: "pending",
      review_note: null,
    },
  ],
  sections_planned: 6,
  inputs: [{ path: "hypotheses.json", sha256: "ab".repeat(32), size_bytes: 2048 }],
};

// output/quality.json (render.ts: QualityReport).
const quality = {
  assessment: "automatic checks, candidates for review",
  language: "en",
  sections: [
    {
      key: "introduction",
      words: 120,
      sentences: 6,
      mean_sentence_words: 20,
      flesch_reading_ease: 41.5,
      boosters: 1,
      hedges: 2,
      findings: [
        {
          check: "claim_strength",
          severity: "warning",
          message: "'clearly' is a booster; consider a weaker claim",
          quote: "clearly",
          start: 10,
          end: 17,
        },
      ],
    },
  ],
  counts: { abbreviation: 0, claim_strength: 1, sentence_length: 0, consistency: 0, readability: 0 },
};

// output/review.json (render.ts: ReviewOutput).
const review = {
  assessment: "model judgement, not reviewed",
  review_run: true,
  sections: [
    { key: "introduction", title: "Introduction", review_status: "reviewed", review_note: null },
    { key: "method", title: "Method", review_status: "pending", review_note: "review failed: answer still invalid" },
  ],
  counts: { open: 1, addressed: 0, declined: 0, unresolved: 0, major: 1, minor: 0 },
  issues: [
    {
      section_key: "introduction",
      issue_id: "R1",
      severity: "major",
      category: "evidence",
      quote: "x",
      issue: "unsupported",
      suggestion: "cite",
      status: "open",
      response: null,
    },
  ],
  revised_sections: [],
};

function serve(body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  );
}

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "https://writer.test"));
afterEach(() => vi.unstubAllGlobals());

describe("writer Worker contract", () => {
  it("reads state() unchanged: warnings are strings and review_note is kept", async () => {
    serve(state);
    const detail = await getWriting("prj-1", "wrt-1");
    expect(detail).toEqual(state);
    expect(detail.sections[0]?.warnings).toEqual(state.sections[0].warnings);
    expect(detail.sections[1]?.review_note).toBe("review failed: answer still invalid");
    expect(detail.sections[2]?.review_note).toBeNull();
  });

  it("reads a list of writing rows unchanged", async () => {
    serve({ writings: [row] });
    expect(await listWritings("prj-1")).toEqual([row]);
  });

  it("reads quality.json unchanged", async () => {
    serve(quality);
    expect(await writingQuality("prj-1", "wrt-1")).toEqual(quality);
  });

  it("reads issues as the Worker serves them", async () => {
    serve({ issues: review.issues });
    expect((await writingIssues("prj-1", "wrt-1")).issues).toEqual(review.issues);
  });

  it("serves review.json as parsed JSON, which the app only offers as a download", async () => {
    serve(review);
    expect(await writingFile("prj-1", "wrt-1", "review.json")).toEqual(review);
  });

  it("rejects the old shape where warnings was a number", async () => {
    serve({ ...state, sections: [{ ...state.sections[0], warnings: 3 }] });
    await expect(getWriting("prj-1", "wrt-1")).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });
});
