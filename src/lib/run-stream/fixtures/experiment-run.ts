// An experiment run (stage 2) as the engine streams it: the plan gate, a first attempt that crashes, a fixed second
// attempt that works, the result computed by code, and the verdict with its honest label. The shapes follow the engine's
// `docs/stage2-experiments.md` and its confirmed payloads; the numbers are made up for tests and screens.

import type {
  ExperimentPlan,
  Hypothesis,
  RecordedResult,
  RunEvent,
  RunEventOf,
  RunEventType,
  StagePlan,
  Verdict,
  VerdictLabel,
} from "../contract";

export const EXPERIMENT_RUN_ID = "run-exp-0001";

export const EXPERIMENT_HYPOTHESIS: Hypothesis = {
  id: "H1",
  statement:
    "Staleness-aware aggregation reaches 80% validation accuracy sooner than staleness-agnostic aggregation under label skew.",
  short: "Staleness-aware aggregation converges sooner",
  prediction: "< 0",
  outcome: "seconds to 80% validation accuracy",
  exposure: "staleness-aware mixing weight",
  estimand: "mean over seeds of (treatment − baseline)",
  method: "paired simulation over seeds",
  report_key: "H1.time_to_target_diff",
  sub_question: "SQ1",
  gap: "G1",
  novelty: "Not tested under Dirichlet label skew.",
  rationale: "Stale updates pull the model back; weighting them down should help.",
  falsify: {
    text: "If staleness-aware aggregation is not faster, or slower, the hypothesis is wrong.",
    zone: [0, null],
    unit: "s",
  },
};

export const EXPERIMENT_PLAN: ExperimentPlan = {
  plan_hash: "sha256:3f1c",
  hypothesis_id: "H1",
  report_key: "H1.time_to_target_diff",
  metric: "wall-clock seconds to reach 80% validation accuracy",
  unit: "s",
  arms: {
    baseline: "staleness-agnostic aggregation (FedAsync with constant mixing weight)",
    treatment: "staleness-aware aggregation (mixing weight decays with staleness)",
  },
  estimand: "mean over seeds of (treatment − baseline)",
  prediction: "< 0",
  zone: [0, null],
  falsification_text: EXPERIMENT_HYPOTHESIS.falsify.text,
  setting: "20 simulated clients, Dirichlet(0.3) label skew, log-normal delays",
  seeds: 12,
  per_seed_budget_s: 4,
  simulable: true,
  simulable_reason: "the claim is about an algorithm's behaviour under stated conditions",
  data_origin: "synthetic",
  claim_scope: "simulation_only",
};

const experimentPlan: StagePlan = {
  key: "experiment",
  stage: "experiment",
  title: "Experiment",
  purpose: "Plan a computational test of one hypothesis, write it and run it in a sandbox.",
  has_gate: true,
  gate: "plan",
  cast: ["methodologist", "code"],
  steps: [
    { id: "plan", title: "Plan the test", actor: "methodologist", explain: "" },
    { id: "plan_gate", title: "Approve the plan", actor: "methodologist", explain: "", gate: "plan" },
    { id: "code", title: "Write and run the experiment", actor: "code", explain: "" },
  ],
};

const interpretPlan: StagePlan = {
  key: "interpret",
  stage: "interpret",
  title: "Interpret",
  purpose: "Compute the estimate, its interval and the verdict in code.",
  has_gate: false,
  cast: ["code"],
  steps: [{ id: "analyse", title: "Compute the result", actor: "code", explain: "" }],
};

const VERDICT_OF: Record<VerdictLabel, Verdict> = {
  consistent_in_simulation: "supported",
  contradicted_in_simulation: "not_supported",
  inconclusive: "insufficient",
  failed: "insufficient",
};

const NUMBERS: Record<
  "consistent_in_simulation" | "inconclusive",
  Pick<RecordedResult, "estimate" | "ci_low" | "ci_high">
> = {
  consistent_in_simulation: { estimate: -10.7, ci_low: -13.1, ci_high: -8.2 },
  inconclusive: { estimate: -1.2, ci_low: -3.4, ci_high: 0.9 },
};

/** The whole event stream of an experiment run that ends with this label. */
export function experimentRunEvents(label: "consistent_in_simulation" | "inconclusive"): RunEvent[] {
  let seq = 0;
  const ts = "2026-12-01T10:00:00Z";
  const e = <T extends RunEventType>(
    type: T,
    payload: RunEventOf<T>["payload"],
    extra: Partial<Pick<RunEvent, "stage_key" | "actor">> = {},
  ) => ({ seq: ++seq, run_id: EXPERIMENT_RUN_ID, ts, type, payload, ...extra }) as RunEvent;
  const x = { stage_key: "experiment" } as const;
  const i = { stage_key: "interpret" } as const;
  const result: RecordedResult = {
    key: "H1.time_to_target_diff",
    hypothesis_id: "H1",
    round: 1,
    node_id: "H1-v2",
    ...NUMBERS[label],
    n_seeds: 12,
    n_paired: 12,
    ci_level: 0.95,
    baseline_mean: 41,
    treatment_mean: 41 + (NUMBERS[label].estimate ?? 0),
    data_origin: "synthetic",
    claim_scope: "simulation_only",
  };
  return [
    e("run.started", { mode: "light", topic: EXPERIMENT_HYPOTHESIS.statement, domains: [] }),
    e("run.plan", {
      stages: [
        { key: "experiment", stage: "experiment", title: "Experiment", has_gate: true, gate: "plan" },
        { key: "interpret", stage: "interpret", title: "Interpret", has_gate: false },
      ],
    }),
    e("stage.started", { plan: experimentPlan }, x),
    e("step.started", { step_id: "plan" }, x),
    e("experiment.hypotheses", { hypotheses: [EXPERIMENT_HYPOTHESIS] }, x),
    e("step.completed", { step_id: "plan" }, x),
    e("step.started", { step_id: "plan_gate" }, x),
    e(
      "gate.opened",
      {
        gate: {
          id: "g-plan",
          kind: "plan",
          title: "Approve the test plan",
          why: "The plan is locked before any code runs.",
          summary: [],
          options: [
            {
              id: "approve",
              label: "Approve the plan",
              description: "Lock it and run the experiment.",
              leads_to: "The experiment runs in the sandbox",
              confirm_label: "Approve and run",
              recommended: true,
            },
            {
              id: "reject",
              label: "Reject the plan",
              description: "Nothing runs.",
              leads_to: "The run is stopped",
              confirm_label: "Reject the plan",
            },
          ],
          stop_index: 1,
          stop_total: 1,
          plan: EXPERIMENT_PLAN,
        },
      },
      x,
    ),
    e("gate.resolved", { gate_id: "g-plan", answer: { option_id: "approve" }, summary: "Approved the test plan." }, x),
    e("plan.locked", { plan_id: "sha256:3f1c", plan: EXPERIMENT_PLAN, hypotheses: [EXPERIMENT_HYPOTHESIS] }, x),
    e("step.completed", { step_id: "plan_gate" }, x),
    e("step.started", { step_id: "code" }, x),
    e(
      "node.created",
      {
        node: { id: "H1-v1", hypothesis_id: "H1", version: 1, parent_id: null, kind: "draft", title: "First attempt" },
      },
      x,
    ),
    e(
      "node.code",
      {
        node_id: "H1-v1",
        lines: [
          { text: "import numpy as np", added: false },
          { text: "def run(arm: str, seed: int) -> float:", added: false },
          { text: "    rng = np.random.default_rng(seed)", added: false },
          { text: "    return simulate(arm, rng)", added: false },
        ],
      },
      x,
    ),
    e("node.run_started", { node_id: "H1-v1" }, x),
    e("node.log", { node_id: "H1-v1", level: "command", text: "python harness.py" }, x),
    e("node.log", { node_id: "H1-v1", level: "error", text: "NameError: name 'simulate' is not defined" }, x),
    e("node.finished", { node_id: "H1-v1", outcome: "crashed", error: "NameError: name 'simulate' is not defined" }, x),
    e(
      "node.created",
      {
        node: {
          id: "H1-v2",
          hypothesis_id: "H1",
          version: 2,
          parent_id: "H1-v1",
          kind: "debug",
          title: "Define simulate",
        },
      },
      x,
    ),
    e(
      "node.code",
      {
        node_id: "H1-v2",
        lines: [
          { text: "import numpy as np", added: false },
          { text: "def simulate(arm, rng):", added: true },
          { text: "    return 41.0 + rng.normal(0, 1)", added: true },
          { text: "def run(arm: str, seed: int) -> float:", added: false },
          { text: "    rng = np.random.default_rng(seed)", added: false },
          { text: "    return simulate(arm, rng)", added: false },
        ],
      },
      x,
    ),
    e("node.run_started", { node_id: "H1-v2" }, x),
    e("node.log", { node_id: "H1-v2", level: "command", text: "python harness.py" }, x),
    e("node.log", { node_id: "H1-v2", level: "success", text: "24 values, 0 errors, deterministic" }, x),
    e("node.finished", { node_id: "H1-v2", outcome: "works" }, x),
    e("result.recorded", { result, best_node_id: "H1-v2" }, x),
    e("step.completed", { step_id: "code" }, x),
    e("stage.completed", { summary: "The second attempt produced 12 paired values." }, x),
    e("stage.started", { plan: interpretPlan }, i),
    e("step.started", { step_id: "analyse" }, i),
    e("evidence.row", { hypothesis: EXPERIMENT_HYPOTHESIS, result }, i),
    e(
      "verdict.written",
      {
        hypothesis_id: "H1",
        verdict: VERDICT_OF[label],
        label,
        scope: "simulation",
        reason:
          label === "inconclusive"
            ? "The 95% interval crosses 0, the edge of the falsification zone."
            : "The 95% interval lies wholly below 0, outside the falsification zone and on the predicted side.",
      },
      i,
    ),
    e("step.completed", { step_id: "analyse" }, i),
    e("stage.completed", { summary: "Verdict written." }, i),
    e("run.status", { status: "completed" }),
    e("run.completed", {}),
  ];
}
