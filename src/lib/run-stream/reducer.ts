import { type Draft, produce } from "immer";

import type { ExperimentPlan, Gate, GateKind, ReviewMode, RunEvent, RunStage } from "./contract";
import { emptyContent, initialRunState, type RunState, type StageContent } from "./run-state";
import { isVerdictLabel } from "./verdict-label";

type ContentOf<S extends RunStage> = Extract<StageContent, { stage: S }>;

function content<S extends RunStage>(state: Draft<RunState>, event: RunEvent, stage: S): Draft<ContentOf<S>> | null {
  const key = event.stage_key ?? state.currentStageKey;
  const found = key ? state.stages[key] : undefined;
  if (!found || found.content.stage !== stage) return null;
  return found.content as Draft<ContentOf<S>>;
}

/** The content of the last stage of this kind, wherever the run is now. */
function latest<S extends RunStage>(state: Draft<RunState>, stage: S): Draft<ContentOf<S>> | null {
  for (const key of [...state.stageOrder].reverse()) {
    const found = state.stages[key]?.content;
    if (found?.stage === stage) return found as Draft<ContentOf<S>>;
  }
  return null;
}

/** Adds an item, or replaces the one with its id: a stage that runs again sends its parts again. */
function upsert<T extends { id: string }>(list: T[], item: T) {
  const at = list.findIndex((x) => x.id === item.id);
  if (at === -1) list.push(item);
  else list[at] = item;
}

const REVIEW_MODES: ReviewMode[] = ["auto", "light", "copilot", "full"];

/** Failure codes an experiment run ends with, in words. The code's own detail follows it after a colon. */
const FAILURE_TEXT: Record<string, string> = {
  NOT_SIMULABLE: "This hypothesis can't be tested by a simulation.",
  EXPERIMENT_FAILED: "No version of the experiment produced values, even after it was fixed three times.",
  SANDBOX_UNAVAILABLE: "The sandbox that runs the experiment code was not available.",
  LLM_ERROR: "The language model could not be reached.",
};

/** Why a run stopped, in words: a known failure code becomes a sentence, with its detail kept after it. */
export function failureText(reason: string | undefined): string | undefined {
  if (!reason) return reason;
  const match = /^([A-Z][A-Z_]+)(?::\s*([\s\S]*))?$/.exec(reason.trim());
  const known = match ? FAILURE_TEXT[match[1]] : undefined;
  if (!known) return reason;
  return match?.[2] ? `${known} ${match[2]}` : known;
}

/** Pause reasons the engine sets itself, in words. A person's pause has the reason `user` (or none). */
const PAUSE_TEXT: Record<string, string> = {
  LITERATURE_RATE_LIMITED:
    "The literature sources hit their rate limits, so no papers came back. Add another account in Settings › Literature sources, or wait, then resume: the search starts again.",
};

/** Why the engine paused a run, in words; undefined for a person's own pause. */
export function pauseText(reason: string | undefined): string | undefined {
  const text = reason?.trim();
  if (!text || text === "user") return undefined;
  const match = /^([A-Z][A-Z_]+)(?::\s*([\s\S]*))?$/.exec(text);
  if (!match) return text;
  const known = PAUSE_TEXT[match[1]];
  if (!known) return text;
  const when = match[2] ? /first account frees up at ([^.]+UTC)/.exec(match[2])?.[1] : undefined;
  return when ? `${known} The first account frees up at ${when}.` : known;
}

/** A run a person stopped: by the flag, or by a reason such as `cancelled: plan rejected`. */
const isCancelled = (reason: string | undefined) => /^cancel/i.test(reason?.trim() ?? "");

function pushFeed(
  state: Draft<RunState>,
  event: RunEvent,
  text: string,
  kind: "event" | "decision",
  actor = event.actor,
) {
  state.feed.push({ seq: event.seq, actor: actor ?? "code", text, kind });
}

/** Folds one event into the run state. Events at or below the last applied `seq` are ignored, so replays are safe. */
export function applyRunEvent(previous: RunState, event: RunEvent): RunState {
  if (event.seq <= previous.lastSeq) return previous;
  return produce(previous, (state) => {
    state.lastSeq = event.seq;
    if (event.type !== "run.stalled") delete state.stalled;
    switch (event.type) {
      case "run.started":
        // An experiment run may start without a review mode of its own: it keeps the one it had.
        if (REVIEW_MODES.includes(event.payload.mode)) state.mode = event.payload.mode;
        if (typeof event.payload.topic === "string") state.topic = event.payload.topic;
        state.domains = Array.isArray(event.payload.domains) ? event.payload.domains : [];
        state.dataset = event.payload.dataset;
        state.startedAt = event.ts;
        state.lifecycle = "running";
        break;
      case "run.plan":
        state.plan = event.payload.stages;
        break;
      case "run.status":
        state.lifecycle = event.payload.status;
        if (event.payload.status === "paused") {
          const why = pauseText(event.payload.reason);
          if (why) state.pauseReason = why;
          else delete state.pauseReason;
        } else delete state.pauseReason;
        if (event.payload.status === "failed") {
          state.failure = failureText(event.payload.reason);
          if (event.payload.stopped || isCancelled(event.payload.reason)) state.stopped = true;
          else delete state.stopped;
          // A run that ended has nothing left to answer.
          state.gate = null;
        } else {
          delete state.failure;
          delete state.stopped;
        }
        break;
      case "run.stalled":
        state.stalled = event.payload.minutes;
        break;
      case "run.completed":
        state.completed = true;
        state.lifecycle = "completed";
        state.paperTitle = event.payload.paper_title;
        // Only a run that ends with a paper has the paper screen to land on.
        if (event.payload.paper_title) state.currentStageKey = "done";
        break;
      case "stage.started": {
        const { plan } = event.payload;
        if (!state.stages[plan.key]) state.stageOrder.push(plan.key);
        state.stages[plan.key] = {
          plan,
          status: "active",
          currentStepId: null,
          doneStepIds: [],
          skills: [],
          content: emptyContent(plan),
          startedAt: event.ts,
        };
        state.currentStageKey = plan.key;
        const started = state.stages[plan.key].content;
        if (started.stage === "experiment" && state.pendingHypotheses) {
          started.hypotheses = state.pendingHypotheses;
          for (const h of state.pendingHypotheses) started.nodeOrder[h.id] = [];
          delete state.pendingHypotheses;
        }
        break;
      }
      case "stage.completed": {
        const stage = event.stage_key ? state.stages[event.stage_key] : undefined;
        if (!stage) break;
        stage.status = "done";
        stage.currentStepId = null;
        stage.summary = event.payload.summary;
        break;
      }
      case "step.started": {
        const stage = event.stage_key ? state.stages[event.stage_key] : undefined;
        if (stage) stage.currentStepId = event.payload.step_id;
        state.stepStartedAt = event.ts;
        // Narration belongs to a step; a new step starts with none.
        if (state.message?.done) state.message = null;
        break;
      }
      case "step.completed": {
        const stage = event.stage_key ? state.stages[event.stage_key] : undefined;
        if (!stage) break;
        if (!stage.doneStepIds.includes(event.payload.step_id)) stage.doneStepIds.push(event.payload.step_id);
        if (stage.currentStepId === event.payload.step_id) stage.currentStepId = null;
        break;
      }
      case "agent.message": {
        const payload = event.payload as {
          message_id: string;
          delta?: string;
          text?: string;
          done?: boolean;
        };
        const chunk = payload.delta ?? payload.text ?? "";
        const actor = event.actor ?? "code";
        if (state.message?.id === payload.message_id) {
          state.message.text = payload.text ?? state.message.text + chunk;
        } else {
          state.message = { id: payload.message_id, actor, text: chunk, done: false };
        }
        if (payload.done) {
          state.message.done = true;
          state.feed.push({ seq: event.seq, actor, text: state.message.text, kind: "message" });
        }
        break;
      }
      case "rule.checked":
        state.rules[event.payload.rule] = event.payload.state;
        if (event.payload.state === "hit" && event.payload.detail)
          pushFeed(state, event, event.payload.detail, "event", "code");
        break;

      // ---------- data ----------
      case "data.sample": {
        const data = content(state, event, "data");
        if (!data) break;
        data.file = event.payload.file;
        data.columns = event.payload.columns;
        data.rows = event.payload.rows;
        data.totalRows = event.payload.total_rows;
        data.rowsNow = event.payload.total_rows;
        break;
      }
      case "data.column_profiled": {
        const data = content(state, event, "data");
        if (data) data.profiled[event.payload.column] = event.payload.clean_share;
        break;
      }
      case "data.issue_found": {
        const data = content(state, event, "data");
        if (data) data.issues.push(event.payload.issue);
        break;
      }
      case "data.issue_fixed": {
        const data = content(state, event, "data");
        if (!data) break;
        const { issue_id, fix, method, replacements, removed_rows } = event.payload;
        data.fixes[issue_id] = { fix, method };
        for (const cell of replacements) {
          const col = data.columns.findIndex((c) => c.name === cell.column);
          const from = data.rows[cell.row]?.[col] ?? "";
          data.replaced[`${cell.row}:${cell.column}`] = { from, to: cell.value };
        }
        for (const row of removed_rows) if (!data.removed.includes(row)) data.removed.push(row);
        break;
      }
      case "data.version_created": {
        const data = content(state, event, "data");
        if (!data) break;
        data.version = { ...event.payload };
        data.rowsNow = event.payload.rows;
        break;
      }

      case "skills.loaded": {
        const stage = event.stage_key ? state.stages[event.stage_key] : undefined;
        if (stage) stage.skills = event.payload.skills;
        break;
      }

      // ---------- scope ----------
      case "scope.profile": {
        const c = content(state, event, "scope");
        if (!c) break;
        c.domains = event.payload.domains;
        c.compute = event.payload.compute;
        break;
      }
      case "scope.goal": {
        const c = content(state, event, "scope");
        if (!c) break;
        const { field, label, value } = event.payload;
        const existing = c.goal.find((g) => g.field === field);
        if (existing) existing.value = value;
        else c.goal.push({ field, label, value });
        break;
      }
      case "scope.estimate":
        if (!state.estimates.some((e) => e.estimate.id === event.payload.estimate.id))
          state.estimates.push({ estimate: event.payload.estimate });
        break;
      case "scope.adjusted": {
        const c = content(state, event, "scope");
        if (!c) break;
        c.adjusted.push({ ...event.payload });
        const goal = c.goal.find((g) => g.field === event.payload.field);
        if (goal) goal.value = event.payload.to;
        break;
      }
      case "scope.approved": {
        const c = content(state, event, "scope");
        if (c) c.approved = { ...event.payload };
        break;
      }
      case "problem.subquestion": {
        const c = content(state, event, "scope");
        if (c) upsert(c.subQuestions, event.payload.sub_question);
        break;
      }
      case "problem.risk": {
        const c = content(state, event, "scope");
        if (c) upsert(c.risks, event.payload.risk);
        break;
      }
      case "topic.evaluated": {
        const c = content(state, event, "scope");
        if (c) c.evaluation = { ...event.payload };
        break;
      }

      // ---------- search ----------
      case "search.strategy": {
        const c = content(state, event, "search");
        if (c) upsert(c.strategies, event.payload.strategy);
        break;
      }
      case "search.query": {
        const c = content(state, event, "search");
        if (c) upsert(c.queries, event.payload.query);
        break;
      }
      case "search.sources": {
        const c = content(state, event, "search");
        if (!c) break;
        c.sources = event.payload.sources;
        c.delayMs = event.payload.delay_ms;
        break;
      }
      case "literature.request": {
        const c = content(state, event, "search");
        if (!c) break;
        const cell = `${event.payload.query_id}:${event.payload.source_id}`;
        if (cell in c.cells) break;
        c.cells[cell] = null;
        c.requests += 1;
        break;
      }
      case "literature.batch": {
        const c = content(state, event, "search");
        if (!c) break;
        const key = `${event.payload.query_id}:${event.payload.source_id}`;
        c.cells[key] = event.payload.hits;
        c.cellErrors ??= {};
        if (event.payload.error) c.cellErrors[key] = event.payload.error;
        else delete c.cellErrors[key];
        break;
      }
      case "literature.merged": {
        const c = content(state, event, "search");
        if (!c) break;
        const at = c.merged.findIndex((m) => m.title === event.payload.title);
        if (at === -1) c.merged.push({ ...event.payload });
        else c.merged[at] = { ...event.payload };
        break;
      }
      case "literature.collected": {
        const c = content(state, event, "search");
        if (c) c.collected = { ...event.payload };
        break;
      }

      // ---------- screen ----------
      case "screen.planned": {
        const c = content(state, event, "screen");
        if (c) c.planned = { toScreen: event.payload.to_screen, setAside: event.payload.set_aside };
        break;
      }
      case "screen.criteria": {
        const c = content(state, event, "screen");
        if (!c) break;
        c.criteria = {
          rules: event.payload.rules,
          relevanceMin: event.payload.relevance_min,
          qualityMin: event.payload.quality_min,
          candidates: event.payload.candidates,
        };
        break;
      }
      case "screen.scored": {
        const c = content(state, event, "screen");
        if (c) {
          const payload = event.payload as {
            points?: { id: string; relevance: number; quality: number }[];
            paper_id?: string;
            score?: number;
            relevance?: number;
            quality?: number;
          };
          if (Array.isArray(payload.points)) {
            const known = new Set(c.points.map((p) => p.id));
            c.points.push(...payload.points.filter((p) => !known.has(p.id)));
          } else if (payload.paper_id && !c.points.some((p) => p.id === payload.paper_id)) {
            c.points.push({
              id: payload.paper_id,
              relevance: payload.score ?? payload.relevance ?? 8.0,
              quality: payload.quality ?? 8.0,
            });
          }
        }
        break;
      }
      case "screen.rejected": {
        const c = content(state, event, "screen");
        if (c) upsert(c.rejected, event.payload.paper);
        break;
      }
      case "screen.kept": {
        const c = content(state, event, "screen");
        if (c) upsert(c.kept, event.payload.paper);
        break;
      }

      // ---------- read ----------
      case "card.extracted": {
        const c = content(state, event, "read");
        if (c) upsert(c.cards, event.payload.card);
        break;
      }
      case "estimate.checked": {
        const entry = state.estimates.find((e) => e.estimate.id === event.payload.check.estimate_id);
        if (entry) entry.check = event.payload.check;
        break;
      }

      // ---------- synthesize ----------
      case "synthesis.cluster": {
        const c = content(state, event, "synthesize");
        if (c) upsert(c.clusters, event.payload.cluster);
        break;
      }
      case "synthesis.set_aside": {
        const c = content(state, event, "synthesize");
        if (c) upsert(c.setAside, event.payload.aside);
        break;
      }
      case "synthesis.tension": {
        const c = content(state, event, "synthesize");
        const { tension } = event.payload;
        if (c && !c.tensions.some((t) => (tension.id ? t.id === tension.id : t.text === tension.text)))
          c.tensions.push(tension);
        break;
      }
      case "synthesis.gap": {
        const c = content(state, event, "synthesize");
        if (c) upsert(c.gaps, event.payload.gap);
        break;
      }
      case "synthesis.overview": {
        const c = content(state, event, "synthesize");
        if (c) c.overview = event.payload.text;
        break;
      }
      case "synthesis.ranked": {
        const c = content(state, event, "synthesize");
        if (c) c.ranking = event.payload.ranking;
        break;
      }

      // ---------- hypothesize ----------
      case "debate.turn": {
        const h = content(state, event, "hypothesize");
        if (h) upsert(h.turns, event.payload.turn);
        break;
      }
      case "hypothesis.drafted": {
        const h = content(state, event, "hypothesize");
        if (!h) break;
        const { hypothesis } = event.payload;
        const known = h.drafts[hypothesis.id];
        if (!known) h.order.push(hypothesis.id);
        // A hypothesis sent again (relabelled) keeps whether it was picked and its novelty check.
        h.drafts[hypothesis.id] = { ...known, hypothesis, selected: known?.selected ?? false };
        break;
      }
      case "hypothesis.checked": {
        const draft = content(state, event, "hypothesize")?.drafts[event.payload.hypothesis_id];
        if (!draft) break;
        draft.novelty = event.payload.novelty;
        draft.feasibility = event.payload.feasibility;
        break;
      }
      case "hypothesis.selected": {
        const draft = content(state, event, "hypothesize")?.drafts[event.payload.hypothesis_id];
        if (!draft) break;
        draft.selected = true;
        draft.overrideNote = event.payload.override_note;
        break;
      }
      case "review.finding": {
        const h = content(state, event, "hypothesize");
        if (!h) break;
        const { finding } = event.payload;
        const at = h.findings.findIndex((f) => f.finding_id === finding.finding_id);
        if (at === -1) h.findings.push(finding);
        else h.findings[at] = finding;
        break;
      }
      case "review.sent": {
        const h = content(state, event, "hypothesize");
        if (!h) break;
        h.sent = event.payload.findings;
        h.sentBy = event.payload.by ?? "you";
        break;
      }
      case "idea.set_aside": {
        const h = content(state, event, "hypothesize");
        if (h)
          upsert(h.asides, {
            id: event.payload.idea_id,
            kind: event.payload.kind,
            statement: event.payload.statement,
            reason: event.payload.reason,
          });
        break;
      }

      // ---------- map ----------
      case "map.node": {
        const m = content(state, event, "map");
        if (m) upsert(m.nodes, event.payload.node);
        break;
      }
      case "map.edge": {
        const m = content(state, event, "map");
        if (m) upsert(m.edges, event.payload.edge);
        break;
      }
      case "canvas.piece": {
        const m = content(state, event, "map");
        if (m) upsert(m.pieces, event.payload.piece);
        break;
      }

      // ---------- experiment ----------
      case "plan.locked": {
        const x = content(state, event, "experiment");
        if (!x) break;
        x.planId = event.payload.plan_id;
        x.plan = Array.isArray(event.payload.hypotheses) ? event.payload.hypotheses : [];
        x.design = event.payload.design;
        if (event.payload.plan) x.experimentPlan = event.payload.plan;
        x.planLocked = true;
        // An experiment run may name its hypothesis only in the plan: its attempts are drawn under it.
        if (!x.hypotheses.length && x.plan.length) {
          x.hypotheses = x.plan;
          for (const h of x.plan) x.nodeOrder[h.id] ??= [];
        }
        break;
      }
      case "experiment.hypotheses": {
        const x = content(state, event, "experiment");
        // The engine names the hypotheses before it starts the experiment stage.
        if (!x) {
          state.pendingHypotheses = event.payload.hypotheses;
          break;
        }
        x.hypotheses = event.payload.hypotheses;
        for (const h of event.payload.hypotheses) x.nodeOrder[h.id] ??= [];
        break;
      }
      case "node.created": {
        const x = content(state, event, "experiment");
        if (!x) break;
        const { node } = event.payload;
        x.nodes[node.id] = { ...node, code: [], logs: [], status: "writing" };
        x.nodeOrder[node.hypothesis_id] ??= [];
        x.nodeOrder[node.hypothesis_id].push(node.id);
        x.activeNodeId = node.id;
        break;
      }
      case "node.code": {
        const x = content(state, event, "experiment");
        const node = x?.nodes[event.payload.node_id];
        if (!x || !node) break;
        node.code = event.payload.lines;
        node.status = "ready";
        x.activeNodeId = node.id;
        break;
      }
      case "node.run_started": {
        const x = content(state, event, "experiment");
        const node = x?.nodes[event.payload.node_id];
        if (!x || !node) break;
        node.status = "running";
        node.logs = [];
        x.activeNodeId = node.id;
        break;
      }
      case "node.log": {
        const node = content(state, event, "experiment")?.nodes[event.payload.node_id];
        if (node) node.logs.push({ level: event.payload.level, text: event.payload.text });
        break;
      }
      case "node.finished": {
        const node = content(state, event, "experiment")?.nodes[event.payload.node_id];
        if (!node) break;
        node.status = event.payload.outcome;
        node.error = event.payload.error;
        break;
      }
      case "node.scored": {
        const x = content(state, event, "experiment");
        const node = x?.nodes[event.payload.node_id];
        if (!x || !node) break;
        node.score = event.payload.score;
        x.activeNodeId = node.id;
        break;
      }
      case "result.recorded": {
        const x = content(state, event, "experiment");
        const { result, best_node_id } = event.payload;
        state.results[result.key] = result;
        if (!x) break;
        x.results[result.hypothesis_id] = result;
        if (best_node_id && x.nodes[best_node_id]) x.nodes[best_node_id].best = true;
        break;
      }

      // ---------- interpret ----------
      case "evidence.row": {
        const i = content(state, event, "interpret");
        if (i) i.rows.push({ hypothesis: event.payload.hypothesis, result: event.payload.result });
        break;
      }
      case "verdict.written": {
        const row = content(state, event, "interpret")?.rows.find(
          (r) => r.hypothesis.id === event.payload.hypothesis_id,
        );
        if (!row) break;
        row.verdict = event.payload.verdict;
        row.reason = event.payload.reason;
        if (isVerdictLabel(event.payload.label)) row.label = event.payload.label;
        if (event.payload.scope) row.scope = event.payload.scope;
        break;
      }
      case "verdict.checked": {
        const row = content(state, event, "interpret")?.rows.find(
          (r) => r.hypothesis.id === event.payload.hypothesis_id,
        );
        if (!row) break;
        row.checked = true;
        row.objection = event.payload.objection;
        if (event.payload.objection)
          pushFeed(state, event, `Objection on ${row.hypothesis.id}: ${event.payload.objection}`, "event", "skeptic");
        break;
      }
      case "decision.recommended": {
        const i = content(state, event, "interpret");
        if (!i) break;
        i.recommendation = {
          recommendation: event.payload.recommendation,
          rationale: event.payload.rationale,
          goBacksUsed: event.payload.go_backs_used,
          goBacksAllowed: event.payload.go_backs_allowed,
        };
        break;
      }
      case "decision.committed": {
        const i = content(state, event, "interpret");
        if (i) i.decision = { ...event.payload };
        if (event.payload.by === "pi") {
          const item = {
            seq: event.seq,
            actor: "pi" as const,
            text: decisionText(event.payload.decision),
            kind: "decision" as const,
            stageKey: event.stage_key,
          };
          state.decisions.push(item);
          state.feed.push(item);
        }
        break;
      }

      // ---------- report ----------
      case "report.row": {
        const r = content(state, event, "report");
        if (r) r.rows.push(event.payload.row);
        break;
      }
      case "report.figure": {
        const r = content(state, event, "report");
        if (r) r.figures.push(event.payload.figure);
        break;
      }
      case "report.note": {
        const r = content(state, event, "report");
        if (r) r.notes[event.payload.hypothesis_id] = { note: event.payload.note, objection: event.payload.objection };
        break;
      }
      case "report.repro": {
        const r = content(state, event, "report");
        if (r) r.repro = event.payload.items;
        break;
      }

      // ---------- write ----------
      case "paper.outline": {
        const w = content(state, event, "write");
        if (!w) break;
        w.title = event.payload.title;
        w.authors = event.payload.authors;
        w.sections = event.payload.sections;
        w.sources = event.payload.sources;
        for (const s of event.payload.sections) {
          w.sectionStatus[s.id] = "planned";
          w.blocks[s.id] = [];
        }
        break;
      }
      case "paper.section_started": {
        const w = content(state, event, "write");
        if (w) w.sectionStatus[event.payload.section_id] = "writing";
        break;
      }
      case "paper.block": {
        const w = content(state, event, "write");
        if (!w) break;
        w.blocks[event.payload.section_id] ??= [];
        const { block } = event.payload;
        w.blocks[event.payload.section_id].push(block);
        w.pieces[block.id] = [];
        if (block.kind === "figure")
          w.sourcesUsed[`figure:${block.figure}`] = (w.sourcesUsed[`figure:${block.figure}`] ?? 0) + 1;
        if (block.kind === "table") w.sourcesUsed["table:1"] = (w.sourcesUsed["table:1"] ?? 0) + 1;
        break;
      }
      case "paper.delta": {
        const w = content(state, event, "write");
        if (!w) break;
        w.pieces[event.payload.block_id] ??= [];
        const list = w.pieces[event.payload.block_id];
        const { piece } = event.payload;
        const last = list[list.length - 1];
        // Consecutive text deltas merge so long paragraphs stay a handful of pieces.
        if (piece.kind === "text" && last?.kind === "text") last.text += piece.text;
        else list.push(piece);
        if (piece.kind === "number") w.sourcesUsed[piece.source] = (w.sourcesUsed[piece.source] ?? 0) + 1;
        if (piece.kind === "cite")
          for (const ref of piece.refs) w.sourcesUsed[`ref:${ref}`] = (w.sourcesUsed[`ref:${ref}`] ?? 0) + 1;
        break;
      }
      case "paper.section_done": {
        const w = content(state, event, "write");
        if (w) w.sectionStatus[event.payload.section_id] = "done";
        break;
      }
      case "paper.checked": {
        const w = content(state, event, "write");
        if (w) w.checked = { ...event.payload };
        break;
      }
      case "paper.blocked": {
        const w = content(state, event, "write");
        if (w) w.blocked = { spanId: event.payload.span_id, text: event.payload.text };
        break;
      }
      case "paper.number_fixed": {
        const w = content(state, event, "write");
        if (!w) break;
        w.fixedNumbers[event.payload.span_id] = { value: event.payload.value, source: event.payload.source };
        w.sourcesUsed[event.payload.source] = (w.sourcesUsed[event.payload.source] ?? 0) + 1;
        break;
      }
      case "review.comment": {
        const w = content(state, event, "write");
        if (!w) break;
        w.comments.push({ id: event.payload.comment_id, spanId: event.payload.span_id, text: event.payload.text });
        pushFeed(state, event, `Comment: ${event.payload.text}`, "event", "skeptic");
        break;
      }
      case "review.revision": {
        const comment = content(state, event, "write")?.comments.find((c) => c.id === event.payload.comment_id);
        if (comment)
          comment.revision = { spanId: event.payload.span_id, from: event.payload.from, to: event.payload.to };
        break;
      }
      case "review.accepted": {
        const w = content(state, event, "write");
        if (w) w.accepted = true;
        break;
      }
      case "draft.scored": {
        const w = content(state, event, "write");
        if (!w) break;
        if (event.payload.best) for (const d of w.drafts) d.best = false;
        const existing = w.drafts.find((d) => d.draft === event.payload.draft);
        if (existing) Object.assign(existing, event.payload);
        else w.drafts.push({ ...event.payload });
        break;
      }
      case "paper.typeset": {
        const w = content(state, event, "write");
        if (w) w.typeset = true;
        break;
      }

      // ---------- review stops ----------
      case "gate.opened": {
        const payload = event.payload as {
          gate?: Gate;
          gate_id?: string;
          kind?: GateKind;
          title?: string;
          why?: string;
          summary?: string[];
          options?: {
            id: string;
            label?: string;
            description?: string;
            leads_to?: string;
            confirm_label?: string;
            recommended?: boolean;
            disabled?: boolean;
          }[];
          stop_index?: number;
          stop_total?: number;
          droppable?: string[];
          keepable?: string[];
          selection?: Gate["selection"];
          review?: Gate["review"];
          advice?: Gate["advice"];
          plan?: ExperimentPlan;
        };
        const raw = payload.gate ?? (payload.gate_id ? payload : null);
        if (raw) {
          const isPlan = raw.kind === "plan";
          const rawOptions = raw.options ??
            (isPlan ? PLAN_OPTIONS : null) ?? [
              {
                id: "approve",
                label: "Approve literature shortlist",
                description: "Continue reading and synthesizing with the selected papers.",
                leads_to: "Stage 6: Read and extract knowledge cards",
                confirm_label: "Approve and continue",
                recommended: true,
              },
            ];
          state.gate = {
            id: payload.gate?.id ?? payload.gate_id ?? "gate-1",
            kind: raw.kind ?? "screen",
            title: raw.title ?? (isPlan ? "Approve the test plan" : "Review Paper Shortlist"),
            why:
              raw.why ??
              (isPlan
                ? "The test plan is locked before any code runs, so it always waits for you."
                : "Screening complete. Shortlist prepared for human review."),
            summary: Array.isArray(raw.summary)
              ? raw.summary
              : isPlan
                ? []
                : ["Review and confirm the literature shortlist before moving to knowledge extraction."],
            options: rawOptions.map((opt) => ({
              id: opt.id,
              label: opt.label ?? opt.id,
              description: opt.description ?? "Proceed with this option.",
              leads_to: opt.leads_to ?? "Continue research workflow",
              confirm_label: opt.confirm_label ?? opt.label ?? "Confirm",
              recommended: Boolean(opt.recommended ?? opt.id === "approve"),
              disabled: Boolean(opt.disabled),
            })),
            stop_index: raw.stop_index ?? 1,
            stop_total: raw.stop_total ?? 1,
            droppable: Array.isArray(raw.droppable) ? raw.droppable : [],
            // Ideas the debate set aside that the person may keep anyway (hypotheses gate).
            keepable: Array.isArray(raw.keepable) ? raw.keepable : [],
            ...(Array.isArray(raw.selection) ? { selection: raw.selection } : {}),
            ...(raw.review ? { review: raw.review } : {}),
            ...(raw.advice ? { advice: raw.advice } : {}),
            ...(raw.plan ? { plan: raw.plan } : {}),
          };
          // The test plan shows on the experiment screen while it waits for approval.
          if (raw.plan) {
            const x = content(state, event, "experiment") ?? latest(state, "experiment");
            if (x && !x.planLocked) x.experimentPlan = raw.plan;
          }
        }
        break;
      }
      case "gate.resolved": {
        const payload = event.payload as {
          gate_id?: string;
          summary?: string;
          answer?: { note?: string; dropped?: string[]; option_id?: string };
          option_id?: string;
          dropped?: string[];
          note?: string;
        };
        const kind = state.gate?.kind ?? "screen";
        const gateId = payload.gate_id ?? state.gate?.id;
        // The platform records an answer the moment it is given; the engine may report it again.
        if (gateId && state.decisions.some((d) => d.gateId === gateId)) {
          if (state.gate?.id === gateId) state.gate = null;
          break;
        }
        state.gate = null;
        // The run goes on once the stop is answered, even before the engine says so.
        if (state.lifecycle === "awaiting_review") state.lifecycle = "running";
        const answerNote = payload.answer?.note ?? payload.note ?? undefined;
        const answerDropped = payload.answer?.dropped ?? payload.dropped ?? [];
        const optionId = payload.answer?.option_id ?? payload.option_id;
        const summary = payload.summary ?? resolvedText(kind, optionId);
        const item = {
          seq: event.seq,
          actor: "you" as const,
          text: summary,
          kind: "decision" as const,
          stageKey: event.stage_key,
          note: answerNote,
          gateId,
          gateKind: kind,
          option: payload.answer?.option_id ?? payload.option_id,
        };
        state.decisions.push(item);
        state.feed.push(item);
        if (answerDropped.length > 0) {
          if (kind === "screen") {
            const c = content(state, event, "screen");
            if (c) c.dropped = answerDropped;
          } else {
            // Hypotheses are also picked when the run is accepted, on the last stage.
            const h = content(state, event, "hypothesize") ?? latest(state, "hypothesize");
            if (h) h.dropped = answerDropped;
          }
        }
        break;
      }
    }
    // Time spent in a stage ends with its last piece of work, not with the person's answer at its stop.
    const own = event.stage_key ? state.stages[event.stage_key] : undefined;
    if (own && !event.type.startsWith("gate.") && event.type !== "stage.completed") own.workedUntil = event.ts;
  });
}

/** The two answers a test plan takes, when the backend sent none. */
const PLAN_OPTIONS: Gate["options"] = [
  {
    id: "approve",
    label: "Approve the plan",
    description: "Lock the plan and let the model write the experiment.",
    leads_to: "The experiment runs in the sandbox",
    confirm_label: "Approve and run",
    recommended: true,
  },
  {
    id: "reject",
    label: "Reject the plan",
    description: "Nothing runs. The experiment run ends here.",
    leads_to: "The run is stopped",
    confirm_label: "Reject the plan",
  },
];

/** What an answer at a stop did, when the backend sent no summary of it. */
function resolvedText(kind: GateKind, optionId: string | undefined) {
  const approved = optionId === "approve";
  if (kind === "plan") return approved ? "Approved the test plan." : "Rejected the test plan.";
  if (kind === "screen" && approved) return "Approved shortlist.";
  return approved ? "Approved." : "Gate resolved.";
}

export function decisionText(decision: "proceed" | "refine" | "pivot") {
  if (decision === "proceed") return "Decided to write it up.";
  if (decision === "refine") return "Decided to rerun the experiments.";
  return "Decided to try new hypotheses.";
}

export function replayRunEvents(runId: string, events: readonly RunEvent[]): RunState {
  return events.reduce(applyRunEvent, initialRunState(runId));
}
