import { describe, expect, it } from "vitest";

import {
  resultVerdict,
  resultVerdictText,
  toExperimentResult,
  toStageHypotheses,
  toUploadedFigures,
} from "@/lib/api/services/fetch-experiments";
import { toRunStatus } from "@/lib/api/services/fetch-runs";
import { RunStatus } from "@/types/enums";

import type { RunEvent } from "./contract";
import { signedValue, zoneInWords } from "./experiment-plan";
import { EXPERIMENT_PLAN, EXPERIMENT_RUN_ID, experimentRunEvents } from "./fixtures/experiment-run";
import { applyRunEvent, failureText, replayRunEvents } from "./reducer";
import type { ExperimentContent, InterpretContent } from "./run-state";
import { displayStatus } from "./selectors";
import { verdictDisplay } from "./verdict-label";
import { readFileSync } from "node:fs";

/** The engine's own stream of an experiment run, as the Worker relays it: `source_seq` becomes `seq`, with the run id and a time added. */
const engineEvents: RunEvent[] = (
  JSON.parse(readFileSync(new URL("./fixtures/experiment-run.engine.json", import.meta.url), "utf8")) as {
    source_seq: number;
  }[]
).map(
  ({ source_seq, ...rest }) =>
    ({ ...rest, seq: source_seq, run_id: "run-engine", ts: "2026-12-01T10:00:00Z" }) as unknown as RunEvent,
);

const replayTo = (seq: number) =>
  replayRunEvents(
    "run-engine",
    engineEvents.filter((e) => e.seq <= seq),
  );

const upTo = (events: RunEvent[], type: RunEvent["type"]) =>
  events.slice(0, events.findIndex((e) => e.type === type) + 1);

describe("honest verdict labels", () => {
  it.each([
    ["consistent_in_simulation", "Consistent in simulation", "positive"],
    ["contradicted_in_simulation", "Contradicted in simulation", "negative"],
    ["inconclusive", "Inconclusive", "neutral"],
    ["failed", "Failed", "failed"],
  ] as const)("shows %s as %s", (label, text, tone) => {
    expect(verdictDisplay("supported", label, "simulation")).toMatchObject({ text, tone, label });
  });

  it("never says Supported for a simulation, even when the label is missing or unknown", () => {
    expect(verdictDisplay("supported", undefined, "simulation")?.text).toBe("Consistent in simulation");
    expect(verdictDisplay("not_supported", "made_up", "simulation")?.text).toBe("Contradicted in simulation");
    expect(verdictDisplay("insufficient", null, "simulation")?.text).toBe("Inconclusive");
    expect(verdictDisplay(undefined, undefined, "simulation")?.text).toBe("Inconclusive");
    expect(verdictDisplay("supported", "consistent_in_simulation")?.text).toBe("Consistent in simulation");
  });

  it("keeps the plain words for a verdict that does not rest on a simulation", () => {
    expect(verdictDisplay("supported")?.text).toBe("Supported");
    expect(verdictDisplay(undefined)).toBeUndefined();
  });
});

describe("an experiment run's events", () => {
  it("opens the plan gate with its plan, shown on the experiment screen before it is locked", () => {
    const events = experimentRunEvents("inconclusive");
    const state = replayRunEvents(EXPERIMENT_RUN_ID, upTo(events, "gate.opened"));
    expect(state.gate).toMatchObject({ id: "g-plan", kind: "plan", plan: EXPERIMENT_PLAN });
    expect(state.gate?.options.map((o) => o.id)).toEqual(["approve", "reject"]);
    const x = state.stages.experiment.content as ExperimentContent;
    expect(x.experimentPlan).toEqual(EXPERIMENT_PLAN);
    expect(x.planLocked).toBeFalsy();
  });

  it("records the plan decision with plan words when the engine sends no summary", () => {
    const events = upTo(experimentRunEvents("inconclusive"), "gate.opened");
    const state = applyRunEvent(replayRunEvents(EXPERIMENT_RUN_ID, events), {
      seq: events.length + 1,
      run_id: EXPERIMENT_RUN_ID,
      ts: "2026-12-01T10:00:00Z",
      type: "gate.resolved",
      payload: { gate_id: "g-plan", answer: { option_id: "reject" } } as never,
    });
    expect(state.gate).toBeNull();
    expect(state.decisions.at(-1)).toMatchObject({ text: "Rejected the test plan.", gateKind: "plan" });
  });

  it("lists the attempts, locks the plan and keeps the result's simulation fields", () => {
    const state = replayRunEvents(EXPERIMENT_RUN_ID, experimentRunEvents("inconclusive"));
    const x = state.stages.experiment.content as ExperimentContent;
    expect(x.planLocked).toBe(true);
    expect(x.nodeOrder.H1).toEqual(["H1-v1", "H1-v2"]);
    expect(x.nodes["H1-v1"]).toMatchObject({ status: "crashed", kind: "draft" });
    expect(x.nodes["H1-v1"].logs.at(-1)?.level).toBe("error");
    expect(x.nodes["H1-v2"]).toMatchObject({ status: "works", kind: "debug", parent_id: "H1-v1", best: true });
    expect(x.nodes["H1-v2"].code.some((line) => line.added)).toBe(true);
    expect(x.results.H1).toMatchObject({ n_seeds: 12, data_origin: "synthetic", claim_scope: "simulation_only" });
  });

  it.each([
    ["inconclusive", "insufficient", "Inconclusive"],
    ["consistent_in_simulation", "supported", "Consistent in simulation"],
  ] as const)("writes a %s verdict with its label and scope", (label, verdict, text) => {
    const state = replayRunEvents(EXPERIMENT_RUN_ID, experimentRunEvents(label));
    const row = (state.stages.interpret.content as InterpretContent).rows[0];
    expect(row).toMatchObject({ verdict, label, scope: "simulation" });
    expect(verdictDisplay(row.verdict, row.label, row.scope)?.text).toBe(text);
    expect(state.completed).toBe(true);
  });
});

describe("how an experiment run ends", () => {
  it("shows a rejected plan as stopped, not failed", () => {
    const state = applyRunEvent(replayRunEvents(EXPERIMENT_RUN_ID, []), {
      seq: 1,
      run_id: EXPERIMENT_RUN_ID,
      ts: "2026-12-01T10:00:00Z",
      type: "run.status",
      payload: { status: "failed", reason: "cancelled: plan rejected" },
    });
    expect(state.stopped).toBe(true);
    expect(toRunStatus("failed", "Cancelled by user")).toBe(RunStatus.Stopped);
    expect(toRunStatus("cancelled")).toBe(RunStatus.Stopped);
    expect(toRunStatus("failed", "EXPERIMENT_FAILED")).toBe(RunStatus.Failed);
  });

  it("says a failure code in words and keeps its detail", () => {
    expect(failureText("NOT_SIMULABLE: it needs field data")).toBe(
      "This hypothesis can't be tested by a simulation. it needs field data",
    );
    expect(failureText("SANDBOX_UNAVAILABLE")).toMatch(/sandbox/);
    expect(failureText("Something else broke")).toBe("Something else broke");
  });
});

describe("stage-2 files", () => {
  it("keeps three figures of a small effect", () => {
    expect([0.034, -10.7, 0, -0.00012].map(signedValue)).toEqual(["+0.0340", "−10.7", "0", "−0.000120"]);
  });

  it("puts the falsification zone in words that match the verdict rule", () => {
    expect(zoneInWords([0, null], "s")).toMatch(/at or above 0 s/);
    expect(zoneInWords([null, 0])).toMatch(/at or below 0/);
    expect(zoneInWords([0, 0])).toMatch(/cannot contradict/);
  });

  it("reads hypotheses and results from the run's files, leaving out what it can't use", () => {
    expect(
      toStageHypotheses({
        hypotheses: [
          { id: "H1", statement: "S", prediction: "> 0", outcome: "o", falsification_criteria: "f" },
          { id: "", statement: "no id" },
        ],
      }),
    ).toEqual([
      {
        id: "H1",
        statement: "S",
        prediction: "> 0",
        outcome: "o",
        falsification_criteria: "f",
        exposure: null,
        method: null,
      },
    ]);
    expect(toStageHypotheses(null)).toEqual([]);
    expect(toExperimentResult({ hypothesis_id: "H1", verdict: "supported" })).toBeNull();
    expect(
      toExperimentResult({ hypothesis_id: "H1", verdict: "inconclusive", estimate: 1, n_seeds: 12 }),
    ).toMatchObject({ verdict: "inconclusive", estimate: 1, ci_low: null, n_seeds: 12 });
  });
});

describe("the engine's real experiment stream", () => {
  it("keeps the hypotheses the engine names before the experiment stage starts", () => {
    const x = replayTo(4).stages.experiment.content as ExperimentContent;
    expect(x.hypotheses.map((h) => h.id)).toEqual(["H1"]);
    expect(x.nodeOrder.H1).toEqual([]);
  });

  it("waits at the plan gate, then goes on once it is approved", () => {
    const waiting = replayTo(10);
    expect(waiting.gate).toMatchObject({ id: "g-plan", kind: "plan", plan: { metric: "rounds to reach the target" } });
    expect(displayStatus(waiting)).toBe("waiting");
    expect(waiting.feed.some((f) => f.kind === "message" && /Planning a paired simulation/.test(f.text))).toBe(true);
    const approved = replayTo(12);
    expect(approved.gate).toBeNull();
    expect(approved.lifecycle).toBe("running");
    expect(approved.decisions.at(-1)).toMatchObject({ text: "Plan approved and locked.", gateKind: "plan" });
    const locked = replayTo(14);
    expect(displayStatus(locked)).toBe("running");
    expect((locked.stages.experiment.content as ExperimentContent).planLocked).toBe(true);
  });

  it("shows attempt 1 crashed with its errors and attempt 2 working, then the honest verdict", () => {
    const state = replayRunEvents("run-engine", engineEvents);
    const x = state.stages.experiment.content as ExperimentContent;
    expect(x.nodeOrder.H1).toEqual(["H1-v1", "H1-v2"]);
    expect(x.nodes["H1-v1"].status).toBe("crashed");
    expect(x.nodes["H1-v1"].logs.filter((l) => l.level === "error")).toHaveLength(1);
    expect(x.nodes["H1-v2"]).toMatchObject({ status: "works", best: true });
    expect(x.results.H1).toMatchObject({ estimate: -20, n_seeds: 8, n_paired: 8, data_origin: "synthetic" });
    const row = (state.stages.interpret.content as InterpretContent).rows[0];
    expect(verdictDisplay(row.verdict, row.label, row.scope)?.text).toBe("Consistent in simulation");
    expect(displayStatus(state)).toBe("completed");
  });
});

describe("uploaded (external) results", () => {
  it("say Supported only on real or public data, never for a simulation", () => {
    const real = toExperimentResult(
      { hypothesis_id: "H1", verdict: "supported", data_origin: "public_dataset", claim_scope: "external_data" },
      "external",
    );
    expect(real).toMatchObject({ verdict: "supported" });
    expect(resultVerdict(real as NonNullable<typeof real>)).toEqual({ verdict: "supported" });
    expect(resultVerdictText(real as NonNullable<typeof real>)).toBe("Supported");
    expect(resultVerdictText({ verdict: "inconclusive", data_origin: "real", claim_scope: "external_data" })).toBe(
      "Inconclusive",
    );
    // Synthetic uploads keep a simulation's labels, and a bare "supported" there is refused.
    expect(
      toExperimentResult(
        { verdict: "supported", data_origin: "synthetic", claim_scope: "simulation_only" },
        "external",
      ),
    ).toBeNull();
    const synthetic = toExperimentResult(
      { verdict: "consistent_in_simulation", data_origin: "synthetic", claim_scope: "simulation_only" },
      "external",
    );
    expect(resultVerdictText(synthetic as NonNullable<typeof synthetic>)).toBe("Consistent in simulation");
    // An in-platform experiment still never takes a plain verdict.
    expect(toExperimentResult({ verdict: "supported", data_origin: "public_dataset" })).toBeNull();
  });

  it("list the uploaded figures of the evidence pack", () => {
    expect(
      toUploadedFigures({
        uploaded_figures: [
          { id: "U1", file: "stage-12/figures/U1.png", caption: "Accuracy per seed" },
          { id: "U2", file: "../secret" },
          { file: "stage-12/figures/U3.svg" },
        ],
      }),
    ).toEqual([
      { id: "U1", file: "stage-12/figures/U1.png", caption: "Accuracy per seed" },
      { id: "U3.svg", file: "stage-12/figures/U3.svg", caption: "" },
    ]);
    expect(toUploadedFigures(null)).toEqual([]);
  });
});
