"use client";

import { useState } from "react";

import { cn } from "cn";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { SnowballPaper, SnowballSummary } from "@/lib/run-stream/contract";

import { Pane } from "./scene-ui";

/** Papers shown before "Show all". */
const SHOWN = 8;

const ORIGIN: Record<SnowballPaper["origin"], { label: string; tone: string; why: string }> = {
  backward: {
    label: "Cited by seeds",
    tone: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
    why: "In the seeds' reference lists; no query returned it.",
  },
  forward: {
    label: "Cites seeds",
    tone: "bg-amber-500/14 text-amber-700 dark:text-amber-300",
    why: "Cites several seeds; no query returned it.",
  },
  search: {
    label: "Already found",
    tone: "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300",
    why: "A query found it; the citation links mark it central, so screening may keep it past the cap.",
  },
};

/** "cited by 5 seeds, cites 1" in words, only the parts that are there. */
function links(p: SnowballPaper) {
  const parts = [];
  if (p.cited_by_seeds) parts.push(`cited by ${p.cited_by_seeds}`);
  if (p.cites_seeds) parts.push(`cites ${p.cites_seeds}`);
  return parts.join(", ");
}

/** The citation snowball of the search: seeds, what it added from the citation graph, and why. */
export function SnowballPane({ data, live }: { data: SnowballSummary; live: boolean }) {
  const [all, setAll] = useState(false);
  const papers = data.papers ?? [];
  const shown = all ? papers : papers.slice(0, SHOWN);
  const top = Math.max(1, ...papers.map((p) => p.seed_links));
  const errors = data.errors ?? [];
  const aside = [
    data.seeds != null && `${data.seeds} seed papers`,
    data.requests != null && `${data.requests} OpenAlex requests`,
    data.added != null && `+${data.added} papers`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pane title="Citation snowball" aside={aside || undefined}>
      <p className="-mt-2 mb-3 text-muted-foreground text-xs">
        Keyword queries miss papers whose titles use other words. The seeds are papers found by two or more planned
        queries, plus your PaperLab papers. The snowball follows their references (backward) and the papers citing them
        (forward), and keeps works linked to at least {data.min_links ?? 2} seeds, however old.
      </p>
      {papers.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {shown.map((p, i) => {
            const origin = ORIGIN[p.origin] ?? ORIGIN.search;
            return (
              <motion.li
                key={p.paper_id}
                initial={live ? { opacity: 0, y: 4 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: live ? i * 0.05 : 0 }}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs"
                title={origin.why}
              >
                <span
                  className={cn(
                    "inline-flex h-5 w-24 items-center justify-center rounded-md font-medium text-[10.5px]",
                    origin.tone,
                  )}
                >
                  {origin.label}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium" title={p.title}>
                    {p.title}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {p.year ?? "n.d."} · {p.citations.toLocaleString("en-US")} citations · {links(p)} seeds
                  </span>
                </span>
                <span className="flex w-24 items-center gap-1.5" title={`${p.seed_links} links to the seed papers`}>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                    <i
                      className="block h-full rounded-full bg-violet-500"
                      style={{ width: `${(p.seed_links / top) * 100}%` }}
                    />
                  </span>
                  <b className="w-6 text-right font-mono tabular-nums">{p.seed_links}</b>
                </span>
              </motion.li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground text-xs">
          No work outside the search was linked to enough seeds
          {data.seeds_with_refs != null ? ` (${data.seeds_with_refs} seeds had a reference list)` : ""}.
        </p>
      )}
      {papers.length > SHOWN && (
        <Button variant="ghost" size="xs" className="mt-2 self-start" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${papers.length} papers`}
        </Button>
      )}
      {errors.map((e) => (
        <p key={e} className="mt-2 text-muted-foreground text-xs">
          Snowball: {e}
        </p>
      ))}
    </Pane>
  );
}
