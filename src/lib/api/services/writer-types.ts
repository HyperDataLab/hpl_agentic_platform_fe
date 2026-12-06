/**
 * The research-writer Worker's API (hpl_agentic_writer, README "Public API"), as this app reads it.
 * A writing turns one completed idea2hypothesis run into a cited research proposal or literature review:
 * EVIDENCE_INDEX → OUTLINE → DRAFT_AND_AUDIT → QUALITY → REVIEW → REVISE → ASSEMBLE.
 */

export const WRITING_KINDS = ["research_proposal", "literature_review", "paper"] as const;
export type WritingKind = (typeof WRITING_KINDS)[number];
export const WRITING_LANGUAGES = ["en", "vi"] as const;
export type WritingLanguage = (typeof WRITING_LANGUAGES)[number];

export const WRITING_STATUSES = ["running", "paused", "completed", "failed", "cancelled"] as const;
export type WritingStatus = (typeof WRITING_STATUSES)[number];

/** The stages in order. REVIEW and REVISE are skipped when the writing was created with `review: false`. */
export const WRITING_STAGES = [
  "SNAPSHOT",
  "EVIDENCE_INDEX",
  "OUTLINE",
  "DRAFT_AND_AUDIT",
  "QUALITY",
  "REVIEW",
  "REVISE",
  "ASSEMBLE",
  "DONE",
] as const;
export type WritingStage = (typeof WRITING_STAGES)[number];

export interface Writing {
  writing_id: string;
  project_id: string;
  run_id: string;
  kind: WritingKind;
  language: WritingLanguage;
  title: string;
  status: WritingStatus;
  stage: WritingStage;
  message: string | null;
  error_code: string | null;
  model: string;
  /** 1: REVIEW and REVISE run; 0: skipped. */
  review: number;
  input_tokens: number;
  output_tokens: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export const REVIEW_STATUSES = ["pending", "reviewed", "revised", "kept"] as const;
export type SectionReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface WritingSection {
  key: string;
  title: string;
  /** pending | drafted */
  status: string;
  attempts: number;
  /** Figures the audit found in no evidence card, one message each. */
  warnings: string[];
  review_status: SectionReviewStatus;
  /** Set when the reviewer gave no valid answer for the section ("review failed: …"). */
  review_note?: string | null;
}

export interface WritingDetail extends Writing {
  sections: WritingSection[];
  sections_planned: number;
  inputs: { path: string; sha256: string; size_bytes: number }[];
}

export interface WritingEvent {
  seq: number;
  ts: string;
  type: string;
  stage: string | null;
  payload: Record<string, unknown>;
}

export const ISSUE_SEVERITIES = ["major", "minor"] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];
export const ISSUE_CATEGORIES = ["argument", "evidence", "clarity", "structure", "scope", "omission"] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
export const ISSUE_STATUSES = ["open", "addressed", "declined", "unresolved"] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** A model reviewer's issue on one section; the quote is exact text of the section ('' for an omission). */
export interface ReviewIssue {
  section_key: string;
  issue_id: string;
  severity: IssueSeverity;
  category: IssueCategory;
  quote: string;
  issue: string;
  suggestion: string;
  status: IssueStatus;
  response: string | null;
}

/** A sentence the writer removed in code once the model could not fix it (section_key null: the outline). */
export interface RemovedSentence {
  section_key: string | null;
  stage: string | null;
  note: string;
}

export const QUALITY_CHECKS = [
  "abbreviation",
  "claim_strength",
  "sentence_length",
  "consistency",
  "readability",
] as const;
export type QualityCheck = (typeof QUALITY_CHECKS)[number];

export interface QualityFinding {
  check: QualityCheck;
  severity: "info" | "warning";
  message: string;
  quote: string;
  start: number;
  end: number;
}

/** output/quality.json: automatic checks on the final text, candidates for the author, never errors. */
export interface QualityReport {
  assessment: string;
  language: string;
  sections: {
    key: string;
    words: number;
    sentences: number;
    mean_sentence_words: number;
    flesch_reading_ease: number | null;
    boosters: number;
    hedges: number;
    findings: QualityFinding[];
  }[];
  counts: Record<QualityCheck, number>;
}

/** The files a writing can serve (GET …/files/:name); the output ones exist once the writing completed. */
export const WRITING_FILES = [
  "draft.md",
  "draft.json",
  "references.bib",
  "audit.json",
  "quality.json",
  "review.json",
  "outline.json",
  "evidence_index.json",
] as const;
export type WritingFile = (typeof WRITING_FILES)[number];

export interface CreateWritingRequest {
  run_id: string;
  kind?: WritingKind;
  language?: WritingLanguage;
  title?: string;
  /** Default true: run the model review and the issue-guided revision. */
  review?: boolean;
  /** Left out when the person has no key of their own: the writer then uses the lab's shared 9router. */
  llm?: { base_url: string; api_key: string; model: string };
}
