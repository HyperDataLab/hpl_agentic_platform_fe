"use client";

import { useState } from "react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useWritingIssues } from "@/hooks/use-writings";
import type { IssueSeverity, IssueStatus, WritingSection } from "@/lib/api/services/writer-types";

import { ModelNote, StateNote, Tag } from "./writer-bits";
import {
  filterIssues,
  groupIssues,
  ISSUE_STATUS_TONE,
  type IssueFilter,
  issueStatusTone,
  NO_FILTER,
  SEVERITY_TONE,
  severityTone,
} from "./writer-helpers";

/** The model reviewer's issues, by section, each anchored to an exact quote. */
export function IssuesView({
  projectId,
  writingId,
  sections,
}: {
  projectId: string;
  writingId: string;
  sections: WritingSection[];
}) {
  const { data, isPending, error, refetch } = useWritingIssues(projectId, writingId);
  const [filter, setFilter] = useState<IssueFilter>(NO_FILTER);
  const issues = data?.issues ?? [];
  const groups = groupIssues(issues, sections, filter);
  const shown = filterIssues(issues, filter).length;

  if (error && !data) return <StateNote onRetry={() => void refetch()}>The issues could not be loaded.</StateNote>;
  if (isPending) return <p className="text-muted-foreground text-sm">Loading issues…</p>;
  if (issues.length === 0)
    return <p className="text-muted-foreground text-sm">The reviewer raised no issues, or the review did not run.</p>;

  return (
    <div className="flex flex-col gap-4">
      <ModelNote />
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
          Status
          <NativeSelect
            aria-label="Filter by status"
            size="sm"
            value={filter.status}
            onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as IssueStatus | "all" }))}
          >
            <NativeSelectOption value="all">All</NativeSelectOption>
            {(Object.keys(ISSUE_STATUS_TONE) as IssueStatus[]).map((s) => (
              <NativeSelectOption key={s} value={s}>
                {ISSUE_STATUS_TONE[s].label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </span>
        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
          Severity
          <NativeSelect
            aria-label="Filter by severity"
            size="sm"
            value={filter.severity}
            onChange={(e) => setFilter((f) => ({ ...f, severity: e.target.value as IssueSeverity | "all" }))}
          >
            <NativeSelectOption value="all">All</NativeSelectOption>
            {(Object.keys(SEVERITY_TONE) as IssueSeverity[]).map((s) => (
              <NativeSelectOption key={s} value={s}>
                {SEVERITY_TONE[s].label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </span>
        <span className="text-muted-foreground text-xs">
          {shown} of {issues.length}
        </span>
      </div>
      {groups.length === 0 && <p className="text-muted-foreground text-sm">No issue matches the filter.</p>}
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2">
          <h3 className="font-semibold text-sm">{group.title}</h3>
          <ul className="flex flex-col gap-2">
            {group.issues.map((issue) => (
              <li key={issue.issue_id} className="flex flex-col gap-2 rounded-xl border bg-card p-3 text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag tone={severityTone(issue.severity).tone}>{severityTone(issue.severity).label}</Tag>
                  <Tag tone="neutral" className="capitalize">
                    {issue.category}
                  </Tag>
                  <Tag tone={issueStatusTone(issue.status).tone} className="ml-auto">
                    {issueStatusTone(issue.status).label}
                  </Tag>
                </div>
                {issue.quote ? (
                  <blockquote className="border-l-2 pl-3 text-muted-foreground italic">{issue.quote}</blockquote>
                ) : (
                  <p className="text-muted-foreground text-xs italic">Omission: nothing in the section to quote.</p>
                )}
                <p>{issue.issue}</p>
                <p className="text-muted-foreground">
                  <b className="font-medium text-foreground">Suggestion.</b> {issue.suggestion}
                </p>
                {issue.response && (
                  <p className="rounded-lg bg-muted/60 px-2.5 py-2 text-muted-foreground">
                    <b className="font-medium text-foreground">Reviser.</b> {issue.response}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
