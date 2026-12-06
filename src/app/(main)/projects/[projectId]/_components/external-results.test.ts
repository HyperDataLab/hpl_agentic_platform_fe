import { AxiosHeaders } from "axios";
import { describe, expect, it, vi } from "vitest";

import apiService from "@/lib/api/core";
import { fetchExperiments } from "@/lib/api/services/fetch-experiments";
import { fetchExternalResults, figureContentType, toUploadBody } from "@/lib/api/services/fetch-external-results";
import { ApiError } from "@/types/api";

import {
  buildUpload,
  decisionText,
  emptyUploadForm,
  formFromUpload,
  isErpDoc,
  NEW_HYPOTHESIS,
  previewErp,
  previewSummary,
  previewValues,
  readUploadJson,
  splitFieldErrors,
  uploadErrorMessage,
  uploadedVerdictText,
  valuesFromCsv,
} from "./external-results";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const example = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../../../../public/examples/external-results/${name}`, import.meta.url)),
    "utf8",
  );

describe("upload JSON", () => {
  it("reads an object and fills the form from it", () => {
    const { doc, problems } = readUploadJson(
      JSON.stringify({
        schema_version: 1,
        kind: "external_results",
        hypothesis_id: "H2",
        metric: "accuracy",
        unit: "pp",
        arms: { baseline: "A", treatment: "B" },
        design: "independent",
        data_origin: "real",
        tool: "R 4.4",
      }),
    );
    expect(problems).toEqual([]);
    const form = formFromUpload(doc ?? {}, { ...emptyUploadForm("H1"), method_description: "kept" });
    expect(form).toMatchObject({
      hypothesis: "H2",
      metric: "accuracy",
      unit: "pp",
      arm_baseline: "A",
      arm_treatment: "B",
      design: "independent",
      data_origin: "real",
      tool: "R 4.4",
      method_description: "kept",
    });
  });

  it("takes a new hypothesis and accepts != for ≠", () => {
    const { doc } = readUploadJson(
      `\uFEFF${JSON.stringify({ hypothesis: { statement: "S", prediction: "!= 0", falsification_text: "F" } })}`,
    );
    expect(formFromUpload(doc ?? {}, emptyUploadForm())).toMatchObject({
      hypothesis: NEW_HYPOTHESIS,
      statement: "S",
      prediction: "≠ 0",
      falsification_text: "F",
    });
  });

  it("says why a file can't be used", () => {
    expect(readUploadJson("{oops").problems[0].message).toMatch(/can't be read/);
    expect(readUploadJson("[1]").problems).toEqual([{ message: "The JSON file must hold one object." }]);
    expect(readUploadJson('{"kind":"x","values":{},"summary":{}}').problems.map((p) => p.field)).toEqual([
      "kind",
      "values",
    ]);
  });

  it("builds the upload object, leaving out empty optional fields", () => {
    const form = { ...emptyUploadForm("H1"), metric: " acc ", data_origin: "real" as const, code_url: " " };
    const upload = buildUpload(form, { values: { baseline: [1, 2], treatment: [2, 3] } });
    expect(upload).toMatchObject({ schema_version: 1, kind: "external_results", hypothesis_id: "H1", metric: "acc" });
    expect(upload).not.toHaveProperty("code_url");
    expect(upload).not.toHaveProperty("hypothesis");
    expect(buildUpload({ ...form, hypothesis: NEW_HYPOTHESIS, statement: "S" })).toMatchObject({
      hypothesis: { statement: "S", prediction: "> 0" },
    });
  });
});

describe("CSV values", () => {
  it("preserves quoted cells and flags blank lines by the engine's data row number", () => {
    const { values, problems } = valuesFromCsv(
      '\uFEFFunit,baseline,treatment\r\n"seed, 0\r\ncontinued",1.5,2\r\n\r\n" a ""b"" ",2,3\n\n',
      "paired",
    );
    expect(values).toEqual({ units: ["seed, 0\r\ncontinued", ' a "b" '], baseline: [1.5, 2], treatment: [2, 3] });
    expect(problems).toEqual([
      { field: "files.csv[2]", message: "expected 3 columns" },
      { field: "files.csv[4]", message: "expected 3 columns" },
    ]);
  });

  it("reads decimal numbers and keeps invalid cells for the preview", () => {
    const { values, problems } = valuesFromCsv(
      "baseline,treatment\n +1. ,2e+0\n.3,0x10\n-2E-1,1e\n4,Infinity\n5,NaN\n6,\n7,1e999\n",
      "paired",
    );
    expect(problems).toEqual([]);
    expect(values).toEqual({
      baseline: [1, 0.3, -0.2, 4, 5, 6, 7],
      treatment: [2, "0x10", "1e", "Infinity", "NaN", "", "1e999"],
    });
    const preview = previewValues(values, "paired");
    expect(preview.problems.map(({ field }) => field)).toEqual([1, 2, 3, 4, 5, 6].map((i) => `values.treatment[${i}]`));
    expect(preview).toMatchObject({ pairs: 7, treatment: { n: 7, mean: 2 }, columns: ["baseline", "treatment"] });
  });

  it("matches independent arm names exactly and flags wrong column counts", () => {
    const { values, problems } = valuesFromCsv(
      "arm,value\nbaseline,1\nTreatment,4\ntreatment ,2\ntreatment,6,7\ntreatment,6\nbaseline,3\ntreatment,4",
      "independent",
    );
    expect(values).toEqual({ baseline: [1, 3], treatment: [6, 4] });
    expect(problems).toEqual([
      { field: "files.csv[2].arm", message: "must be baseline or treatment" },
      { field: "files.csv[3].arm", message: "must be baseline or treatment" },
      { field: "files.csv[4]", message: "expected 2 columns" },
    ]);
    expect(previewValues(values, "independent")).toMatchObject({
      baseline: { n: 2, mean: 2 },
      treatment: { n: 2, mean: 5 },
      pairs: null,
      rows: [
        ["baseline", "1"],
        ["baseline", "3"],
        ["treatment", "6"],
        ["treatment", "4"],
      ],
      problems: [],
    });
  });

  it.each(["treatment,baseline", "Baseline,treatment", "baseline, treatment", "baseline,treatment,extra", ""])(
    "rejects the paired header %j",
    (header) => {
      expect(valuesFromCsv(`${header}\n1,2`, "paired").problems).toEqual([
        { field: "files.csv", message: "expected CSV header baseline,treatment or unit,baseline,treatment" },
      ]);
    },
  );

  it.each(['"closed"x,1,2', '"unclosed,1,2'])("reports malformed quoting on its physical line", (row) => {
    expect(valuesFromCsv(`unit,baseline,treatment\n"first\nunit",1,2\n${row}`, "paired").problems).toEqual([
      { field: "files.csv[4]", message: "invalid CSV row" },
    ]);
  });
});

describe("values preview", () => {
  it("flags unequal paired lengths, unit counts and short arms", () => {
    const fields = previewValues({ units: ["a", "a"], baseline: [1, 2, 3], treatment: [1] }, "paired").problems.map(
      (p) => p.field,
    );
    expect(fields).toEqual(["values.treatment", "values", "values.units", "values.units"]);
  });

  it("flags nulls and strings in JSON values", () => {
    const preview = previewValues({ baseline: [1, null, "2"], treatment: [1, 2, 3] }, "independent");
    expect(preview.problems.map((p) => p.field)).toEqual(["values.baseline[1]", "values.baseline[2]"]);
    expect(preview.baseline).toEqual({ n: 3, mean: 1 });
  });

  it("reads both summary shapes", () => {
    expect(
      previewSummary({ baseline: { n: 12, mean: 1, sd: 0.4 }, treatment: { n: 12, mean: "x", sd: 0.5 } }),
    ).toMatchObject({ arms: { treatment: { n: 12 } }, problems: [{ field: "summary.treatment.mean" }] });
    expect(previewSummary({ estimate: 1, ci_low: 0.2, ci_high: 1.8, ci_level: 0.95 })).toMatchObject({
      interval: { estimate: 1 },
      problems: [],
    });
  });
});

describe("server errors", () => {
  it("maps the worker's prefixed paths to the relevant fields", () => {
    const split = splitFieldErrors([
      { field: "metric", message: "required" },
      { field: "arms.treatment", message: "too long" },
      { field: "hypothesis.prediction", message: "unknown" },
      { field: "hypothesis_id", message: "unknown hypothesis" },
      { field: "code_url", message: "https only" },
      { field: "files.figures[0].caption", message: "caption required" },
      { field: "figures[1]", message: "too big" },
      { field: "captions[0]", message: "too long" },
      { field: "files.csv[2]", message: "wrong number of columns" },
      { field: "upload.values.treatment[3]", message: "not finite" },
      { field: "summary.ci_level", message: "out of range" },
      { field: "extra", message: "unknown field" },
      { message: "no field" },
    ]);
    expect(split.fields).toEqual({
      metric: ["required"],
      arm_treatment: ["too long"],
      prediction: ["unknown"],
      hypothesis: ["unknown hypothesis"],
      code_url: ["https only"],
      figures: ["caption required", "too big", "too long"],
      values: ["wrong number of columns"],
    });
    expect(split.rest).toEqual([
      { field: "values.treatment[3]", message: "not finite" },
      { field: "summary.ci_level", message: "out of range" },
      { field: "extra", message: "unknown field" },
      { message: "no field" },
    ]);
  });

  it("maps server errors for an existing hypothesis to the select", () => {
    const split = splitFieldErrors(
      [
        { field: "upload.hypothesis.statement", message: "missing statement" },
        { field: "hypothesis.prediction", message: "unknown prediction" },
        { field: "hypothesis.falsification_criteria", message: "missing criteria" },
      ],
      true,
    );
    expect(split).toEqual({
      fields: { hypothesis: ["missing statement", "unknown prediction", "missing criteria"] },
      rest: [],
    });
  });

  it("names 404, 409 and 413 plainly, preferring the worker's own sentence", () => {
    expect(uploadErrorMessage(new ApiError(413, "HTTP_ERROR", "The server encountered an error."))).toMatch(/8 MB/);
    expect(uploadErrorMessage(new ApiError(409, "RUN_NOT_COMPLETED", "run_not_completed"))).toMatch(/not completed/);
    expect(uploadErrorMessage(new ApiError(409, "NOT_A_RESEARCH_RUN", "not_a_research_run"))).toMatch(/research run/);
    expect(uploadErrorMessage(new ApiError(404, "HYPOTHESIS_NOT_FOUND", "No H9 in run-1"))).toBe("No H9 in run-1");
    expect(uploadErrorMessage(new ApiError(422, "INVALID_UPLOAD", "invalid_upload"))).toBe("The upload has problems.");
    expect(uploadErrorMessage(new ApiError(422, "INVALID_UPLOAD", "A caption is required."))).toBe(
      "A caption is required.",
    );
    expect(uploadErrorMessage(new Error("boom"))).toMatch(/could not be uploaded/);
  });
});

describe("request body", () => {
  const upload = buildUpload(emptyUploadForm("H1"), { values: { baseline: [1, 2], treatment: [2, 3] } });

  it("is JSON without files", () => {
    expect(toUploadBody(upload)).toBe(upload);
  });

  it("is multipart with a CSV (without values) and figures with captions", async () => {
    const csv = new File(["unit,baseline,treatment\n"], "v.csv", { type: "text/csv" });
    const png = new File(["png"], "f.png", { type: "image/png" });
    const body = toUploadBody(upload, { values: csv, figures: [{ file: png, caption: "Accuracy per seed" }] });
    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;
    expect(JSON.parse(form.get("upload") as string)).not.toHaveProperty("values");
    expect((form.get("values") as File).name).toBe("v.csv");
    expect(form.getAll("figures")).toHaveLength(1);
    expect(JSON.parse(form.get("captions") as string)).toEqual(["Accuracy per seed"]);
  });

  it("keeps the JSON values when only figures are sent", () => {
    const png = new File(["png"], "f.png", { type: "image/png" });
    const form = toUploadBody(upload, { figures: [{ file: png, caption: "Accuracy" }] }) as FormData;
    expect(JSON.parse(form.get("upload") as string).values).toEqual({ baseline: [1, 2], treatment: [2, 3] });
  });

  it("accepts supported MIME types and falls back to extensions for untyped files", async () => {
    const typed = new File(["png"], "export", { type: "image/png" });
    const untyped = new File(["<svg/>"], "figure.SVG");
    expect(figureContentType(new File(["text"], "figure.png", { type: "text/plain" }))).toBeUndefined();
    expect(figureContentType(typed)).toBe("image/png");
    const form = toUploadBody(upload, { figures: [{ file: untyped, caption: "Accuracy" }] }) as FormData;
    const part = form.get("figures") as File;
    expect(part).toMatchObject({ name: "figure.SVG", type: "image/svg+xml" });
    expect(await part.text()).toBe("<svg/>");
  });

  it("sends the submission key for simple and ERP uploads and reports a 200 as reused", async () => {
    const post = vi.spyOn(apiService, "post");
    const result = { erp_id: "ERP-1", runs: [] };
    const response = { data: result, statusText: "", headers: {}, config: { headers: new AxiosHeaders() } };
    post.mockResolvedValueOnce({ ...response, status: 201 }).mockResolvedValueOnce({ ...response, status: 200 });
    const key = crypto.randomUUID();
    const erp = { schema: "platform.experiment_result/v1" };
    await expect(fetchExternalResults.upload("p", "r", upload, key)).resolves.toEqual({ ...result, reused: false });
    await expect(fetchExternalResults.uploadErp("p", "r", erp, key)).resolves.toEqual({ ...result, reused: true });
    const options = expect.objectContaining({ headers: { "Idempotency-Key": key } });
    expect(post).toHaveBeenNthCalledWith(1, "/projects/p/runs/r/external-results", upload, options);
    expect(post).toHaveBeenNthCalledWith(2, "/projects/p/runs/r/external-results", erp, options);
  });
});

describe("stage two experiment list", () => {
  it.each([new ApiError(503, "HTTP_ERROR", "Unavailable"), new Error("Unexpected response")])(
    "keeps experiments when the external listing fails",
    async (error) => {
      const experiments = [
        { id: "old", created_at: "2026-01-01" },
        { id: "new", created_at: "2026-01-02" },
      ] as Awaited<ReturnType<typeof fetchExperiments.list>>;
      vi.spyOn(fetchExperiments, "list").mockResolvedValue(experiments);
      vi.spyOn(fetchExperiments, "listExternal").mockRejectedValue(error);
      await expect(fetchExperiments.listStageTwo("p")).resolves.toEqual([experiments[1], experiments[0]]);
    },
  );

  it("propagates cancellation of the external listing", async () => {
    const error = new DOMException("Cancelled", "AbortError");
    vi.spyOn(fetchExperiments, "list").mockResolvedValue([]);
    vi.spyOn(fetchExperiments, "listExternal").mockRejectedValue(error);
    await expect(fetchExperiments.listStageTwo("p")).rejects.toBe(error);
  });
});

describe("example files", () => {
  it.each(["paired-raw.json", "independent-raw.json", "summary-only.json"])("%s reads without problems", (name) => {
    const { doc, problems } = readUploadJson(example(name));
    expect(problems).toEqual([]);
    const form = formFromUpload(doc ?? {}, emptyUploadForm());
    expect(form.metric && form.unit && form.data_origin && form.dataset_description).toBeTruthy();
    expect(form.method_description.length).toBeGreaterThanOrEqual(20);
    const numbers = doc?.values !== undefined ? previewValues(doc.values, form.design) : previewSummary(doc?.summary);
    expect(numbers.problems).toEqual([]);
  });

  it("paired-raw tests H1 on 10 seeds, with values that vary", () => {
    const { doc } = readUploadJson(example("paired-raw.json"));
    expect(doc).toMatchObject({ hypothesis_id: "H1", design: "paired", data_origin: "public_dataset" });
    const preview = previewValues(doc?.values, "paired");
    expect(preview.pairs).toBe(10);
    const treatment = (doc?.values as { treatment?: number[] } | undefined)?.treatment ?? [];
    expect(new Set(treatment).size).toBeGreaterThan(5);
    expect((preview.treatment.mean ?? 0) - (preview.baseline.mean ?? 0)).toBeGreaterThan(0);
  });

  it("the header and CSV give the same values as paired-raw.json", () => {
    const { doc: header, problems } = readUploadJson(example("paired-raw.header.json"));
    expect(problems).toEqual([]);
    expect(header).not.toHaveProperty("values");
    const { values, problems: csvProblems } = valuesFromCsv(example("paired-raw.csv"), "paired");
    expect(csvProblems).toEqual([]);
    expect(values).toEqual(readUploadJson(example("paired-raw.json")).doc?.values);
  });

  it("independent-raw has a new latency hypothesis and 6 baseline and 7 treatment observations", () => {
    const { doc } = readUploadJson(example("independent-raw.json"));
    expect(doc).toMatchObject({ design: "independent", data_origin: "synthetic", hypothesis: { prediction: "< 0" } });
    expect(doc).not.toHaveProperty("hypothesis_id");
    const preview = previewValues(doc?.values, "independent");
    expect(preview.baseline.n).toBe(6);
    expect(preview.treatment.n).toBe(7);
  });
});

describe("Experiment Result Package", () => {
  const dropout = () => readUploadJson(example("erp-dropout.json")).doc as Record<string, unknown>;

  it("is told apart from the simple upload by its schema", () => {
    expect(isErpDoc(dropout())).toBe(true);
    expect(isErpDoc(readUploadJson(example("paired-raw.json")).doc)).toBe(false);
  });

  it("recognizes the partial federated learning package", () => {
    const { doc } = readUploadJson(example("erp-fl.json"));
    expect(isErpDoc(doc)).toBe(true);
    expect(doc).toMatchObject({ erp_id: "fl-staleness-20261202", status: "partial" });
  });

  it("previews the dropout package without a problem", () => {
    const preview = previewErp(dropout(), ["H1", "H2"]);
    expect(preview.problems).toEqual([]);
    expect(preview).toMatchObject({ erp_id: "ERP-25CD", status: "complete", missing: 0, warnings: 0 });
    expect(preview.counts).toMatchObject({ planned: 20, notStarted: 0, attempts: 20, retries: 0 });
    expect(preview.counts?.byStatus.completed).toBe(20);
    expect(preview.hypotheses.filter((h) => h.status === "deferred").map((h) => h.id)).toEqual(["H3", "H5", "H6"]);
    expect(preview.hypotheses.find((h) => h.id === "H1")?.inRun).toBe(true);
    expect(preview.hypotheses.find((h) => h.id === "H4")?.inRun).toBe(false);
    expect(preview.analyses.map((a) => a.id)).toEqual(["A1", "A2", "A3"]);
    expect(preview.analyses.every((a) => a.primary)).toBe(true);
    expect(preview.analyses[0].decision).toBe("target − control > 0, by at least 0.05");
  });

  it("keeps a package hypothesis id only when the run's hypothesis of that id says the same", () => {
    const doc = dropout();
    const statement = (doc.protocol as { specification: { hypotheses: { statement: string }[] } }).specification
      .hypotheses[0].statement;
    const same = previewErp(doc, [{ id: "H1", statement: `  ${statement.toUpperCase()}.` }]);
    expect(same.hypotheses.find((h) => h.id === "H1")?.inRun).toBe(true);
    const other = previewErp(doc, [{ id: "H1", statement: "Adding first-semester results improves ROC-AUC." }]);
    expect(other.hypotheses.find((h) => h.id === "H1")?.inRun).toBe(false);
  });

  it("flags a missing metric and a decision rule the worker would refuse", () => {
    const doc = dropout();
    const analyses = (doc.protocol as { specification: { analyses: Record<string, unknown>[] } }).specification
      .analyses;
    delete analyses[0].metric_id;
    analyses[0].decision = { ...(analyses[0].decision as object), direction: "sideways" };
    expect(previewErp(doc).problems.map((p) => p.field)).toEqual(
      expect.arrayContaining([
        "protocol.specification.analyses[0].metric_id",
        "protocol.specification.analyses[0].decision.direction",
      ]),
    );
  });

  it("lists what checkErp finds", () => {
    const doc = dropout();
    const results = doc.results as { comparisons: { run_ids: string[] }[] };
    results.comparisons[0].run_ids = [];
    expect(previewErp(doc).problems).toContainEqual({ field: "erp", message: "comparison A1 names no runs" });
  });

  it("names missing parts instead of failing, and refuses a blocked package", () => {
    const doc = dropout();
    delete (doc.execution as Record<string, unknown>).attempts;
    const preview = previewErp(doc);
    expect(preview.counts).toBeNull();
    expect(preview.problems).toEqual([
      { field: "execution.attempts", message: "execution.attempts is missing or not a list." },
    ]);
    expect(previewErp({ ...dropout(), status: "blocked" }).problems).toContainEqual({
      field: "status",
      message: "A blocked package can't be uploaded.",
    });
  });

  it("says when no confirmatory analysis has a primary comparison", () => {
    const doc = dropout();
    const results = doc.results as { comparisons: { role: string }[] };
    for (const c of results.comparisons) c.role = "robustness";
    expect(previewErp(doc).problems.map((p) => p.message)).toContain(
      "No confirmatory analysis has a primary comparison: there is nothing to judge.",
    );
  });

  it("words the null decision rule and the verdicts the worker sends back", () => {
    expect(decisionText(null, { direction: "lower" })).toMatch(/direction the metric prefers \(lower\)/);
    expect(decisionText({ null_value: 0, direction: "less", min_effect: null })).toBe("target − control < 0");
    const bad = { null_value: 0, direction: "bigger", min_effect: null } as unknown as Parameters<
      typeof decisionText
    >[0];
    expect(decisionText(bad)).toBe('No valid direction ("bigger"), so no decision');
    expect(uploadedVerdictText("supported")).toBe("Supported");
    expect(uploadedVerdictText("not_supported")).toBe("Not supported");
    expect(uploadedVerdictText("consistent_in_simulation")).toBe("Consistent in simulation");
    expect(uploadedVerdictText("inconclusive")).toBe("Inconclusive");
  });
});
