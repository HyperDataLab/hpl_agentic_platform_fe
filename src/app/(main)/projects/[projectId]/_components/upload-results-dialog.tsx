"use client";

import { type ReactNode, useId, useMemo, useRef, useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileJson, FileSpreadsheet, ImagePlus, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { projectKeys } from "@/lib/api/query-keys";
import type { StageHypothesis } from "@/lib/api/services/fetch-experiments";
import {
  type ExternalDesign,
  type ExternalUploadFiles,
  type ExternalUploadResult,
  fetchExternalResults,
  figureContentType,
  MAX_FIGURE_BYTES,
  MAX_FIGURES,
} from "@/lib/api/services/fetch-external-results";
import { ApiError } from "@/types/api";

import {
  buildUpload,
  DATA_ORIGINS,
  type ErpPreview,
  emptyUploadForm,
  formFromUpload,
  isErpDoc,
  NEW_HYPOTHESIS,
  type NumbersPreview,
  PREDICTIONS,
  previewErp,
  previewSummary,
  previewValues,
  readUploadJson,
  type SplitErrors,
  splitFieldErrors,
  type UploadField,
  type UploadForm,
  type UploadProblem,
  uploadErrorMessage,
  uploadedVerdictText,
  valuesFromCsv,
} from "./external-results";
import { WorkspaceFormDialog } from "./workspace-form-dialog";

const EXAMPLES = "/examples/external-results";
/** Example files, the Experiment Result Package first. */
const EXAMPLE_FILES = [
  { file: "erp-dropout.json", label: "Experiment Result Package (dropout study)" },
  { file: "erp-fl.json", label: "Experiment Result Package (federated learning)" },
  { file: "paired-raw.json", label: "Paired values" },
  { file: "independent-raw.json", label: "Independent groups, new hypothesis" },
  { file: "summary-only.json", label: "Summary only" },
  { file: "paired-raw.header.json", label: "Header for a CSV" },
  { file: "paired-raw.csv", label: "Its CSV" },
];
const MAX_CSV_BYTES = 2 * 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;

interface JsonPick {
  name: string;
  doc: Record<string, unknown> | null;
  problems: UploadProblem[];
}

interface FigurePick {
  key: number;
  file: File;
  caption: string;
}

const short = (text: string, max = 80) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const bytes = (size: number) =>
  size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("en-US", { maximumFractionDigits: 4 })
    : "—";
const CAPTION_MAX_LENGTH = 300;
const CAPTION_ERROR = `Each figure needs a caption from 1 to ${CAPTION_MAX_LENGTH} characters.`;
const trimCaption = (caption: string) => caption.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
const validCaption = (caption: string) =>
  caption.length > 0 &&
  [...caption].length <= CAPTION_MAX_LENGTH &&
  !caption.includes("\0") &&
  !/[\uD800-\uDFFF]/u.test(caption);

/** A file picked with a button: its name, and a way to take it out again. */
function FilePick({
  id,
  accept,
  icon,
  label,
  name,
  disabled,
  invalid,
  onPick,
  onClear,
}: {
  id: string;
  accept: string;
  icon: ReactNode;
  label: string;
  name: string | null;
  disabled?: boolean;
  invalid?: boolean;
  onPick(file: File): void;
  onClear(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
      <Button
        id={id}
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-invalid={invalid ? true : undefined}
        onClick={() => input.current?.click()}
      >
        {icon}
        {name ? "Replace" : label}
      </Button>
      {name && (
        <span className="flex min-w-0 items-center gap-1 text-sm">
          <span className="truncate font-mono text-xs">{name}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${name}`}
            disabled={disabled}
            onClick={onClear}
          >
            <X />
          </Button>
        </span>
      )}
    </div>
  );
}

function ProblemList({ title, problems }: { title: string; problems: UploadProblem[] }) {
  if (problems.length === 0) return null;
  const shown = problems.slice(0, 12);
  return (
    <div
      role="status"
      className="flex flex-col gap-1 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200"
    >
      <b className="font-medium">{title}</b>
      <ul className="ml-4 flex list-disc flex-col gap-0.5">
        {shown.map((problem) => (
          <li key={`${problem.field ?? ""}:${problem.message}`} className="break-words">
            {problem.field && <span className="font-mono">{problem.field}: </span>}
            {problem.message}
          </li>
        ))}
      </ul>
      {problems.length > shown.length && <span>and {problems.length - shown.length} more.</span>}
    </div>
  );
}

/** Per arm: n and mean, and sd when a summary gives it. */
function armRows(preview: NumbersPreview): { name: string; n: unknown; mean: unknown; sd?: unknown }[] | null {
  if (preview.kind === "values")
    return [
      { name: "Baseline", n: preview.baseline.n, mean: preview.baseline.mean },
      { name: "Treatment", n: preview.treatment.n, mean: preview.treatment.mean },
    ];
  if (!preview.arms) return null;
  return [
    { name: "Baseline", ...preview.arms.baseline },
    { name: "Treatment", ...preview.arms.treatment },
  ];
}

/** What the browser read from the files: counts, means and the first rows. The worker checks everything again. */
function Preview({ preview, source }: { preview: NumbersPreview; source: string }) {
  const arms = armRows(preview);
  return (
    <section aria-label="Preview of the values" className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <p className="text-muted-foreground text-xs">
        Read in this browser from <span className="font-mono">{source}</span>
        {preview.kind === "values" && preview.pairs !== null && ` · ${preview.pairs} pairs`}
        {preview.kind === "summary" && " · summary statistics"}
      </p>
      {arms && (
        <dl className="grid grid-cols-2 gap-2">
          {arms.map((arm) => (
            <div key={arm.name} className="rounded-md bg-muted/50 px-2.5 py-1.5">
              <dt className="text-muted-foreground text-xs">{arm.name}</dt>
              <dd className="font-mono text-xs">
                n {number(arm.n)} · mean {number(arm.mean)}
                {arm.sd !== undefined && ` · sd ${number(arm.sd)}`}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {preview.kind === "summary" && preview.interval && (
        <p className="font-mono text-xs">
          estimate {number(preview.interval.estimate)} · {number(preview.interval.ci_level)} interval [
          {number(preview.interval.ci_low)}, {number(preview.interval.ci_high)}]
          {preview.interval.n !== undefined && ` · n ${number(preview.interval.n)}`}
        </p>
      )}
      {preview.kind === "values" && preview.rows.length > 0 && (
        <div className="min-w-0 overflow-x-auto">
          <Table className="text-xs">
            <TableHeader>
              <TableRow>
                {preview.columns.map((column) => (
                  <TableHead key={column} className="h-7 font-mono">
                    {column}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.rows.map((row, i) => (
                // The rows are a fixed slice of the file; their place is their identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id of their own
                <TableRow key={i}>
                  {row.map((cell, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells have no id of their own
                    <TableCell key={j} className="py-1 font-mono">
                      {cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ProblemList title="Check before sending" problems={preview.problems} />
    </section>
  );
}

/** What a package holds, read in the browser: counts, hypotheses and the confirmatory analyses that become runs. */
function ErpSummary({ preview, source }: { preview: ErpPreview; source: string }) {
  const counts = preview.counts;
  const statuses = counts
    ? Object.entries(counts.byStatus)
        .filter(([, n]) => n > 0)
        .map(([status, n]) => `${n} ${status}`)
        .join(", ")
    : "";
  const judged = preview.analyses.filter((a) => a.primary).length;
  return (
    <section aria-label="Preview of the package" className="flex min-w-0 flex-col gap-3 rounded-lg border p-3">
      <p className="text-muted-foreground text-xs">
        Read in this browser from <span className="font-mono">{source}</span>
        {preview.erp_id && (
          <>
            {" "}
            · <span className="font-mono">{preview.erp_id}</span>
            {preview.version !== null && ` v${preview.version}`}
          </>
        )}
        {preview.status && ` · ${preview.status}`}
      </p>
      {preview.title && <b className="font-medium text-sm">{preview.title}</b>}
      {counts && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["Jobs planned", String(counts.planned)],
            ["Runs", statuses || "none"],
            ["Not started", String(counts.notStarted)],
            ["Attempts", `${counts.attempts}${counts.retries ? ` (${counts.retries} retries)` : ""}`],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-md bg-muted/50 px-2.5 py-1.5">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="break-words font-mono text-xs">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {(preview.missing > 0 || preview.warnings > 0) && (
        <p className="text-muted-foreground text-xs">
          Partial package: {preview.missing} missing {preview.missing === 1 ? "item" : "items"} and {preview.warnings}{" "}
          {preview.warnings === 1 ? "warning" : "warnings"}, which become limitations.
        </p>
      )}
      {preview.hypotheses.length > 0 && (
        <div className="flex flex-col gap-1">
          <b className="font-medium text-xs">Hypotheses</b>
          <ul className="flex flex-col gap-1">
            {preview.hypotheses.map((h) => (
              <li key={h.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs">
                <span className="font-mono font-semibold">{h.id}</span>
                <span className="min-w-0">
                  {h.statement}{" "}
                  <span className="text-muted-foreground">
                    · {h.status === "deferred" ? `deferred: ${h.reason ?? "no reason"}` : "planned"}
                    {h.inRun
                      ? " · a hypothesis of this run"
                      : " · new hypothesis (the run has none with this statement)"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview.analyses.length > 0 && (
        <div className="flex flex-col gap-1">
          <b className="font-medium text-xs">
            Confirmatory analyses · {judged} {judged === 1 ? "run" : "runs"} will be created
          </b>
          <ul className="flex flex-col gap-1.5">
            {preview.analyses.map((a) => (
              <li key={a.id} className="flex min-w-0 flex-col gap-0.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">
                <span>
                  <span className="font-mono font-semibold">{a.id}</span> ·{" "}
                  {a.hypothesis_ids.join(", ") || "no hypothesis"} · {a.metric}
                </span>
                {a.primary ? (
                  <span className="font-mono">
                    {a.primary.label}: {number(a.primary.estimate)}
                    {a.primary.ci_low !== null &&
                      a.primary.ci_high !== null &&
                      ` [${number(a.primary.ci_low)}, ${number(a.primary.ci_high)}]`}
                    {a.primary.ci_level !== null && ` at ${number(a.primary.ci_level)}`}
                  </span>
                ) : (
                  <span className="text-muted-foreground">No primary comparison: no run for this analysis.</span>
                )}
                <span className="text-muted-foreground">Decision: {a.decision}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ProblemList title="Check before sending" problems={preview.problems} />
    </section>
  );
}

/**
 * Uploads the results of an experiment run outside the platform, for one hypothesis of a completed research run (or a
 * new one). The form can be filled from a results JSON; the numbers come from that JSON or from a CSV.
 */
export function UploadResultsDialog({
  projectId,
  runId,
  runName,
  hypotheses,
  initialHypothesis,
  open,
  onOpenChange,
}: {
  projectId: string;
  runId: string;
  runName: string;
  hypotheses: StageHypothesis[];
  initialHypothesis?: string;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const ids = useId();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<UploadForm>(() =>
    emptyUploadForm(initialHypothesis ?? hypotheses[0]?.id ?? NEW_HYPOTHESIS),
  );
  const [json, setJson] = useState<JsonPick | null>(null);
  const [csv, setCsv] = useState<{ file: File; text: string } | null>(null);
  const [figures, setFigures] = useState<FigurePick[]>([]);
  const [errors, setErrors] = useState<SplitErrors["fields"]>({});
  const figureInput = useRef<HTMLInputElement>(null);
  const figureKey = useRef(0);
  const attempt = useRef<{ draft: readonly unknown[]; key: string } | null>(null);
  const keyForSubmission = (...draft: unknown[]) => {
    const previous = attempt.current;
    if (previous?.draft.length === draft.length && draft.every((value, i) => value === previous.draft[i]))
      return previous.key;
    const key = crypto.randomUUID();
    attempt.current = { draft, key };
    return key;
  };
  const upload = useMutation({
    mutationFn: (
      request: { key: string } & (
        | { erp: Record<string, unknown> }
        | { body: ReturnType<typeof buildUpload>; files: ExternalUploadFiles }
      ),
    ) =>
      "erp" in request
        ? fetchExternalResults.uploadErp(projectId, runId, request.erp, request.key)
        : fetchExternalResults.upload(projectId, runId, request.body, request.key, request.files),
    retry: false,
  });
  const pending = upload.isPending;

  const id = (name: string) => `${ids}-${name}`;
  const invalid = (field: UploadField) => Boolean(errors[field]?.length);
  const clearError = (field: UploadField) =>
    setErrors((current) => (current[field]?.length ? { ...current, [field]: [] } : current));
  const update = <K extends keyof UploadForm>(key: K, value: UploadForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    clearError(key);
  };
  const text = (key: Exclude<keyof UploadForm, "design" | "data_origin" | "prediction">) => ({
    id: id(key),
    value: form[key],
    "aria-invalid": invalid(key) || undefined,
    onChange: (event: { target: { value: string } }) => update(key, event.target.value),
  });

  // An Experiment Result Package carries everything itself: the form, the CSV and the figures stay aside.
  const erpDoc = json?.doc && isErpDoc(json.doc) ? json.doc : null;
  const erp = erpDoc
    ? previewErp(
        erpDoc,
        hypotheses.map((h) => ({ id: h.id, statement: h.statement })),
      )
    : null;

  // The numbers: a CSV replaces the values of the JSON file; a summary comes only from the JSON file.
  const csvText = csv?.text;
  const design = form.design;
  const csvPreview = useMemo(() => {
    if (csvText === undefined) return null;
    const { values, problems } = valuesFromCsv(csvText, design);
    const preview = previewValues(values, design);
    return { ...preview, problems: [...problems, ...preview.problems] };
  }, [csvText, design]);
  const jsonValues = json?.doc?.values;
  const jsonSummary = json?.doc?.summary;
  let preview: NumbersPreview | null = null;
  let source = "";
  if (csvPreview && csv) {
    preview = csvPreview;
    source = csv.file.name;
  } else if (json && jsonValues !== undefined) {
    preview = previewValues(jsonValues, form.design);
    source = json.name;
  } else if (json && jsonSummary !== undefined) {
    preview = previewSummary(jsonSummary);
    source = json.name;
  }

  const pickJson = async (file: File) => {
    if (file.size > MAX_JSON_BYTES) {
      toast.error("The JSON file is too large: up to 8 MB.");
      return;
    }
    const read = readUploadJson(await file.text());
    setJson({ name: file.name, ...read });
    if (read.doc && !isErpDoc(read.doc))
      setForm((current) => formFromUpload(read.doc as Record<string, unknown>, current));
    setErrors({});
  };

  const pickCsv = async (file: File) => {
    if (file.size > MAX_CSV_BYTES) {
      toast.error("The CSV file is too large: up to 2 MB.");
      return;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      setCsv({ file, text });
      clearError("values");
    } catch {
      toast.error("Choose a CSV file containing UTF-8 text.");
    }
  };

  const addFigures = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (!picked.length) return;
    const room = MAX_FIGURES - figures.length;
    if (picked.length > room) toast.error(`Up to ${MAX_FIGURES} figures can go with the results.`);
    const kept = picked.slice(0, Math.max(0, room)).filter((file) => {
      if (!figureContentType(file)) {
        toast.error("Figures must be PNG or SVG files.", { description: file.name });
        return false;
      }
      if (file.size > MAX_FIGURE_BYTES) {
        toast.error("A figure can be up to 2 MB.", { description: file.name });
        return false;
      }
      return true;
    });
    setFigures((current) => [...current, ...kept.map((file) => ({ key: figureKey.current++, file, caption: "" }))]);
    clearError("figures");
  };

  /** Names every run the upload created, with its verdict, and refreshes the list. */
  const announce = async (created: ExternalUploadResult) => {
    await queryClient.invalidateQueries({ queryKey: projectKeys.experiments(projectId) });
    // The upload has been stored either way: an answer of another shape must not read as a failure.
    const runs: ExternalUploadResult["runs"] = Array.isArray(created.runs) ? created.runs : [];
    let title = `Results uploaded: ${runs.length} runs.`;
    if (created.reused) title = "These results were already uploaded";
    else if (runs.length === 1) title = `Results uploaded for ${runs[0].hypothesis_id}.`;
    toast.success(title, {
      description:
        runs
          .map(
            (r) => `${r.hypothesis_id}${r.analysis_id ? ` (${r.analysis_id})` : ""}: ${uploadedVerdictText(r.verdict)}`,
          )
          .join(" · ") || undefined,
    });
  };

  const failed = (error: unknown, inForm: boolean) => {
    if (error instanceof ApiError && error.code === "INVALID_UPLOAD") {
      if (inForm) setErrors(splitFieldErrors(error.details, form.hypothesis !== NEW_HYPOTHESIS).fields);
      const details = error.details.slice(0, 3).map(({ field, message }) => (field ? `${field}: ${message}` : message));
      const remaining = error.details.length - details.length;
      if (remaining) details.push(`${remaining} more ${remaining === 1 ? "problem" : "problems"}.`);
      toast.error(uploadErrorMessage(error), { description: details.join(" · ") || undefined });
    } else toast.error(uploadErrorMessage(error));
  };

  const submitErp = async (doc: Record<string, unknown>, preview: ErpPreview) => {
    if (!preview.counts) {
      toast.error("This package is missing parts. Check the problems listed in the preview.");
      return false;
    }
    setErrors({});
    try {
      await announce(await upload.mutateAsync({ erp: doc, key: keyForSubmission(doc) }));
      return true;
    } catch (error) {
      failed(error, false);
      return false;
    }
  };

  const submit = async () => {
    if (erpDoc && erp) return submitErp(erpDoc, erp);
    if (!form.hypothesis) {
      toast.error("Pick a hypothesis of the run, or write a new one.");
      return false;
    }
    if (!preview) {
      toast.error("Add the numbers: a results JSON with values or a summary, or a CSV of values.");
      return false;
    }
    const body = buildUpload(form, csv ? {} : { values: jsonValues, summary: jsonSummary });
    const preparedFigures = figures.map(({ file, caption }) => ({ file, caption: trimCaption(caption) }));
    const missingCaption = preparedFigures.findIndex(({ caption }) => !validCaption(caption));
    if (missingCaption !== -1) {
      setErrors((current) => ({ ...current, figures: [CAPTION_ERROR] }));
      toast.error(CAPTION_ERROR, { description: preparedFigures[missingCaption].file.name });
      document.getElementById(id(`caption-${figures[missingCaption].key}`))?.focus();
      return false;
    }
    const files: ExternalUploadFiles = {
      values: csv?.file ?? null,
      figures: preparedFigures,
    };
    setErrors({});
    try {
      const key = keyForSubmission(form, json, csv, figures);
      await announce(await upload.mutateAsync({ body, files, key }));
      return true;
    } catch (error) {
      failed(error, true);
      return false;
    }
  };

  const fromFile = json?.doc ? (json.doc.hypothesis_id as string | undefined) : undefined;
  const unknownId = form.hypothesis !== NEW_HYPOTHESIS && !hypotheses.some((h) => h.id === form.hypothesis);
  const chosen = hypotheses.find((h) => h.id === form.hypothesis);

  return (
    <WorkspaceFormDialog
      title="Upload results"
      description={`Results of experiments you ran with your own tools, for ${runName}: an Experiment Result Package, or the results for one hypothesis. The platform computes the estimates, the intervals and the verdicts.`}
      submitLabel="Upload results"
      pending={pending}
      open={open}
      onOpenChange={onOpenChange}
      showTrigger={false}
      contentClassName="sm:max-w-3xl"
      expandable
      onSubmit={submit}
    >
      <FieldGroup>
        <FieldSet>
          <FieldLegend>Results file</FieldLegend>
          <Field>
            <FieldLabel htmlFor={id("json")}>Results JSON</FieldLabel>
            <FilePick
              id={id("json")}
              accept=".json,application/json"
              icon={<FileJson />}
              label="Choose JSON"
              name={json?.name ?? null}
              disabled={pending}
              onPick={(file) => void pickJson(file)}
              onClear={() => setJson(null)}
            />
            <FieldDescription>
              An Experiment Result Package (schema platform.experiment_result/v1) is sent as it is. A simple upload with
              values or a summary fills the form below; a header without values goes with a CSV.
            </FieldDescription>
            <FieldDescription className="flex flex-wrap gap-x-3 gap-y-1">
              <span>Examples:</span>
              {EXAMPLE_FILES.map((example) => (
                <a
                  key={example.file}
                  className="underline underline-offset-4"
                  href={`${EXAMPLES}/${example.file}`}
                  download
                >
                  {example.label}
                </a>
              ))}
            </FieldDescription>
            {json && <ProblemList title="This file has problems" problems={json.problems} />}
          </Field>
        </FieldSet>

        {erp && json ? (
          <FieldSet>
            <FieldLegend>Package</FieldLegend>
            <ErpSummary preview={erp} source={json.name} />
          </FieldSet>
        ) : (
          <>
            <FieldSet>
              <FieldLegend>Hypothesis</FieldLegend>
              <Field data-invalid={invalid("hypothesis") || undefined}>
                <FieldLabel htmlFor={id("hypothesis")}>Hypothesis tested</FieldLabel>
                <NativeSelect
                  id={id("hypothesis")}
                  className="w-full"
                  value={form.hypothesis}
                  aria-invalid={invalid("hypothesis") || undefined}
                  onChange={(event) => update("hypothesis", event.target.value)}
                >
                  {hypotheses.map((h) => (
                    <NativeSelectOption key={h.id} value={h.id}>
                      {h.id} · {short(h.statement)}
                    </NativeSelectOption>
                  ))}
                  {unknownId && form.hypothesis && (
                    <NativeSelectOption value={form.hypothesis}>{form.hypothesis} (from the file)</NativeSelectOption>
                  )}
                  <NativeSelectOption value={NEW_HYPOTHESIS}>New hypothesis…</NativeSelectOption>
                </NativeSelect>
                {chosen && (
                  <FieldDescription>
                    {chosen.statement}
                    {chosen.prediction && <span className="font-mono"> · prediction {chosen.prediction}</span>}
                  </FieldDescription>
                )}
                {unknownId && fromFile === form.hypothesis && (
                  <FieldDescription>
                    This run has no hypothesis {form.hypothesis}. Pick one of its hypotheses.
                  </FieldDescription>
                )}
              </Field>
              {form.hypothesis === NEW_HYPOTHESIS && (
                <>
                  <Field data-invalid={invalid("statement") || undefined}>
                    <FieldLabel htmlFor={id("statement")}>Statement</FieldLabel>
                    <Textarea
                      rows={2}
                      placeholder="What the experiment tests, in one sentence"
                      {...text("statement")}
                    />
                  </Field>
                  <Field data-invalid={invalid("prediction") || undefined}>
                    <FieldLabel htmlFor={id("prediction")}>Prediction for treatment − baseline</FieldLabel>
                    <NativeSelect
                      id={id("prediction")}
                      className="w-full"
                      value={form.prediction}
                      aria-invalid={invalid("prediction") || undefined}
                      onChange={(event) => update("prediction", event.target.value as UploadForm["prediction"])}
                    >
                      {PREDICTIONS.map((p) => (
                        <NativeSelectOption key={p.value} value={p.value}>
                          {p.label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field data-invalid={invalid("falsification_text") || undefined}>
                    <FieldLabel htmlFor={id("falsification_text")}>Wrong if</FieldLabel>
                    <Textarea
                      rows={2}
                      placeholder="The result that would show it wrong"
                      {...text("falsification_text")}
                    />
                  </Field>
                </>
              )}
            </FieldSet>

            <FieldSet>
              <FieldLegend>Experiment</FieldLegend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={invalid("metric") || undefined}>
                  <FieldLabel htmlFor={id("metric")}>Metric</FieldLabel>
                  <Input placeholder="top-1 test accuracy" {...text("metric")} />
                </Field>
                <Field data-invalid={invalid("unit") || undefined}>
                  <FieldLabel htmlFor={id("unit")}>Unit</FieldLabel>
                  <Input placeholder="percentage points, or unitless" {...text("unit")} />
                </Field>
                <Field data-invalid={invalid("arm_baseline") || undefined}>
                  <FieldLabel htmlFor={id("arm_baseline")}>Baseline arm</FieldLabel>
                  <Input placeholder="FedAvg" {...text("arm_baseline")} />
                </Field>
                <Field data-invalid={invalid("arm_treatment") || undefined}>
                  <FieldLabel htmlFor={id("arm_treatment")}>Treatment arm</FieldLabel>
                  <Input placeholder="FedProx (mu = 0.01)" {...text("arm_treatment")} />
                </Field>
                <Field data-invalid={invalid("design") || undefined}>
                  <FieldLabel id={id("design-label")}>Design</FieldLabel>
                  <RadioGroup
                    aria-labelledby={id("design-label")}
                    aria-invalid={invalid("design") || undefined}
                    value={form.design}
                    onValueChange={(value) => update("design", value as ExternalDesign)}
                    className="grid grid-cols-2 gap-2"
                  >
                    {(
                      [
                        ["paired", "Paired"],
                        ["independent", "Independent"],
                      ] as const
                    ).map(([value, label]) => (
                      <FieldLabel
                        key={value}
                        htmlFor={id(`design-${value}`)}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 font-normal text-sm"
                      >
                        <RadioGroupItem id={id(`design-${value}`)} value={value} />
                        {label}
                      </FieldLabel>
                    ))}
                  </RadioGroup>
                  <FieldDescription>Paired: both arms measured on the same units, such as seeds.</FieldDescription>
                </Field>
                <Field data-invalid={invalid("data_origin") || undefined}>
                  <FieldLabel htmlFor={id("data_origin")}>Data origin</FieldLabel>
                  <NativeSelect
                    id={id("data_origin")}
                    className="w-full"
                    value={form.data_origin}
                    aria-invalid={invalid("data_origin") || undefined}
                    onChange={(event) => update("data_origin", event.target.value as UploadForm["data_origin"])}
                  >
                    <NativeSelectOption value="" disabled>
                      Choose…
                    </NativeSelectOption>
                    {DATA_ORIGINS.map((o) => (
                      <NativeSelectOption key={o.value} value={o.value}>
                        {o.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <FieldDescription>Synthetic data is judged as a simulation.</FieldDescription>
                </Field>
              </div>
              <Field data-invalid={invalid("dataset_description") || undefined}>
                <FieldLabel htmlFor={id("dataset_description")}>Dataset</FieldLabel>
                <Textarea
                  rows={2}
                  placeholder="What the data is, where it comes from, how it was split"
                  {...text("dataset_description")}
                />
              </Field>
              <Field data-invalid={invalid("method_description") || undefined}>
                <FieldLabel htmlFor={id("method_description")}>Method</FieldLabel>
                <Textarea
                  rows={3}
                  placeholder="How the experiment was run, and what one value measures"
                  {...text("method_description")}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={invalid("tool") || undefined}>
                  <FieldLabel htmlFor={id("tool")}>
                    Tool <span className="font-normal text-muted-foreground">(optional)</span>
                  </FieldLabel>
                  <Input placeholder="Flower 1.9 + PyTorch 2.3" {...text("tool")} />
                </Field>
                <Field data-invalid={invalid("code_url") || undefined}>
                  <FieldLabel htmlFor={id("code_url")}>
                    Code URL <span className="font-normal text-muted-foreground">(optional)</span>
                  </FieldLabel>
                  <Input type="url" inputMode="url" placeholder="https://…" {...text("code_url")} />
                </Field>
              </div>
            </FieldSet>

            <FieldSet>
              <FieldLegend>Values</FieldLegend>
              <Field data-invalid={invalid("values") || undefined}>
                <FieldLabel htmlFor={id("csv")}>
                  Values CSV <span className="font-normal text-muted-foreground">(optional)</span>
                </FieldLabel>
                <FilePick
                  id={id("csv")}
                  accept=".csv,text/csv"
                  icon={<FileSpreadsheet />}
                  label="Choose CSV"
                  name={csv?.file.name ?? null}
                  disabled={pending}
                  invalid={invalid("values")}
                  onPick={(file) => void pickCsv(file)}
                  onClear={() => {
                    setCsv(null);
                    clearError("values");
                  }}
                />
                <FieldDescription>
                  {form.design === "paired"
                    ? "Use unit,baseline,treatment or baseline,treatment as the header, with one row per pair."
                    : "Use arm,value as the header, with baseline or treatment as the arm on each row."}{" "}
                  Replaces the values of the JSON file. Up to 2 MB.
                </FieldDescription>
              </Field>
              {preview ? (
                <Preview preview={preview} source={source} />
              ) : (
                <p className="text-muted-foreground text-sm">
                  No values yet. Choose a results JSON with values or a summary, or a CSV.
                </p>
              )}
            </FieldSet>

            <FieldSet>
              <FieldLegend>Figures</FieldLegend>
              <Field data-invalid={invalid("figures") || undefined}>
                <FieldDescription id={id("figure-limits")}>
                  Add up to {MAX_FIGURES} PNG or SVG files of up to 2 MB each. Each caption must be 1 to{" "}
                  {CAPTION_MAX_LENGTH} characters.
                </FieldDescription>
                {figures.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {figures.map((figure, i) => (
                      <li key={figure.key} className="flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5">
                        <span className="flex min-w-0 items-center gap-2 text-xs">
                          <b className="font-mono font-semibold">U{i + 1}</b>
                          <span className="min-w-0 flex-1 truncate font-mono">{figure.file.name}</span>
                          <span className="text-muted-foreground">{bytes(figure.file.size)}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Remove ${figure.file.name}`}
                            disabled={pending}
                            onClick={() => {
                              setFigures((current) => current.filter((f) => f.key !== figure.key));
                              clearError("figures");
                            }}
                          >
                            <X />
                          </Button>
                        </span>
                        <Input
                          id={id(`caption-${figure.key}`)}
                          aria-label={`Caption of ${figure.file.name}`}
                          aria-describedby={id("figure-limits")}
                          aria-invalid={(invalid("figures") && !validCaption(trimCaption(figure.caption))) || undefined}
                          placeholder="Caption"
                          required
                          value={figure.caption}
                          onChange={(event) => {
                            setFigures((current) =>
                              current.map((f) => (f.key === figure.key ? { ...f, caption: event.target.value } : f)),
                            );
                            clearError("figures");
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <input
                  ref={figureInput}
                  type="file"
                  accept=".png,.svg,image/png,image/svg+xml"
                  multiple
                  className="hidden"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(event) => {
                    addFigures(event.target.files);
                    event.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
                  disabled={pending || figures.length >= MAX_FIGURES}
                  aria-invalid={invalid("figures") || undefined}
                  onClick={() => figureInput.current?.click()}
                >
                  <ImagePlus />
                  Add figure
                </Button>
              </Field>
            </FieldSet>
          </>
        )}
      </FieldGroup>
    </WorkspaceFormDialog>
  );
}
