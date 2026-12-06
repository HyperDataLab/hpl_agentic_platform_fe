import apiService from "../core";
import { runPath } from "../request";
import { type RunItem, toRunItem } from "./fetch-runs";
import type { WorkerRun } from "./worker-store";

export type ExternalDesign = "paired" | "independent";
export type ExternalDataOrigin = "real" | "public_dataset" | "synthetic";
/** What the hypothesis predicts for treatment − baseline. */
export type ExternalPrediction = "> 0" | "< 0" | "≠ 0";

/**
 * Results of an experiment run outside the platform, for one hypothesis of a completed research run (upload contract
 * v1). `values` or `summary` hold the numbers, never both; `values` may be left out when a CSV file is sent with it.
 */
export interface ExternalUpload {
  schema_version: 1;
  kind: "external_results";
  /** A hypothesis of the research run, such as `H1`, or else a new one in `hypothesis`. */
  hypothesis_id?: string;
  hypothesis?: { statement: string; prediction: string; falsification_text: string };
  metric: string;
  /** Required: `unitless` when the metric has none. */
  unit: string;
  arms: { baseline: string; treatment: string };
  design: ExternalDesign | string;
  method_description: string;
  data_origin: ExternalDataOrigin | string;
  dataset_description: string;
  tool?: string;
  code_url?: string;
  /**
   * Raw values. Paired: `{ units?, baseline, treatment }` of equal lengths; independent: `{ baseline, treatment }`. Sent
   * as the person's file has them: the worker checks every number.
   */
  values?: unknown;
  /** `{ baseline: { n, mean, sd }, treatment: { n, mean, sd } }` or `{ estimate, ci_low, ci_high, ci_level, n? }`. */
  summary?: unknown;
}

/** A figure to upload with the results: a PNG or SVG file of up to 2 MB, and its caption. */
export interface ExternalFigure {
  file: File;
  caption: string;
}

/** What goes with the upload object: a CSV of values instead of `values`, and figures. */
export interface ExternalUploadFiles {
  values?: File | null;
  figures?: ExternalFigure[];
}

/** One external run the worker created, complete with its verdict. */
export interface ExternalRunCreated {
  run_id: string;
  /** The package's confirmatory analysis the run judges; the one analysis of a simple upload. */
  analysis_id: string;
  hypothesis_id: string;
  verdict: string;
}

/**
 * What an upload created: one external run per confirmatory analysis with a primary comparison of the package (a
 * simple upload is turned into a package with one such analysis, so it gives one run).
 */
export interface ExternalUploadResult {
  erp_id: string;
  runs: ExternalRunCreated[];
  reused: boolean;
}

export const MAX_FIGURES = 4;
export const MAX_FIGURE_BYTES = 2 * 1024 * 1024;

const externalResultsPath = (projectId: string, researchRunId: string) =>
  `${runPath(projectId, researchRunId)}/external-results`;

export function figureContentType(file: File): "image/png" | "image/svg+xml" | undefined {
  if (file.type) return file.type === "image/png" || file.type === "image/svg+xml" ? file.type : undefined;
  if (/\.png$/i.test(file.name)) return "image/png";
  if (/\.svg$/i.test(file.name)) return "image/svg+xml";
}

/**
 * The request body: the upload as JSON when there are no files, or else `multipart/form-data` with the upload as a
 * JSON string in `upload`, the CSV in `values`, the figures in `figures` and their captions as a JSON list.
 */
export function toUploadBody(upload: ExternalUpload, files: ExternalUploadFiles = {}): ExternalUpload | FormData {
  const figures = files.figures ?? [];
  if (!files.values && figures.length === 0) return upload;
  const form = new FormData();
  const { values, ...header } = upload;
  form.append("upload", JSON.stringify(files.values ? header : { ...header, values }));
  if (files.values) form.append("values", files.values, files.values.name);
  for (const { file } of figures) {
    const contentType = figureContentType(file);
    const part = !file.type && contentType ? new Blob([file], { type: contentType }) : file;
    form.append("figures", part, file.name);
  }
  if (figures.length) form.append("captions", JSON.stringify(figures.map((figure) => figure.caption)));
  return form;
}

/** Figures and a CSV can take longer than a plain call. */
const UPLOAD_TIMEOUT = 120_000;

async function postUpload(
  projectId: string,
  researchRunId: string,
  body: Record<string, unknown> | ExternalUpload | FormData,
  idempotencyKey: string,
): Promise<ExternalUploadResult> {
  const response = await apiService.post<Omit<ExternalUploadResult, "reused">>(
    externalResultsPath(projectId, researchRunId),
    body,
    { timeout: UPLOAD_TIMEOUT, headers: { "Idempotency-Key": idempotencyKey } },
  );
  return { ...response.data, reused: response.status === 200 };
}

/**
 * Results of experiments run outside the platform for a completed research run: an Experiment Result Package, or the
 * simple upload for one hypothesis.
 */
export const fetchExternalResults = {
  /** Uploads simple results; the worker answers with the new external run, already completed. */
  upload: (
    projectId: string,
    researchRunId: string,
    upload: ExternalUpload,
    idempotencyKey: string,
    files?: ExternalUploadFiles,
  ) => postUpload(projectId, researchRunId, toUploadBody(upload, files), idempotencyKey),
  /** Uploads an Experiment Result Package (`platform.experiment_result/v1`) as it is, as the JSON body. */
  uploadErp: (projectId: string, researchRunId: string, erp: Record<string, unknown>, idempotencyKey: string) =>
    postUpload(projectId, researchRunId, erp, idempotencyKey),
  /** The external runs of one research run. */
  list: async (projectId: string, researchRunId: string, signal?: AbortSignal): Promise<RunItem[]> =>
    (
      await apiService.get<{ runs: WorkerRun[] }>(externalResultsPath(projectId, researchRunId), undefined, { signal })
    ).data.runs.map((run) => toRunItem(projectId, run)),
};
