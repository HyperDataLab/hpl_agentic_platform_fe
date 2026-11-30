/**
 * The research-writer Worker's API (hpl_agentic_writer, README "Public API"), as this app reads it.
 * A writing turns one completed idea2hypothesis run into a cited research proposal or literature review:
 * EVIDENCE_INDEX → OUTLINE → DRAFT_AND_AUDIT → QUALITY → REVIEW → REVISE → ASSEMBLE.
 */

export const WRITING_KINDS = ["research_proposal", "literature_review"] as const;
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

export type SectionReviewStatus = "pending" | "reviewed" | "revised" | "kept";

export interface WritingSection {
  key: string;
  title: string;
  /** pending | drafted */
  status: string;
  attempts: number;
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

export type IssueSeverity = "major" | "minor";
export type IssueCategory = "argument" | "evidence" | "clarity" | "structure" | "scope" | "omission";
export type IssueStatus = "open" | "addressed" | "declined" | "unresolved";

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

export type QualityCheck = "abbreviation" | "claim_strength" | "sentence_length" | "consistency" | "readability";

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
  llm: { base_url: string; api_key: string; model: string };
}
