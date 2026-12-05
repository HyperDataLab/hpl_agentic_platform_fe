import type {
  IssueSeverity,
  IssueStatus,
  QualityCheck,
  QualityReport,
  ReviewIssue,
  SectionReviewStatus,
  Writing,
  WritingKind,
  WritingStage,
  WritingStatus,
} from "@/lib/api/services/writer-types";
import { WRITING_STAGES } from "@/lib/api/services/writer-types";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

/** Classes per tone, on semantic tokens and the same tinted palette the run status pill uses. */
export const TONE_CLASS: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  success: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  warning: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  danger: "bg-destructive/10 text-destructive",
};

export const KIND_LABEL: Record<WritingKind, string> = {
  research_proposal: "Research proposal",
  literature_review: "Literature review",
  paper: "Paper",
};

/** The stages the track shows (SNAPSHOT and DONE are bookkeeping). */
export const TRACK_STAGES = [
  "EVIDENCE_INDEX",
  "OUTLINE",
  "DRAFT_AND_AUDIT",
  "QUALITY",
  "REVIEW",
  "REVISE",
  "ASSEMBLE",
] as const satisfies readonly WritingStage[];

export const STAGE_LABEL: Record<(typeof TRACK_STAGES)[number], string> = {
  EVIDENCE_INDEX: "Evidence",
  OUTLINE: "Outline",
  DRAFT_AND_AUDIT: "Draft and audit",
  QUALITY: "Quality",
  REVIEW: "Review",
  REVISE: "Revise",
  ASSEMBLE: "Assemble",
};

export type TrackState = "done" | "active" | "paused" | "failed" | "cancelled" | "pending" | "skipped";

export interface TrackItem {
  stage: (typeof TRACK_STAGES)[number];
  label: string;
  state: TrackState;
}

/** Where each stage stands: REVIEW and REVISE are skipped when the writing was made without the model review. */
export function trackStages(writing: Pick<Writing, "stage" | "status" | "review">): TrackItem[] {
  const current = WRITING_STAGES.indexOf(writing.stage);
  const completed = writing.status === "completed" || writing.stage === "DONE";
  return TRACK_STAGES.map((stage) => {
    const label = STAGE_LABEL[stage];
    if (!writing.review && (stage === "REVIEW" || stage === "REVISE")) return { stage, label, state: "skipped" };
    if (completed) return { stage, label, state: "done" };
    const index = WRITING_STAGES.indexOf(stage);
    if (index < current) return { stage, label, state: "done" };
    if (index > current) return { stage, label, state: "pending" };
    const running: Partial<Record<Writing["status"], TrackState>> = {
      running: "active",
      paused: "paused",
      cancelled: "cancelled",
    };
    const state: TrackState = running[writing.status] ?? "failed";
    return { stage, label, state };
  });
}

export interface ToneLabel {
  label: string;
  tone: Tone;
}

const UNKNOWN: ToneLabel = { label: "Unknown", tone: "neutral" };

/** A lookup that never throws: an unknown value (a newer Worker) gets a neutral label of its own text. */
function lookup(table: Record<string, ToneLabel>, value: string): ToneLabel {
  return table[value] ?? (value ? { label: value, tone: "neutral" } : UNKNOWN);
}

export const WRITING_STATUS_TONE: Record<WritingStatus, ToneLabel> = {
  running: { label: "Running", tone: "info" },
  paused: { label: "Paused", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const REVIEW_STATUS_TONE: Record<SectionReviewStatus, ToneLabel> = {
  pending: { label: "Pending", tone: "neutral" },
  reviewed: { label: "Reviewed", tone: "info" },
  revised: { label: "Revised", tone: "success" },
  kept: { label: "Kept", tone: "warning" },
};

export const ISSUE_STATUS_TONE: Record<IssueStatus, ToneLabel> = {
  open: { label: "Open", tone: "neutral" },
  addressed: { label: "Addressed", tone: "success" },
  declined: { label: "Declined", tone: "warning" },
  unresolved: { label: "Unresolved", tone: "danger" },
};

export const SEVERITY_TONE: Record<IssueSeverity, ToneLabel> = {
  major: { label: "Major", tone: "danger" },
  minor: { label: "Minor", tone: "neutral" },
};

export const CHECK_LABEL: Record<QualityCheck, string> = {
  abbreviation: "Abbreviations",
  claim_strength: "Claim strength",
  sentence_length: "Sentence length",
  consistency: "Consistency",
  readability: "Readability",
};

export const statusTone = (status: string) => lookup(WRITING_STATUS_TONE, status);
export const reviewStatusTone = (status: string) => lookup(REVIEW_STATUS_TONE, status);
export const issueStatusTone = (status: string) => lookup(ISSUE_STATUS_TONE, status);
export const severityTone = (severity: string) => lookup(SEVERITY_TONE, severity);
export const kindLabel = (kind: string) => (KIND_LABEL as Record<string, string>)[kind] ?? kind;
export const checkLabel = (check: string) => (CHECK_LABEL as Record<string, string>)[check] ?? check;

export interface IssueFilter {
  status: IssueStatus | "all";
  severity: IssueSeverity | "all";
}

export const NO_FILTER: IssueFilter = { status: "all", severity: "all" };

export function filterIssues(issues: ReviewIssue[], filter: IssueFilter): ReviewIssue[] {
  return issues.filter(
    (i) =>
      (filter.status === "all" || i.status === filter.status) &&
      (filter.severity === "all" || i.severity === filter.severity),
  );
}

export interface IssueGroup {
  key: string;
  title: string;
  issues: ReviewIssue[];
}

/** Issues grouped by section, in the order of the sections; sections without a match are left out. */
export function groupIssues(
  issues: ReviewIssue[],
  sections: { key: string; title: string }[],
  filter: IssueFilter = NO_FILTER,
): IssueGroup[] {
  const kept = filterIssues(issues, filter);
  const known = new Set(sections.map((s) => s.key));
  const groups: IssueGroup[] = sections.map((s) => ({
    key: s.key,
    title: s.title,
    issues: kept.filter((i) => i.section_key === s.key),
  }));
  // An issue on a section the list doesn't name still shows, under its key.
  for (const key of new Set(kept.map((i) => i.section_key))) {
    if (!known.has(key)) groups.push({ key, title: key, issues: kept.filter((i) => i.section_key === key) });
  }
  return groups.filter((g) => g.issues.length > 0);
}

export function totalFindings(report: QualityReport): number {
  return Object.values(report.counts).reduce((n, c) => n + c, 0);
}

/** Items with a key that is unique among them, for lists whose natural key (a message, an offset) may repeat. */
export function withKeys<T>(items: readonly T[], base: (item: T) => string): { key: string; item: T }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const name = base(item);
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    return { key: n === 0 ? name : `${name}#${n}`, item };
  });
}

/** The title of each section by key, for views that only hold section keys. */
export function sectionTitles(sections: readonly { key: string; title: string }[]): Record<string, string> {
  return Object.fromEntries(sections.map((s) => [s.key, s.title]));
}

export function formatTokens(n: number): string {
  return n >= 10_000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : String(n);
}

/**
 * A writing can be resumed when it stopped for a reason it may recover from. A cancelled one cannot: the Worker
 * refuses to resume a writing that finished (completed or cancelled).
 */
export const canResume = (w: Pick<Writing, "status">) => w.status === "paused" || w.status === "failed";
export const canCancel = (w: Pick<Writing, "status">) => w.status === "running" || w.status === "paused";

export const DOWNLOADS = [
  "draft.md",
  "references.bib",
  "draft.json",
  "audit.json",
  "quality.json",
  "review.json",
] as const;
