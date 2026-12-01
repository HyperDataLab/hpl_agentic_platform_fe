import { describe, expect, it, vi } from "vitest";

import apiService from "../core";
import { workerRuns } from "./worker-store";

vi.mock("../core", () => ({ default: { get: vi.fn() } }));

const row = (run_id: string, extra: Record<string, unknown> = {}) => ({
  run_id,
  status: "completed",
  last_seq: 1,
  cost_usd: null,
  ...extra,
});

describe("run lists by kind", () => {
  it("keeps the Research flow to research runs, even when the worker ignores the filter", async () => {
    vi.mocked(apiService.get).mockResolvedValue({
      data: {
        runs: [row("r1"), row("e1", { kind: "experiment", parent_run_id: "r1" }), row("r2", { kind: "research" })],
      },
    } as Awaited<ReturnType<typeof apiService.get>>);
    const runs = await workerRuns.list("p", 5);
    expect(runs.map((r) => r.run_id)).toEqual(["r1", "r2"]);
    expect(apiService.get).toHaveBeenCalledWith(
      "/projects/p/runs",
      { limit: 5, kind: "research" },
      { signal: undefined },
    );
  });

  it("lists the experiment runs of one research run", async () => {
    vi.mocked(apiService.get).mockResolvedValue({
      data: {
        runs: [
          row("r1"),
          row("e1", { kind: "experiment", parent_run_id: "r1" }),
          row("e2", { kind: "experiment", parent_run_id: "r9" }),
        ],
      },
    } as Awaited<ReturnType<typeof apiService.get>>);
    const runs = await workerRuns.list("p", undefined, undefined, { kind: "experiment", parent: "r1" });
    expect(runs.map((r) => r.run_id)).toEqual(["e1"]);
    expect(apiService.get).toHaveBeenCalledWith(
      "/projects/p/runs",
      { kind: "experiment", parent: "r1" },
      { signal: undefined },
    );
  });
});
