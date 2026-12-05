import { describe, expect, it } from "vitest";

import { toUploadBody } from "@/lib/api/services/fetch-external-results";
import { ApiError } from "@/types/api";

import {
  buildUpload,
  decisionText,
  emptyUploadForm,
  formFromUpload,
  isErpDoc,
  NEW_HYPOTHESIS,
  parseCsv,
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
  it("parses quoted cells, CRLF and blank lines", () => {
    expect(parseCsv('unit,baseline\r\n"seed, 0",1.5\r\n\r\n"a ""b""",2\n')).toEqual([
      ["unit", "baseline"],
      ["seed, 0", "1.5"],
      ['a "b"', "2"],
    ]);
  });

  it("reads paired columns in any order and keeps non-numbers for the preview", () => {
    const { values, problems } = valuesFromCsv("treatment,unit,baseline\n2,s0,1\nx,s1,3\n", "paired");
    expect(problems).toEqual([]);
    expect(values).toEqual({ units: ["s0", "s1"], baseline: [1, 3], treatment: [2, "x"] });
    const preview = previewValues(values, "paired");
    expect(preview.problems).toEqual([{ field: "values.treatment[1]", message: "treatment[1] is x, not a number." }]);
    expect(preview).toMatchObject({ pairs: 2, baseline: { n: 2, mean: 2 }, treatment: { n: 2, mean: 2 } });
    expect(preview.columns).toEqual(["unit", "baseline", "treatment"]);
  });

  it("reads independent arm,value rows and flags unknown arms", () => {
    const { values, problems } = valuesFromCsv(
      "arm,value\nbaseline,1\nTreatment,4\ncontrol,2\ntreatment,6\nbaseline,3",
      "independent",
    );
    expect(values).toEqual({ baseline: [1, 3], treatment: [4, 6] });
    expect(problems).toEqual([{ field: "values", message: 'Row 4: arm is "control", not baseline or treatment.' }]);
    expect(previewValues(values, "independent")).toMatchObject({
      baseline: { n: 2, mean: 2 },
      treatment: { n: 2, mean: 5 },
      pairs: null,
      rows: [
        ["baseline", "1"],
        ["baseline", "3"],
        ["treatment", "4"],
        ["treatment", "6"],
      ],
      problems: [],
    });
  });

  it("refuses a CSV without the columns it needs", () => {
    expect(valuesFromCsv("a,b\n1,2", "paired").problems[0].message).toMatch(/baseline and treatment/);
    expect(valuesFromCsv("", "independent").problems[0].message).toBe("The CSV file is empty.");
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
  it("puts each error next to its field, and values errors in the list", () => {
    const split = splitFieldErrors([
      { field: "metric", message: "required" },
      { field: "arms.treatment", message: "too long" },
      { field: "hypothesis.prediction", message: "unknown" },
      { field: "hypothesis_id", message: "unknown hypothesis" },
      { field: "code_url", message: "https only" },
      { field: "figures[1]", message: "too big" },
      { field: "captions[0]", message: "too long" },
      { field: "values.treatment[3]", message: "not finite" },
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
      figures: ["too big", "too long"],
    });
    expect(split.rest).toEqual([
      { field: "values.treatment[3]", message: "not finite" },
      { field: "summary.ci_level", message: "out of range" },
      { field: "extra", message: "unknown field" },
      { message: "no field" },
    ]);
  });

  it("names 404, 409 and 413 plainly, preferring the worker's own sentence", () => {
    expect(uploadErrorMessage(new ApiError(413, "HTTP_ERROR", "The server encountered an error."))).toMatch(/8 MB/);
    expect(uploadErrorMessage(new ApiError(409, "RUN_NOT_COMPLETED", "run_not_completed"))).toMatch(/not completed/);
    expect(uploadErrorMessage(new ApiError(409, "NOT_A_RESEARCH_RUN", "not_a_research_run"))).toMatch(/research run/);
    expect(uploadErrorMessage(new ApiError(404, "HYPOTHESIS_NOT_FOUND", "No H9 in run-1"))).toBe("No H9 in run-1");
    expect(uploadErrorMessage(new ApiError(422, "INVALID_UPLOAD", "invalid_upload"))).toMatch(/marked in the form/);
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
    const form = toUploadBody(upload, { figures: [{ file: png, caption: "" }] }) as FormData;
    expect(JSON.parse(form.get("upload") as string).values).toEqual({ baseline: [1, 2], treatment: [2, 3] });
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

  it("independent-raw has a new hypothesis and about 12 real observations per group", () => {
    const { doc } = readUploadJson(example("independent-raw.json"));
    expect(doc).toMatchObject({ design: "independent", data_origin: "real" });
    expect(doc).not.toHaveProperty("hypothesis_id");
    const preview = previewValues(doc?.values, "independent");
    expect(preview.baseline.n).toBeGreaterThanOrEqual(10);
    expect(preview.treatment.n).toBeGreaterThanOrEqual(10);
  });
});

describe("Experiment Result Package", () => {
  const dropout = () => readUploadJson(example("erp-dropout.json")).doc as Record<string, unknown>;

  it("is told apart from the simple upload by its schema", () => {
    expect(isErpDoc(dropout())).toBe(true);
    expect(isErpDoc(readUploadJson(example("paired-raw.json")).doc)).toBe(false);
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
    expect(uploadedVerdictText("supported")).toBe("Supported");
    expect(uploadedVerdictText("not_supported")).toBe("Not supported");
    expect(uploadedVerdictText("consistent_in_simulation")).toBe("Consistent in simulation");
    expect(uploadedVerdictText("inconclusive")).toBe("Inconclusive");
  });
});
