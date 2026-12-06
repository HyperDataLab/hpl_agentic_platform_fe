import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../request", () => ({ authHeaders: async () => ({ Authorization: "Bearer t" }) }));
const personal = vi.hoisted(() => ({
  llm: { base_url: "https://r/v1", api_key: "sk", model: "m", role_models: { judge: "j" } } as object | undefined,
}));
vi.mock("@/lib/llm/settings", () => ({ toLlmPayload: () => personal.llm }));

import { ApiError } from "@/types/api";

import {
  cancelWriting,
  createWriting,
  downloadWritingFile,
  getWriting,
  listWritings,
  resumeWriting,
  writerLlm,
  writingEvents,
  writingFile,
  writingIssues,
  writingQuality,
} from "./fetch-writings";

const writing = {
  writing_id: "w1",
  project_id: "p 1",
  run_id: "r1",
  kind: "research_proposal",
  language: "en",
  title: "T",
  status: "running",
  stage: "OUTLINE",
  message: null,
  error_code: null,
  model: "m",
  review: 1,
  input_tokens: 1,
  output_tokens: 2,
  created_by: "u",
  created_at: "a",
  updated_at: "b",
  extra: "kept",
};

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(text, { status, headers }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "https://writer.test/"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("writer requests", () => {
  it("lists writings with the token and an encoded project id", async () => {
    const fetchMock = reply(200, { writings: [writing] });
    const list = await listWritings("p 1", 10);
    expect(fetchMock.mock.calls[0][0]).toBe("https://writer.test/v1/projects/p%201/writings?limit=10");
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("authorization")).toBe("Bearer t");
    expect(list[0]).toMatchObject({ writing_id: "w1", extra: "kept" });
  });

  it("asks the Worker for one run's writings instead of filtering after the limit", async () => {
    const fetchMock = reply(200, { writings: [] });
    await listWritings("p", 50, undefined, "run 1");
    expect(fetchMock.mock.calls[0][0]).toBe("https://writer.test/v1/projects/p/writings?limit=50&run_id=run+1");
  });

  it("omits the limit when none is given", async () => {
    const fetchMock = reply(200, { writings: [] });
    await listWritings("p");
    expect(fetchMock.mock.calls[0][0]).toBe("https://writer.test/v1/projects/p/writings");
  });

  it("creates a writing with a JSON body", async () => {
    const fetchMock = reply(201, writing);
    const body = { run_id: "r1", llm: { base_url: "b", api_key: "k", model: "m" } };
    await createWriting("p", body);
    const init = fetchMock.mock.calls[0][1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual(body);
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("reads a writing with its sections, filling defaults", async () => {
    reply(200, { ...writing, sections: [{ key: "intro", title: "Intro", status: "drafted" }], sections_planned: 3 });
    const detail = await getWriting("p", "w1");
    expect(detail.sections[0]).toMatchObject({ key: "intro", attempts: 0, warnings: [], review_status: "pending" });
    expect(detail.inputs).toEqual([]);
  });

  it("reads events after a sequence number", async () => {
    const fetchMock = reply(200, {
      events: [{ seq: 4, ts: "t", type: "stage", stage: "QUALITY", payload: {} }],
      last_seq: 4,
    });
    const result = await writingEvents("p", "w1", 3);
    expect(fetchMock.mock.calls[0][0]).toBe("https://writer.test/v1/projects/p/writings/w1/events?after=3");
    expect(result.last_seq).toBe(4);
  });

  it("reads issues", async () => {
    reply(200, {
      issues: [
        { section_key: "s", issue_id: "i", severity: "major", category: "argument", issue: "x", status: "open" },
      ],
    });
    const { issues } = await writingIssues("p", "w1");
    expect(issues[0]).toMatchObject({ quote: "", response: null });
  });

  it("reads the sentences the writer removed, and none from an older writer", async () => {
    reply(200, {
      issues: [],
      removed: [
        { section_key: null, stage: "OUTLINE", note: 'claim C1: removed "x" because y' },
        { section_key: "method", stage: "SECTION", note: 'removed "z" because w' },
      ],
    });
    const { removed } = await writingIssues("p", "w1");
    expect(removed.map((r) => r.section_key)).toEqual([null, "method"]);
    reply(200, { issues: [] });
    expect((await writingIssues("p", "w1")).removed).toEqual([]);
  });

  it("posts the model settings to resume and nothing to cancel", async () => {
    const fetchMock = reply(200, {});
    await resumeWriting("p", "w1", { base_url: "b", api_key: "k", model: "m" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://writer.test/v1/projects/p/writings/w1/resume");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      llm: { base_url: "b", api_key: "k", model: "m" },
    });
    await cancelWriting("p", "w1");
    expect(fetchMock.mock.calls[1][0]).toBe("https://writer.test/v1/projects/p/writings/w1/cancel");
    expect(fetchMock.mock.calls[1][1]?.body).toBeUndefined();
  });

  it("builds the writer llm without role models", () => {
    expect(writerLlm()).toEqual({ base_url: "https://r/v1", api_key: "sk", model: "m" });
  });

  it("sends no llm without a personal key, so the writer uses the lab's shared 9router", async () => {
    const saved = personal.llm;
    personal.llm = undefined;
    try {
      expect(writerLlm()).toBeUndefined();
      const fetchMock = reply(201, writing);
      await createWriting("p", { run_id: "r1", llm: writerLlm() });
      expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ run_id: "r1" });
      await resumeWriting("p", "w1");
      expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({});
    } finally {
      personal.llm = saved;
    }
  });
});

describe("writer files", () => {
  it("returns markdown and bib as text", async () => {
    const fetchMock = reply(200, "# Draft");
    expect(await writingFile("p", "w1", "draft.md")).toBe("# Draft");
    expect(fetchMock.mock.calls[0][0]).toBe("https://writer.test/v1/projects/p/writings/w1/files/draft.md");
  });

  it("parses json files", async () => {
    reply(200, { assessment: "ok", sections: [] });
    expect(await writingFile("p", "w1", "quality.json")).toEqual({ assessment: "ok", sections: [] });
  });

  it("rejects json that does not parse", async () => {
    reply(200, "not json");
    await expect(writingFile("p", "w1", "audit.json")).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("downloads a blob named after the file", async () => {
    reply(200, "@article{}");
    const { blob, filename } = await downloadWritingFile("p", "w1", "references.bib");
    expect(filename).toBe("references.bib");
    expect(await blob.text()).toBe("@article{}");
  });
});

describe("enum safety", () => {
  it("falls back to neutral values for enums it does not know", async () => {
    reply(200, {
      ...writing,
      status: "archived",
      stage: "PUBLISH",
      kind: "white_paper",
      language: "fr",
      sections: [{ key: "a", title: "A", status: "drafted", review_status: "escalated" }],
    });
    const detail = await getWriting("p", "w1");
    expect(detail).toMatchObject({ status: "failed", stage: "SNAPSHOT", kind: "research_proposal", language: "en" });
    expect(detail.sections[0]?.review_status).toBe("pending");
    expect(detail.sections[0]?.review_note).toBeNull();
  });

  it("falls back for issue enums", async () => {
    reply(200, {
      issues: [{ section_key: "s", issue_id: "i", severity: "blocker", category: "tone", issue: "x", status: "stale" }],
    });
    const { issues } = await writingIssues("p", "w1");
    expect(issues[0]).toMatchObject({ severity: "minor", category: "clarity", status: "open" });
  });

  it("keeps known values", async () => {
    reply(200, { ...writing, status: "cancelled", stage: "REVIEW" });
    expect(await getWriting("p", "w1")).toMatchObject({ status: "cancelled", stage: "REVIEW" });
  });
});

describe("quality.json", () => {
  it("validates the report and fills what is missing", async () => {
    reply(200, {
      assessment: "automatic checks, candidates for review",
      language: "en",
      sections: [
        {
          key: "intro",
          words: 10,
          sentences: 1,
          mean_sentence_words: 10,
          flesch_reading_ease: null,
          boosters: 0,
          hedges: 1,
          findings: [{ check: "spelling", severity: "alarm", message: "m", quote: "q", start: 0, end: 1 }],
        },
        { key: "bare" },
      ],
      counts: { abbreviation: 1 },
    });
    const report = await writingQuality("p", "w1");
    expect(report?.sections[0]?.findings[0]).toMatchObject({ check: "consistency", severity: "info" });
    expect(report?.sections[1]).toMatchObject({ words: 0, findings: [], flesch_reading_ease: null });
  });

  it("accepts a null report", async () => {
    reply(200, "null");
    expect(await writingQuality("p", "w1")).toBeNull();
  });

  it("rejects a report of the wrong shape", async () => {
    reply(200, { sections: "nope" });
    await expect(writingQuality("p", "w1")).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });
});

describe("writer errors", () => {
  it("does not call anything when the writer is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    const fetchMock = reply(200, { writings: [] });
    await expect(listWritings("p")).rejects.toMatchObject({ code: "WRITER_NOT_CONFIGURED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never gives an empty message", async () => {
    reply(500, { error: "", message: "  " });
    await expect(listWritings("p")).rejects.toMatchObject({
      message: "The writer encountered an error. Please try again.",
    });
    reply(502, "");
    await expect(listWritings("p")).rejects.toMatchObject({ message: expect.stringMatching(/\S/) });
  });

  it("maps {error, message} to an ApiError", async () => {
    reply(409, { error: "run_not_completed", message: "The run is still running." });
    const error = await createWriting("p", { run_id: "r", llm: { base_url: "b", api_key: "k", model: "m" } }).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "RUN_NOT_COMPLETED", message: "The run is still running." });
  });

  it("falls back to the status code and survives a non-JSON body", async () => {
    reply(404, "gone");
    await expect(getWriting("p", "w")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("reads Retry-After", async () => {
    reply(429, { error: "rate", message: "slow" }, { "retry-after": "7" });
    await expect(listWritings("p")).rejects.toMatchObject({ retryAfter: 7 });
  });

  it("reports a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("down"))),
    );
    await expect(listWritings("p")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });

  it("rejects a body of the wrong shape", async () => {
    reply(200, { writings: "nope" });
    await expect(listWritings("p")).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });
});
