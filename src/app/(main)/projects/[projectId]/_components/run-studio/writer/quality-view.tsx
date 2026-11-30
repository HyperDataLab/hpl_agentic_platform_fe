"use client";

import { useWritingQuality } from "@/hooks/use-writings";
import type { QualityCheck } from "@/lib/api/services/writer-types";

import { ModelNote, StateNote, Tag } from "./writer-bits";
import { CHECK_LABEL, checkLabel, sectionTitles, totalFindings, withKeys } from "./writer-helpers";

/** quality.json: automatic checks on the final text. They are candidates for the author, never errors. */
export function QualityView({
  projectId,
  writingId,
  enabled,
  sections: planned,
}: {
  projectId: string;
  writingId: string;
  enabled: boolean;
  /** The writing's sections, whose titles head the findings (the report only holds their keys). */
  sections: { key: string; title: string }[];
}) {
  const { data, isPending, error, refetch } = useWritingQuality(projectId, writingId, enabled);
  const titles = sectionTitles(planned);
  if (!enabled)
    return <p className="text-muted-foreground text-sm">The quality report is ready once the writing completes.</p>;
  if (error && !data)
    return <StateNote onRetry={() => void refetch()}>The quality report could not be loaded.</StateNote>;
  if (isPending) return <p className="text-muted-foreground text-sm">Loading quality report…</p>;
  if (!data) return <p className="text-muted-foreground text-sm">The writer produced no quality report.</p>;
  const sections = data.sections.filter((s) => s.findings.length > 0);
  return (
    <div className="flex flex-col gap-4">
      <ModelNote>Automatic checks. Findings are candidates for you to look at, not errors.</ModelNote>
      {data.assessment && <p className="text-sm">{data.assessment}</p>}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {(Object.keys(CHECK_LABEL) as QualityCheck[]).map((check) => (
          <li key={check} className="flex flex-col rounded-xl border bg-card px-3 py-2">
            <span className="font-semibold text-lg tabular-nums">{data.counts[check] ?? 0}</span>
            <span className="text-muted-foreground text-xs">{CHECK_LABEL[check]}</span>
          </li>
        ))}
      </ul>
      {totalFindings(data) === 0 && <p className="text-muted-foreground text-sm">No findings.</p>}
      {sections.map((section) => (
        <section key={section.key} className="flex flex-col gap-2">
          <h3 className="flex flex-wrap items-baseline gap-2 font-semibold text-sm">
            {titles[section.key] ?? section.key}
            <span className="font-normal text-muted-foreground text-xs">
              {section.words} words · {section.sentences} sentences
              {section.flesch_reading_ease !== null && ` · Flesch ${Math.round(section.flesch_reading_ease)}`}
            </span>
          </h3>
          <ul className="flex flex-col gap-2">
            {withKeys(section.findings, (f) => `${f.check}-${f.start}-${f.end}`).map(({ key, item: f }) => (
              <li key={key} className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-sm">
                <div className="flex items-center gap-1.5">
                  <Tag tone="neutral">{checkLabel(f.check)}</Tag>
                  <Tag tone={f.severity === "warning" ? "warning" : "info"}>{f.severity}</Tag>
                </div>
                <p>{f.message}</p>
                {f.quote && <blockquote className="border-l-2 pl-3 text-muted-foreground italic">{f.quote}</blockquote>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
