import type {
  ExternalDataOrigin,
  ExternalDesign,
  ExternalPrediction,
  ExternalUpload,
} from "@/lib/api/services/fetch-external-results";
import {
  type Comparison,
  checkErp,
  type DecisionRule,
  ERP_SCHEMA,
  type Erp,
  type ErpCounts,
  erpCounts,
  type HypothesisPlan,
  type MetricDefinition,
} from "@/lib/erp/erp";
import { isVerdictLabel, VERDICT_LABEL_TEXT } from "@/lib/run-stream/verdict-label";
import { ApiError } from "@/types/api";

/** A problem found in the browser, or one the worker sent, with the upload path it belongs to when known. */
export interface UploadProblem {
  field?: string;
  message: string;
}

/** The hypothesis select's value for a hypothesis written here rather than picked from the run. */
export const NEW_HYPOTHESIS = "__new__";

export const PREDICTIONS: { value: ExternalPrediction; label: string }[] = [
  { value: "> 0", label: "> 0 · treatment higher than baseline" },
  { value: "< 0", label: "< 0 · treatment lower than baseline" },
  { value: "≠ 0", label: "≠ 0 · treatment differs from baseline" },
];

export const DATA_ORIGINS: { value: ExternalDataOrigin; label: string }[] = [
  { value: "real", label: "Real data" },
  { value: "public_dataset", label: "Public dataset" },
  { value: "synthetic", label: "Synthetic data" },
];

/** What the upload form holds; every field is text, as typed. */
export interface UploadForm {
  /** A hypothesis id of the research run, or `NEW_HYPOTHESIS`. */
  hypothesis: string;
  statement: string;
  prediction: ExternalPrediction;
  falsification_text: string;
  metric: string;
  unit: string;
  arm_baseline: string;
  arm_treatment: string;
  design: ExternalDesign;
  data_origin: ExternalDataOrigin | "";
  dataset_description: string;
  method_description: string;
  tool: string;
  code_url: string;
}

export type UploadField = keyof UploadForm | "figures" | "values";

export const emptyUploadForm = (hypothesis = ""): UploadForm => ({
  hypothesis,
  statement: "",
  prediction: "> 0",
  falsification_text: "",
  metric: "",
  unit: "",
  arm_baseline: "",
  arm_treatment: "",
  design: "paired",
  data_origin: "",
  dataset_description: "",
  method_description: "",
  tool: "",
  code_url: "",
});

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const str = (value: unknown) => (typeof value === "string" ? value : undefined);

/** An upload JSON file, read in the browser: the object, or what kept it from being read. */
export interface UploadDoc {
  doc: Record<string, unknown> | null;
  problems: UploadProblem[];
}

export function readUploadJson(text: string): UploadDoc {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    return { doc: null, problems: [{ message: `The JSON file can't be read: ${(error as Error).message}` }] };
  }
  const doc = record(parsed);
  if (!doc) return { doc: null, problems: [{ message: "The JSON file must hold one object." }] };
  const problems: UploadProblem[] = [];
  if (doc.kind !== undefined && doc.kind !== "external_results")
    problems.push({ field: "kind", message: 'kind must be "external_results".' });
  if (doc.schema_version !== undefined && doc.schema_version !== 1)
    problems.push({ field: "schema_version", message: "schema_version must be 1." });
  if (doc.values !== undefined && doc.summary !== undefined)
    problems.push({ field: "values", message: "Give values or summary, not both." });
  return { doc, problems };
}

/**
 * Fills the form from an upload JSON file: what the file states replaces what the form holds, the rest stays. A
 * hypothesis id is picked as it is; a new hypothesis fills the hypothesis fields.
 */
export function formFromUpload(doc: Record<string, unknown>, form: UploadForm): UploadForm {
  const next = { ...form };
  const take = (key: keyof UploadForm, value: unknown) => {
    const text = str(value);
    if (text !== undefined) (next as Record<string, string>)[key] = text;
  };
  const hypothesis = record(doc.hypothesis);
  if (str(doc.hypothesis_id)) next.hypothesis = str(doc.hypothesis_id) as string;
  else if (hypothesis) {
    next.hypothesis = NEW_HYPOTHESIS;
    take("statement", hypothesis.statement);
    take("falsification_text", hypothesis.falsification_text);
    const prediction = str(hypothesis.prediction)?.replace("!=", "≠").trim();
    if (PREDICTIONS.some((p) => p.value === prediction)) next.prediction = prediction as ExternalPrediction;
  }
  take("metric", doc.metric);
  take("unit", doc.unit);
  const arms = record(doc.arms);
  if (arms) {
    take("arm_baseline", arms.baseline);
    take("arm_treatment", arms.treatment);
  }
  if (doc.design === "paired" || doc.design === "independent") next.design = doc.design;
  if (DATA_ORIGINS.some((o) => o.value === doc.data_origin)) next.data_origin = doc.data_origin as ExternalDataOrigin;
  take("dataset_description", doc.dataset_description);
  take("method_description", doc.method_description);
  take("tool", doc.tool);
  take("code_url", doc.code_url);
  return next;
}

/** The upload object the worker takes, from the form and the numbers of the JSON file (when no CSV replaces them). */
export function buildUpload(form: UploadForm, numbers: { values?: unknown; summary?: unknown } = {}): ExternalUpload {
  const t = (value: string) => value.trim();
  const fresh = form.hypothesis === NEW_HYPOTHESIS;
  return {
    schema_version: 1,
    kind: "external_results",
    ...(fresh
      ? {
          hypothesis: {
            statement: t(form.statement),
            prediction: form.prediction,
            falsification_text: t(form.falsification_text),
          },
        }
      : { hypothesis_id: t(form.hypothesis) }),
    metric: t(form.metric),
    unit: t(form.unit),
    arms: { baseline: t(form.arm_baseline), treatment: t(form.arm_treatment) },
    design: form.design,
    method_description: t(form.method_description),
    data_origin: form.data_origin,
    dataset_description: t(form.dataset_description),
    ...(t(form.tool) ? { tool: t(form.tool) } : {}),
    ...(t(form.code_url) ? { code_url: t(form.code_url) } : {}),
    ...(numbers.values !== undefined ? { values: numbers.values } : {}),
    ...(numbers.summary !== undefined ? { summary: numbers.summary } : {}),
  };
}

// ---------- CSV ----------

const MAX_CSV_ROWS = 100_000;
// The default field size limit of the engine's Python CSV reader.
const MAX_CSV_FIELD_SIZE = 131_072;

/** Matches Python's strict CSV reader, including blank records and physical lines for syntax errors. */
function* parseCsv(text: string): Generator<string[] | { invalidLine: number }> {
  let row: string[] = [];
  let cell = "";
  let size = 0;
  let lineNumber = 0;
  let state: "start" | "unquoted" | "quoted" | "closed" = "start";
  for (const [line, content, ending] of text.replace(/^\uFEFF/, "").matchAll(/([^\r\n]*)(\r\n|[\r\n]|$)/g)) {
    if (!line) break;
    lineNumber++;
    for (const char of content) {
      if (state === "quoted") {
        if (char === '"') {
          state = "closed";
          continue;
        }
      } else if (char === ",") {
        row.push(cell);
        cell = "";
        size = 0;
        state = "start";
        continue;
      } else if (char === '"' && state !== "unquoted") {
        const escaped = state === "closed";
        state = "quoted";
        if (!escaped) continue;
      } else if (state === "closed") {
        yield { invalidLine: lineNumber };
        return;
      } else {
        state = "unquoted";
      }
      cell += char;
      if (++size > MAX_CSV_FIELD_SIZE) {
        yield { invalidLine: lineNumber };
        return;
      }
    }
    if (state === "quoted") {
      size += ending.length;
      if (size > MAX_CSV_FIELD_SIZE) {
        yield { invalidLine: lineNumber };
        return;
      }
      cell += ending;
      continue;
    }
    yield row.length || state !== "start" ? [...row, cell] : [];
    row = [];
    cell = "";
    size = 0;
    state = "start";
  }
  if (state === "quoted") yield { invalidLine: lineNumber };
}

type CsvValue = number | string;

/** Raw values as a file gives them: numbers where a cell is one, the cell's text where it is not. */
export interface RawValues {
  units?: string[];
  baseline: CsvValue[];
  treatment: CsvValue[];
}

const cellValue = (cell: string): CsvValue => {
  const trimmed = cell.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
  if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(trimmed)) return cell;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : cell;
};

/**
 * Reads a CSV of values. Paired: columns `unit,baseline,treatment` (unit optional); independent: `arm,value` with arm
 * `baseline` or `treatment`. Cells that are not numbers are kept as text, so the preview can point at them.
 */
export function valuesFromCsv(text: string, design: ExternalDesign): { values: RawValues; problems: UploadProblem[] } {
  const rows = parseCsv(text);
  const header = rows.next().value;
  const values: RawValues = { baseline: [], treatment: [] };
  const problems: UploadProblem[] = [];
  const addProblem = (field: string, message: string) => problems.push({ field, message });
  if (header && !Array.isArray(header)) {
    addProblem(`files.csv[${header.invalidLine}]`, "invalid CSV row");
    return { values, problems };
  }
  const headers =
    design === "independent"
      ? [["arm", "value"]]
      : [
          ["baseline", "treatment"],
          ["unit", "baseline", "treatment"],
        ];
  if (
    !header ||
    !headers.some((expected) => expected.length === header.length && expected.every((name, i) => name === header[i]))
  ) {
    addProblem("files.csv", `expected CSV header ${headers.map((names) => names.join(",")).join(" or ")}`);
    return { values, problems };
  }
  if (header[0] === "unit") values.units = [];
  let rowNumber = 0;
  for (const row of rows) {
    if (!Array.isArray(row)) {
      addProblem(`files.csv[${row.invalidLine}]`, "invalid CSV row");
      break;
    }
    if (++rowNumber > MAX_CSV_ROWS) {
      addProblem("files.csv", `must contain at most ${MAX_CSV_ROWS} data rows`);
      break;
    }
    if (row.length !== header.length) {
      addProblem(`files.csv[${rowNumber}]`, `expected ${header.length} columns`);
      continue;
    }
    if (design === "independent") {
      const [arm, value] = row;
      if (arm === "baseline" || arm === "treatment") values[arm].push(cellValue(value));
      else addProblem(`files.csv[${rowNumber}].arm`, "must be baseline or treatment");
    } else {
      values.units?.push(row[0]);
      values.baseline.push(cellValue(row[row.length - 2]));
      values.treatment.push(cellValue(row[row.length - 1]));
    }
  }
  return { values, problems };
}

// ---------- preview ----------

export interface ArmPreview {
  /** Observations given, numbers or not. */
  n: number;
  /** Mean of the numbers among them; null when there are none. */
  mean: number | null;
}

export interface ValuesPreview {
  kind: "values";
  design: ExternalDesign;
  baseline: ArmPreview;
  treatment: ArmPreview;
  /** Paired: pairs given. */
  pairs: number | null;
  columns: string[];
  /** The first rows, as text. */
  rows: string[][];
  problems: UploadProblem[];
}

export interface SummaryPreview {
  kind: "summary";
  /** Per arm, when the summary gives n, mean and sd. */
  arms: {
    baseline: { n: unknown; mean: unknown; sd: unknown };
    treatment: { n: unknown; mean: unknown; sd: unknown };
  } | null;
  /** When the summary gives an estimate and its interval. */
  interval: { estimate: unknown; ci_low: unknown; ci_high: unknown; ci_level: unknown; n: unknown } | null;
  problems: UploadProblem[];
}

export type NumbersPreview = ValuesPreview | SummaryPreview;

const PREVIEW_ROWS = 5;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const shown = (value: unknown) => {
  if (value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
};

function arm(list: unknown, name: "baseline" | "treatment", problems: UploadProblem[]): unknown[] {
  if (list === undefined) {
    problems.push({ field: `values.${name}`, message: `${name} values are missing.` });
    return [];
  }
  if (!Array.isArray(list)) {
    problems.push({ field: `values.${name}`, message: `${name} must be a list of numbers.` });
    return [];
  }
  list.forEach((value, i) => {
    if (!isNumber(value))
      problems.push({
        field: `values.${name}[${i}]`,
        message: `${name}[${i}] is ${shown(value) || "empty"}, not a number.`,
      });
  });
  if (list.length < 2)
    problems.push({ field: `values.${name}`, message: `${name} needs at least 2 values (it has ${list.length}).` });
  return list;
}

const meanOf = (list: unknown[]) => {
  const numbers = list.filter(isNumber);
  return numbers.length ? numbers.reduce((sum, x) => sum + x, 0) / numbers.length : null;
};

/** Counts, means and the first rows of raw values, with the problems a browser can see. The worker has the last word. */
export function previewValues(raw: unknown, design: ExternalDesign): ValuesPreview {
  const problems: UploadProblem[] = [];
  const values = record(raw) ?? {};
  if (!record(raw))
    problems.push({ field: "values", message: "values must be an object with baseline and treatment." });
  const baseline = arm(values.baseline, "baseline", problems);
  const treatment = arm(values.treatment, "treatment", problems);
  const units = Array.isArray(values.units) ? values.units : null;
  if (design === "paired") {
    if (baseline.length !== treatment.length)
      problems.push({
        field: "values",
        message: `Paired values need as many baseline as treatment values (${baseline.length} and ${treatment.length}).`,
      });
    if (units && units.length !== baseline.length)
      problems.push({
        field: "values.units",
        message: `There are ${units.length} units for ${baseline.length} pairs.`,
      });
    if (units && new Set(units.map(shown)).size !== units.length)
      problems.push({ field: "values.units", message: "Units must be unique." });
  } else if (values.units !== undefined)
    problems.push({ field: "values.units", message: "Units belong to a paired design." });
  const pairs = Math.max(baseline.length, treatment.length);
  const rows =
    design === "paired"
      ? Array.from({ length: Math.min(pairs, PREVIEW_ROWS) }, (_, i) => [
          ...(units ? [shown(units[i])] : []),
          shown(baseline[i]),
          shown(treatment[i]),
        ])
      : [
          ...baseline.map((value) => ["baseline", shown(value)]),
          ...treatment.map((value) => ["treatment", shown(value)]),
        ].slice(0, PREVIEW_ROWS);
  return {
    kind: "values",
    design,
    baseline: { n: baseline.length, mean: meanOf(baseline) },
    treatment: { n: treatment.length, mean: meanOf(treatment) },
    pairs: design === "paired" ? pairs : null,
    columns: design === "paired" ? [...(units ? ["unit"] : []), "baseline", "treatment"] : ["arm", "value"],
    rows,
    problems,
  };
}

/** What a summary gives, with the numbers that are not numbers. */
export function previewSummary(raw: unknown): SummaryPreview {
  const problems: UploadProblem[] = [];
  const summary = record(raw);
  if (!summary)
    return {
      kind: "summary",
      arms: null,
      interval: null,
      problems: [{ field: "summary", message: "summary must be an object." }],
    };
  const check = (path: string, value: unknown, optional = false) => {
    if (optional && value === undefined) return;
    if (!isNumber(value))
      problems.push({ field: `summary.${path}`, message: `${path} is ${shown(value) || "missing"}, not a number.` });
  };
  const b = record(summary.baseline);
  const t = record(summary.treatment);
  if (b || t) {
    for (const [name, part] of [
      ["baseline", b],
      ["treatment", t],
    ] as const)
      for (const key of ["n", "mean", "sd"]) check(`${name}.${key}`, part?.[key]);
    return {
      kind: "summary",
      arms: {
        baseline: { n: b?.n, mean: b?.mean, sd: b?.sd },
        treatment: { n: t?.n, mean: t?.mean, sd: t?.sd },
      },
      interval: null,
      problems,
    };
  }
  for (const key of ["estimate", "ci_low", "ci_high", "ci_level"]) check(key, summary[key]);
  check("n", summary.n, true);
  return {
    kind: "summary",
    arms: null,
    interval: {
      estimate: summary.estimate,
      ci_low: summary.ci_low,
      ci_high: summary.ci_high,
      ci_level: summary.ci_level,
      n: summary.n,
    },
    problems,
  };
}

// ---------- server errors ----------

const FORM_FIELDS: Record<string, UploadField> = {
  hypothesis_id: "hypothesis",
  hypothesis: "hypothesis",
  "hypothesis.statement": "statement",
  "hypothesis.prediction": "prediction",
  "hypothesis.falsification_text": "falsification_text",
  metric: "metric",
  unit: "unit",
  arms: "arm_baseline",
  "arms.baseline": "arm_baseline",
  "arms.treatment": "arm_treatment",
  design: "design",
  data_origin: "data_origin",
  dataset_description: "dataset_description",
  method_description: "method_description",
  tool: "tool",
  code_url: "code_url",
};

export interface SplitErrors {
  /** Problems shown next to the form field they name. */
  fields: Partial<Record<UploadField, string[]>>;
  /** The rest, inside values or summary, or of no field: shown as a list. */
  rest: UploadProblem[];
}

/** Maps the worker's field errors to the controls that can address them. */
export function splitFieldErrors(errors: readonly UploadProblem[], existingHypothesis = false): SplitErrors {
  const fields: SplitErrors["fields"] = {};
  const rest: UploadProblem[] = [];
  for (const error of errors) {
    const path = (error.field ?? "").replace(/^upload\./, "").replace(/^files\./, "");
    let field: UploadField | undefined = FORM_FIELDS[path];
    if (/^(figures|captions)(\[|\.|$)/.test(path)) field = "figures";
    else if (/^csv(\[|\.|$)/.test(path)) field = "values";
    else if (existingHypothesis && path.startsWith("hypothesis.")) field = "hypothesis";
    if (field) fields[field] = [...(fields[field] ?? []), error.message];
    else rest.push(error.field ? { field: path, message: error.message } : { message: error.message });
  }
  return { fields, rest };
}

const FALLBACK: Record<string, string> = {
  INVALID_UPLOAD: "The upload has problems.",
  HYPOTHESIS_NOT_FOUND:
    "This research run has no hypothesis with that id. Pick one of its hypotheses or write a new one.",
  RUN_NOT_COMPLETED: "The research run has not completed yet. Upload results once it has finished.",
  NOT_A_RESEARCH_RUN: "Results can only be uploaded for a research run.",
};

/**
 * The toast for a failed upload: the worker's message when it sent one, or else a plain sentence for the error code.
 * A 413 always names the size limits, since the edge may answer it without a body.
 */
export function uploadErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "The results could not be uploaded. Please try again.";
  if (error.status === 413) return "The upload is too large: up to 8 MB in all, and 2 MB per figure.";
  const fallback = FALLBACK[error.code];
  // A bare code (`{ error: "run_not_completed" }`) comes back as the message: it is no sentence.
  const sentence = error.message && error.message.toUpperCase() !== error.code ? error.message : null;
  if (fallback) return sentence ?? fallback;
  return error.message || "The results could not be uploaded. Please try again.";
}

// ---------- Experiment Result Package (ERP v1) ----------

/** Whether an uploaded JSON is an Experiment Result Package rather than the simple upload. */
export const isErpDoc = (doc: Record<string, unknown> | null): boolean => doc?.schema === ERP_SCHEMA;

/** The parts of a package `checkErp` walks: each must be there, as an object or a list, before it can run. */
const ERP_PARTS: [path: string, kind: "object" | "list"][] = [
  ["protocol", "object"],
  ["protocol.specification", "object"],
  ...(["units", "factors", "inputs", "treatments", "metrics", "hypotheses", "analyses"] as const).map(
    (part) => [`protocol.specification.${part}`, "list"] as [string, "list"],
  ),
  ["protocol.amendments", "list"],
  ["protocol.deviations", "list"],
  ["design", "object"],
  ["design.jobs", "list"],
  ["design.randomization", "object"],
  ["design.randomization.splits", "list"],
  ["execution", "object"],
  ["execution.runs", "list"],
  ["execution.attempts", "list"],
  ["execution.resource_usage", "list"],
  ["results", "object"],
  ...(["observations", "descriptives", "comparisons", "checks", "flags", "failures", "added_analyses"] as const).map(
    (part) => [`results.${part}`, "list"] as [string, "list"],
  ),
  ["artifacts", "list"],
  ["figures", "list"],
  ["provenance", "object"],
  ["provenance.data", "list"],
  ["provenance.code", "list"],
  ["provenance.environments", "list"],
  ["quality", "object"],
  ["quality.gates", "list"],
  ["quality.assurance", "object"],
  ["quality.validation", "object"],
  ["quality.validation.missing_items", "list"],
  ["quality.validation.checksum_failures", "list"],
  ["quality.validation.warnings", "list"],
];

const at = (doc: unknown, path: string) => path.split(".").reduce<unknown>((value, key) => record(value)?.[key], doc);

export interface ErpHypothesisRow {
  id: string;
  statement: string;
  status: HypothesisPlan["status"];
  reason: string | null;
  /** The research run has a hypothesis with this id; any other id becomes a new hypothesis. */
  inRun: boolean;
}

export interface ErpAnalysisRow {
  id: string;
  hypothesis_ids: string[];
  metric: string;
  /** The comparison the analysis is judged on; null when it has none. */
  primary: Pick<
    Comparison,
    "comparison_id" | "label" | "estimate" | "ci_low" | "ci_high" | "ci_level" | "method"
  > | null;
  /** The decision rule in words. */
  decision: string;
}

export interface ErpPreview {
  erp_id: string;
  version: number | null;
  status: string;
  title: string;
  counts: ErpCounts | null;
  hypotheses: ErpHypothesisRow[];
  /** Confirmatory analyses: each with a primary comparison becomes one external run. */
  analyses: ErpAnalysisRow[];
  /** A partial package's missing items and warnings, which become limitations. */
  missing: number;
  warnings: number;
  problems: UploadProblem[];
}

/** A decision rule in words: target − control against the null value, in the planned direction. */
export function decisionText(rule: DecisionRule | null, metric?: Pick<MetricDefinition, "direction"> | null): string {
  if (!rule)
    return `By the interval alone, in the direction the metric prefers${metric ? ` (${metric.direction})` : ""}`;
  // An uploaded file can hold anything here; the preview says so instead of guessing a sign.
  const direction: unknown = rule.direction;
  if (direction !== "greater" && direction !== "less")
    return `No valid direction (${JSON.stringify(direction ?? null)}), so no decision`;
  const sign = rule.direction === "greater" ? ">" : "<";
  const effect = rule.min_effect == null ? "" : `, by at least ${rule.min_effect}`;
  return `target − control ${sign} ${rule.null_value}${effect}`;
}

/**
 * What a package holds, read in the browser with `checkErp`: counts, hypotheses, confirmatory analyses with their
 * primary comparison and decision rule, and the problems. The worker checks it again and has the last word.
 */
/** A statement compared as the worker compares it: Unicode-normalised, case-folded, punctuation as spaces. */
export function normalStatement(statement: string): string {
  return statement.normalize("NFKC").toLowerCase().replace(/\p{P}/gu, " ").split(/\s+/).filter(Boolean).join(" ");
}

/** A run hypothesis: its id, and its statement when known (the id alone is not enough to be the same hypothesis). */
export type RunHypothesisRef = string | { id: string; statement: string };

/** Problems the worker would report for a confirmatory analysis's metric and decision rule. */
function analysisProblems(erp: Erp): UploadProblem[] {
  const problems: UploadProblem[] = [];
  const metrics = new Set(erp.protocol.specification.metrics.map((m) => m.metric_id));
  erp.protocol.specification.analyses.forEach((a, i) => {
    const at = `protocol.specification.analyses[${i}]`;
    if (typeof a.metric_id !== "string" || !a.metric_id)
      problems.push({ field: `${at}.metric_id`, message: "metric_id is required." });
    else if (!metrics.has(a.metric_id))
      problems.push({ field: `${at}.metric_id`, message: "metric_id names no metric of the package." });
    const rule = a.decision as unknown as Record<string, unknown> | null | undefined;
    if (rule == null) return;
    if (rule.direction !== "greater" && rule.direction !== "less")
      problems.push({
        field: `${at}.decision.direction`,
        message: "direction must be 'greater' or 'less'.",
      });
    if (typeof rule.null_value !== "number" || !Number.isFinite(rule.null_value))
      problems.push({ field: `${at}.decision.null_value`, message: "null_value must be a number." });
    if (rule.min_effect != null && (typeof rule.min_effect !== "number" || !(rule.min_effect >= 0)))
      problems.push({
        field: `${at}.decision.min_effect`,
        message: "min_effect must be a number of 0 or more.",
      });
  });
  return problems;
}

export function previewErp(doc: Record<string, unknown>, runHypotheses: readonly RunHypothesisRef[] = []): ErpPreview {
  const problems: UploadProblem[] = [];
  for (const [path, kind] of ERP_PARTS) {
    const value = at(doc, path);
    const ok = kind === "list" ? Array.isArray(value) : record(value) !== null;
    if (!ok)
      problems.push({ field: path, message: `${path} is missing or not ${kind === "list" ? "a list" : "an object"}.` });
  }
  const base: ErpPreview = {
    erp_id: str(doc.erp_id) ?? "",
    version: typeof doc.version === "number" ? doc.version : null,
    status: str(doc.status) ?? "",
    title: str(at(doc, "protocol.specification.title")) ?? "",
    counts: null,
    hypotheses: [],
    analyses: [],
    missing: 0,
    warnings: 0,
    problems,
  };
  if (problems.length) return base;
  const erp = doc as unknown as Erp;
  try {
    for (const message of checkErp(erp)) problems.push({ field: "erp", message });
    problems.push(...analysisProblems(erp));
    const spec = erp.protocol.specification;
    const comparisons = erp.results.comparisons;
    const metrics = new Map(spec.metrics.map((m) => [m.metric_id, m]));
    const analyses = spec.analyses
      .filter((a) => a.analysis_class === "confirmatory")
      .map((a) => {
        const primary = comparisons.find((c) => c.analysis_id === a.analysis_id && c.role === "primary") ?? null;
        const metric = metrics.get(a.metric_id);
        return {
          id: a.analysis_id,
          hypothesis_ids: a.hypothesis_ids,
          metric: metric ? `${metric.name}${metric.unit ? ` (${metric.unit})` : ""}` : a.metric_id,
          primary: primary && {
            comparison_id: primary.comparison_id,
            label: primary.label,
            estimate: primary.estimate,
            ci_low: primary.ci_low,
            ci_high: primary.ci_high,
            ci_level: primary.ci_level,
            method: primary.method,
          },
          decision: decisionText(a.decision, metric),
        };
      });
    if (!analyses.some((a) => a.primary))
      problems.push({
        field: "erp",
        message: "No confirmatory analysis has a primary comparison: there is nothing to judge.",
      });
    if (erp.status === "blocked") problems.push({ field: "status", message: "A blocked package can't be uploaded." });
    return {
      ...base,
      counts: erpCounts(erp),
      hypotheses: spec.hypotheses.map((h) => ({
        id: h.hypothesis_id,
        statement: h.statement,
        status: h.status,
        reason: h.reason,
        inRun: inRun(runHypotheses, h.hypothesis_id, h.statement),
      })),
      analyses,
      missing: erp.quality.validation.missing_items.length,
      warnings: erp.quality.validation.warnings.length,
      problems,
    };
  } catch (error) {
    problems.push({ field: "erp", message: `The package can't be checked: ${(error as Error).message}` });
    return base;
  }
}

/** The worker keeps a package's hypothesis id only for the run's hypothesis of that id with the same statement. */
function inRun(run: readonly RunHypothesisRef[], id: string, statement: string): boolean {
  return run.some((h) =>
    typeof h === "string" ? h === id : h.id === id && normalStatement(h.statement) === normalStatement(statement),
  );
}

/** The words of a verdict the worker sends back for a new external run. */
export function uploadedVerdictText(verdict: string): string {
  if (isVerdictLabel(verdict)) return VERDICT_LABEL_TEXT[verdict];
  if (verdict === "supported") return "Supported";
  if (verdict === "not_supported") return "Not supported";
  return verdict;
}
