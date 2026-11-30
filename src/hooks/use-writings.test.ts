import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "sk-secret-key-123";
const calls: { url: string; body: string | undefined }[] = [];

vi.mock("@/lib/api/request", () => ({ authHeaders: async () => ({ Authorization: "Bearer t" }) }));
vi.mock("@/lib/llm/settings", () => ({
  toLlmPayload: () => ({ base_url: "https://r/v1", api_key: KEY, model: "m" }),
}));

import { writingKeys } from "@/lib/api/query-keys";
import type { WritingDetail } from "@/lib/api/services/writer-types";
import { ApiError } from "@/types/api";

import { createWritingFn, resumeWritingFn, writingMoved, writingPollDelay } from "./use-writings";

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const running = { status: "running" } as const;

describe("writingPollDelay", () => {
  it("polls a running writing every 3 seconds", () => {
    expect(writingPollDelay(running, null, 0)).toBe(3000);
  });

  it("stops once the writing is no longer running", () => {
    for (const status of ["completed", "failed", "paused", "cancelled"] as const) {
      expect(writingPollDelay({ status }, null, 0)).toBe(false);
    }
  });

  it("keeps polling through transient errors, backing off from 3 to 10 seconds", () => {
    const network = new ApiError(0, "NETWORK_ERROR", "down");
    const unavailable = new ApiError(503, "HTTP_ERROR", "later");
    expect(writingPollDelay(running, network, 1)).toBe(3000);
    expect(writingPollDelay(running, unavailable, 2)).toBe(6000);
    expect(writingPollDelay(running, unavailable, 3)).toBe(10_000);
    expect(writingPollDelay(running, unavailable, 40)).toBe(10_000);
    expect(writingPollDelay(undefined, network, 1)).toBe(3000);
  });

  it("stops on a 4xx", () => {
    for (const status of [400, 401, 403, 404, 409, 429]) {
      expect(writingPollDelay(running, new ApiError(status, "X", "x"), 1)).toBe(false);
    }
  });

  it("does not poll before the first answer", () => {
    expect(writingPollDelay(undefined, null, 0)).toBe(false);
  });
});

describe("writingMoved", () => {
  const detail = (stage: string, status: string) => ({ stage, status }) as WritingDetail;
  it("is true when the stage or status changed, not on the first read or no change", () => {
    expect(writingMoved(undefined, detail("OUTLINE", "running"))).toBe(false);
    expect(writingMoved(detail("OUTLINE", "running"), detail("OUTLINE", "running"))).toBe(false);
    expect(writingMoved(detail("OUTLINE", "running"), detail("DRAFT_AND_AUDIT", "running"))).toBe(true);
    expect(writingMoved(detail("QUALITY", "running"), detail("QUALITY", "failed"))).toBe(true);
  });
});

describe("the model key", () => {
  it("is sent to the Worker but is in no mutation variable and no cache", async () => {
    vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "https://writer.test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body as string | undefined });
        return new Response(
          JSON.stringify({
            writing_id: "w1",
            project_id: "p",
            run_id: "r",
            title: "t",
            status: "running",
            stage: "OUTLINE",
            created_at: "a",
            updated_at: "b",
            kind: "research_proposal",
            language: "en",
          }),
          { status: 201 },
        );
      }),
    );
    const client = new QueryClient();
    const create = new MutationObserver(client, { mutationFn: createWritingFn("p") });
    await create.mutate({ run_id: "r", review: true });
    const resume = new MutationObserver(client, { mutationFn: resumeWritingFn("p", "w1") });
    await resume.mutate(undefined);
    client.setQueryData(writingKeys.list("p", "r"), [{ writing_id: "w1" }]);

    // the key reached the Worker, twice
    expect(calls.filter((c) => c.body?.includes(KEY))).toHaveLength(2);
    // and nowhere in the client's own state
    const mutations = client.getMutationCache().getAll();
    expect(mutations).toHaveLength(2);
    expect(JSON.stringify(mutations.map((m) => m.state.variables))).not.toContain(KEY);
    expect(JSON.stringify(mutations.map((m) => m.state))).not.toContain(KEY);
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.state),
      ),
    ).not.toContain(KEY);
  });
});
