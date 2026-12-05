"use client";

import { type ReactNode, useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronRight, Flag, Play, Plus, Sparkles, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useLlmChoice } from "@/hooks/use-shared-llm";
import { classifyTopic, MAX_CLASSIFY_CHARS, MIN_CLASSIFY_CHARS } from "@/lib/api/services/fetch-bank";
import type { RunSources } from "@/lib/api/services/fetch-runs";
import type { GateKind, IntentKind, ReviewMode, RunInput } from "@/lib/run-stream/contract";
import { SHOW_REVIEW_MODE } from "@/lib/run-stream/features";

import { ClaimTypeHint } from "./claim-type-hint";
import { EXAMPLE_QUESTIONS, FRAMING_KIND, FRAMING_LABEL, framingId, inferFraming, type RunKind } from "./infer-case";
import { LlmChoiceLine, LlmKeyNotice, refuseWithoutLlm } from "./llm-choice";
import { MODES, PIPELINE, RUN_MODES, STAGE_SHORT, STOP_INFO, stopsFor } from "./run-meta";
import { SourcesInput, selectedCorpora, useRunSources } from "./run-sources";

/** Fields suggested from the words of the topic. The person keeps, removes or adds to them. */
const FIELD_HINTS: [RegExp, string][] = [
  [/\b(sleep|insomnia|circadian|nap)/i, "Sleep science"],
  [/\b(exam|grade|gpa|student|undergrad|school|learning outcome|academic)/i, "Educational psychology"],
  [/\b(stress|anxiety|wellbeing|well-being|mood|depress)/i, "Psychology"],
  [/\b(survey|questionnaire|self-report)/i, "Survey statistics"],
  [/\b(neural|deep learning|transformer|federated|classifier|model training)/i, "Machine learning"],
  [/\b(distributed|asynchronous|byzantine|network|latency)/i, "Distributed systems"],
  [/\b(patient|clinical|hospital|disease|treatment)/i, "Clinical research"],
];

function suggestFields(topic: string) {
  return FIELD_HINTS.filter(([re]) => re.test(topic)).map(([, field]) => field);
}

// The backend's limits for a research case.
const MIN_TOPIC = 12;
const SUGGEST_DELAY_MS = 800;
const MAX_TOPIC = 2000;
const MAX_FIELDS = 6;
/** Fields picked for the person before they open the options. */
const AUTO_FIELDS = 3;
const MIN_INTENT = 12;
const MAX_CONTEXT = 4000;
const MAX_ITEM = 500;
const MAX_CONSTRAINTS = 20;
const MAX_REFERENCES = 30;

/** What the researcher means to do. Exploring a dataset needs a dataset, which this form does not pick yet. */
export const INTENTS: { kind: RunKind; label: string; line: string }[] = [
  { kind: "test", label: "Test a claim", line: "Check a claim you already hold." },
  { kind: "compare", label: "Compare", line: "Compare methods, conditions or groups." },
  { kind: "explain", label: "Explain", line: "Find what explains an outcome." },
];

/** The Writing Bank claim types related to each kind of run, shown as a hint under the chosen card. */
export const INTENT_CLAIM_TYPES: Record<(typeof INTENTS)[number]["kind"], readonly string[]> = {
  test: ["ct.causal", "ct.correlational", "ct.predictive", "ct.generalisation"],
  compare: ["ct.comparative", "ct.methodological"],
  explain: ["ct.mechanistic", "ct.causal"],
};

/** The Writing Bank framing types (objective, research question, hypothesis) related to each kind of run. */
export const INTENT_FRAMINGS: Record<(typeof INTENTS)[number]["kind"], readonly string[]> = {
  test: ["fr.objective-evaluate", "fr.question-causal", "fr.question-relational", "fr.hypothesis-directional"],
  compare: ["fr.objective-compare", "fr.question-comparative", "fr.hypothesis-cs-performance"],
  explain: ["fr.objective-explain", "fr.question-causal", "fr.question-exploratory"],
};

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const ORDER: GateKind[] = ["charter", "scope", "screen", "hypotheses", "accept", "decision", "report", "publish"];

/** Stops a run in this mode makes: the charter, then the stage stops. */
export function stopCount(mode: ReviewMode) {
  return stopsFor(mode).length;
}

export function StopsPreview({ mode }: { mode: ReviewMode }) {
  const stops = [...stopsFor(mode)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const rows = [
    ...stops.map((k) => ({ key: k, title: STOP_INFO[k].title, text: `${STOP_INFO[k].where}. ${STOP_INFO[k].what}` })),
  ];
  const perRound = stops.filter((k) => k === "hypotheses" || k === "decision").length;
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b className="font-semibold text-sm">Where this run stops for you</b>
        <span className="text-muted-foreground text-xs">
          {rows.length
            ? `${rows.length} stop${rows.length > 1 ? "s" : ""}${perRound ? `, plus ${perRound} more per extra round` : ""}`
            : "No stops"}
        </span>
      </div>
      <ol className="flex gap-1 pt-4">
        {PIPELINE.map((p) => {
          // The charter stop comes before its stage starts; the others close their stage.
          const before = stops.some((k) => k === "charter" && STOP_INFO[k].stage === p.stage);
          const after = stops.some((k) => k !== "charter" && STOP_INFO[k].stage === p.stage);
          return (
            <li key={p.stage} className="relative flex min-w-0 flex-1 flex-col gap-1.5">
              {[
                { on: before, side: "-left-1" },
                { on: after, side: "-right-2" },
              ].map(({ on, side }) => (
                <motion.span
                  key={side}
                  className={cn("absolute -top-4 text-amber-500", side)}
                  initial={false}
                  animate={{ scale: on ? 1 : 0, opacity: on ? 1 : 0 }}
                  transition={{ type: "spring", stiffness: 500, damping: 22 }}
                >
                  <Flag className="size-3.5 fill-amber-500/25" />
                </motion.span>
              ))}
              <i className="h-1 rounded-full bg-muted" />
              <span className="truncate text-[11px] text-muted-foreground">{STAGE_SHORT[p.stage]}</span>
            </li>
          );
        })}
      </ol>
      {rows.length ? (
        <ul className="flex flex-col gap-2">
          <AnimatePresence initial={false} mode="popLayout">
            {rows.map((row, i) => (
              <motion.li
                key={row.key}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="grid grid-cols-[20px_1fr] gap-2.5 text-sm"
              >
                <span className="grid size-5 place-items-center rounded-full bg-amber-500/15 font-mono font-semibold text-[11px] text-amber-800 dark:text-amber-300">
                  {i + 1}
                </span>
                <span>
                  <b className="font-medium">{row.title}</b>
                  <span className="block text-muted-foreground text-xs">{row.text}</span>
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">
          The PI makes every call. You can still pause, watch, or read every decision in the activity log.
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        Between stops the agents keep working. You can pause, watch, or leave; the run keeps going, and the sidebar
        shows when it needs you.
      </p>
    </div>
  );
}

/** The parts a run cannot start without, and how the form names them when one is missing. */
type Need = "topic" | "intent";
const NEEDS: Record<Need, string> = {
  topic: "your question",
  intent: "a full sentence on what you will do with the result",
};

const listed = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : (items[0] ?? "");

/** How far a text is from its minimum length, as the field shows it while you type. */
function lengthHint(text: string, min: number) {
  const short = min - text.trim().length;
  if (short <= 0) return null;
  return short === min ? `At least ${min} characters` : `${short} more character${short === 1 ? "" : "s"}`;
}

/**
 * The research case a run starts from, within the backend's limits. Shared by the composer and the dialog; `prefix`
 * keeps the ids of the two forms apart.
 */
export function useTopicDraft(prefix: string) {
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState<IntentKind | null>(null);
  const [intent, setIntent] = useState("");
  const [context, setContext] = useState("");
  const [constraints, setConstraints] = useState("");
  const [references, setReferences] = useState("");
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [newField, setNewField] = useState("");
  // Set by a start that was refused: from then on, what is missing is marked.
  const [checked, setChecked] = useState(false);
  const ids = {
    topic: `${prefix}-topic`,
    kind: `${prefix}-kind`,
    intent: `${prefix}-intent`,
    field: `${prefix}-field`,
    case: `${prefix}-case`,
  };
  // Only the question is required. The kind is read from it, and the purpose is optional: once typed, it needs a
  // full sentence.
  const short: Record<Need, boolean> = {
    topic: topic.trim().length < MIN_TOPIC,
    intent: intent.trim().length > 0 && intent.trim().length < MIN_INTENT,
  };
  const missing = (Object.keys(short) as Need[]).filter((need) => short[need]);
  // The kind the person picked, or the one the question reads as through its Writing Bank framing.
  const framing = inferFraming(topic);
  const effectiveKind: RunKind = kind && kind !== "explore_dataset" ? kind : FRAMING_KIND[framing];
  // Fields suggested by the bank from the topic, once typing has paused. A late answer for an older topic is never used.
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(topic.trim()), SUGGEST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [topic]);
  const classified = useQuery({
    queryKey: ["writing-bank", "classify", settled],
    queryFn: () => classifyTopic(settled),
    enabled: settled.length >= MIN_CLASSIFY_CHARS && settled.length <= MAX_CLASSIFY_CHARS,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const current = settled === topic.trim() ? classified.data : null;
  const bankNames = [
    ...new Map(
      (current ?? [])
        .flatMap((item) => [item.subfield.name, item.topic.name])
        .filter((name) => name.length >= 2 && name.length <= 60)
        .map((name) => [name.toLowerCase(), name] as const),
    ).values(),
  ];
  const has = (list: string[], name: string) => list.some((f) => f.toLowerCase() === name.toLowerCase());
  // Fields picked for the person: the ones the words suggest, topped up from OpenAlex. Removed ones stay removed.
  const picked = suggestFields(topic).filter((f) => !removed.includes(f));
  for (const name of bankNames) {
    if (picked.length >= AUTO_FIELDS) break;
    if (!removed.includes(name) && !has(picked, name)) picked.push(name);
  }
  const fields = [...picked, ...added.filter((f) => !has(picked, f))].slice(0, MAX_FIELDS);
  const bankSuggestions = bankNames.filter((name) => !has(fields, name));
  const addSuggested = (name: string) => {
    if (fields.length >= MAX_FIELDS || fields.some((f) => f.toLowerCase() === name.toLowerCase())) return;
    setAdded((list) => [...list, name]);
    setRemoved((list) => list.filter((f) => f !== name));
  };
  const addField = () => {
    const field = newField.trim();
    if (!field) return;
    if (field.length < 2) {
      toast.error("A field needs at least 2 characters.");
      return;
    }
    if (fields.some((f) => f.toLowerCase() === field.toLowerCase())) {
      setNewField("");
      return;
    }
    if (fields.length >= MAX_FIELDS) {
      toast.error(`Keep at most ${MAX_FIELDS} fields.`);
      return;
    }
    setAdded((list) => [...list, field]);
    setRemoved((list) => list.filter((f) => f !== field));
    setNewField("");
  };
  /** True when the run can start. Otherwise marks what is missing, says so and moves to the first gap. */
  const check = () => {
    if (!missing.length) return true;
    setChecked(true);
    toast.error(`Still needed: ${listed(missing.map((need) => NEEDS[need]))}.`);
    const first = missing[0];
    document.getElementById(ids[first])?.focus();
    return false;
  };
  return {
    ids,
    topic,
    setTopic,
    /** The kind the person picked; null while it is read from the question. */
    kind,
    setKind,
    effectiveKind,
    /** The Writing Bank research-question framing the question reads as. */
    framing,
    intent,
    setIntent,
    context,
    setContext,
    constraints,
    setConstraints,
    references,
    setReferences,
    fields,
    newField,
    setNewField,
    addField,
    bankSuggestions,
    addSuggested,
    removeField: (field: string) => {
      setRemoved((list) => [...list, field]);
      setAdded((list) => list.filter((f) => f !== field));
    },
    /** Marked once a start was refused, and only while it is still missing. */
    invalid: (need: Need) => checked && short[need],
    check,
    words: topic.trim() ? topic.trim().split(/\s+/).length : 0,
    reset: () => {
      setTopic("");
      setKind(null);
      setIntent("");
      setContext("");
      setConstraints("");
      setReferences("");
      setRemoved([]);
      setAdded([]);
      setNewField("");
      setChecked(false);
    },
    /** What the run starts from, or null after saying why it can't start yet. */
    input: (): RunInput | null => {
      if (!check()) return null;
      if (fields.length > MAX_FIELDS) {
        toast.error(`Keep at most ${MAX_FIELDS} fields.`);
        return null;
      }
      const limits = lines(constraints);
      const refs = lines(references);
      if (limits.length > MAX_CONSTRAINTS) {
        toast.error(`Keep at most ${MAX_CONSTRAINTS} constraints.`);
        return null;
      }
      if (limits.some((line) => line.length > MAX_ITEM)) {
        toast.error(`Each constraint can be at most ${MAX_ITEM} characters.`);
        return null;
      }
      if (refs.length > MAX_REFERENCES) {
        toast.error(`Keep at most ${MAX_REFERENCES} references.`);
        return null;
      }
      if (refs.some((line) => line.length < 3 || line.length > MAX_ITEM)) {
        toast.error(`Each reference needs 3 to ${MAX_ITEM} characters.`);
        return null;
      }
      return {
        problem: topic.trim(),
        // Without a stated purpose, the question itself is the intent, as for runs started elsewhere.
        intent: { kind: effectiveKind, text: intent.trim() || topic.trim() },
        context: context.trim(),
        constraints: limits,
        references: refs.map((citation) => ({ citation })),
        domains: fields,
      };
    },
  };
}

type TopicDraft = ReturnType<typeof useTopicDraft>;

/** A field's help line, with what it still needs on the right while you type. */
function Hint({ children, need }: { children: ReactNode; need: string | null }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <FieldDescription className="min-w-0 flex-1 basis-60">{children}</FieldDescription>
      {need && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{need}</span>}
    </div>
  );
}

export function TopicInput({
  draft,
  className,
  autoFocus,
  onSubmit,
}: {
  draft: TopicDraft;
  className?: string;
  autoFocus?: boolean;
  /** Ctrl/Cmd+Enter in the box starts the run. */
  onSubmit?: () => void;
}) {
  const invalid = draft.invalid("topic");
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={draft.ids.topic} className={className}>
        What do you want to find out?
      </FieldLabel>
      <Textarea
        id={draft.ids.topic}
        value={draft.topic}
        onChange={(e) => draft.setTopic(e.target.value)}
        onKeyDown={(e) => {
          if (onSubmit && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onSubmit();
          }
        }}
        maxLength={MAX_TOPIC}
        aria-invalid={invalid}
        placeholder="Ask it like you would ask a colleague. English or Vietnamese both work."
        className="font-(family-name:--font-lora) min-h-24 text-[17px] text-foreground leading-snug md:text-[17px]"
        autoFocus={autoFocus}
      />
      {invalid ? (
        <Hint need={lengthHint(draft.topic, MIN_TOPIC)}>
          Write the question the run should answer, in at least {MIN_TOPIC} characters.
        </Hint>
      ) : (
        !draft.topic.trim() && <ExampleQuestions draft={draft} />
      )}
    </Field>
  );
}

/** One-click questions for an empty box, so nobody starts from a blank page. */
function ExampleQuestions({ draft }: { draft: TopicDraft }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-muted-foreground text-xs">Or start from an example:</span>
      <div className="flex flex-col gap-1">
        {EXAMPLE_QUESTIONS.map((example) => (
          <button
            key={example.text}
            type="button"
            onClick={() => {
              draft.setTopic(example.text);
              document.getElementById(draft.ids.topic)?.focus();
            }}
            className="flex items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span>
              {example.text}
              <span className="ml-1.5 whitespace-nowrap rounded bg-muted px-1 py-px text-[11px] text-muted-foreground">
                {FRAMING_LABEL[example.framing]}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The bank framings shown for the chosen kind, with the one the question reads as first when it fits that kind. */
function framingsFor(draft: TopicDraft) {
  const own = framingId(draft.framing);
  const related = INTENT_FRAMINGS[draft.effectiveKind];
  return FRAMING_KIND[draft.framing] === draft.effectiveKind && draft.topic.trim()
    ? [own, ...related.filter((id) => id !== own)]
    : related;
}

/** What the run is for: the kind of answer, read from the question until the person picks one, and an optional purpose. */
export function IntentInput({ draft }: { draft: TopicDraft }) {
  const { ids } = draft;
  const autoLine = draft.topic.trim()
    ? `Your question reads as a ${FRAMING_LABEL[draft.framing].toLowerCase()} in the Writing Bank's terms. Pick another if it's wrong.`
    : "Read from your question once you type it.";
  const intentInvalid = draft.invalid("intent");
  return (
    <>
      <Field>
        <FieldLabel id={`${ids.kind}-label`}>What should the run do?</FieldLabel>
        <RadioGroup
          id={ids.kind}
          value={draft.effectiveKind}
          onValueChange={(value) => draft.setKind(value as IntentKind)}
          aria-labelledby={`${ids.kind}-label`}
          className="grid gap-2 sm:grid-cols-3"
        >
          {INTENTS.map((it) => (
            <label
              key={it.kind}
              htmlFor={`${ids.kind}-${it.kind}`}
              className={cn(
                "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border bg-background px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                draft.effectiveKind === it.kind && "border-foreground ring-1 ring-foreground",
              )}
            >
              <RadioGroupItem id={`${ids.kind}-${it.kind}`} value={it.kind} className="row-span-2 mt-0.5" />
              <span className="font-semibold text-foreground text-sm">{it.label}</span>
              <span className="text-muted-foreground text-xs leading-snug">{it.line}</span>
            </label>
          ))}
        </RadioGroup>
        <FieldDescription>
          {draft.kind ? (
            <>
              You picked this.{" "}
              <button type="button" className="underline underline-offset-4" onClick={() => draft.setKind(null)}>
                Read it from my question again
              </button>
            </>
          ) : (
            autoLine
          )}
        </FieldDescription>
        <ClaimTypeHint ids={INTENT_CLAIM_TYPES[draft.effectiveKind]} framingIds={framingsFor(draft)} />
      </Field>
      <Field data-invalid={intentInvalid}>
        <FieldLabel htmlFor={ids.intent}>What will you do with the result? (optional)</FieldLabel>
        <Input
          id={ids.intent}
          value={draft.intent}
          onChange={(e) => draft.setIntent(e.target.value)}
          maxLength={MAX_TOPIC}
          aria-invalid={intentInvalid}
          placeholder="Decide which aggregation rule to use in our asynchronous FL testbed"
          className="bg-background text-foreground"
        />
        <Hint need={draft.intent.trim() ? lengthHint(draft.intent, MIN_INTENT) : null}>
          {intentInvalid
            ? `Say in one sentence what the answer is for, in at least ${MIN_INTENT} characters, or leave it empty.`
            : "Helps the PI judge what a useful answer looks like. Left empty, it aims to answer the question itself."}
        </Hint>
      </Field>
    </>
  );
}

/** The optional parts of the case. None blocks the run. */
export function CaseDetailsInput({ draft }: { draft: TopicDraft }) {
  const id = draft.ids.case;
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${id}-context`}>Context</FieldLabel>
        <Textarea
          id={`${id}-context`}
          value={draft.context}
          onChange={(e) => draft.setContext(e.target.value)}
          maxLength={MAX_CONTEXT}
          placeholder="Background the agents should know: your setting, what you have tried, who the result is for."
          className="min-h-20 bg-background"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-constraints`}>Constraints</FieldLabel>
        <Textarea
          id={`${id}-constraints`}
          value={draft.constraints}
          onChange={(e) => draft.setConstraints(e.target.value)}
          placeholder={"One per line, for example:\nOnly public datasets\nNo studies before 2015"}
          className="min-h-20 bg-background"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-references`}>Papers you already know</FieldLabel>
        <Textarea
          id={`${id}-references`}
          value={draft.references}
          onChange={(e) => draft.setReferences(e.target.value)}
          placeholder={"One per line: a DOI, a URL or a title, for example:\nhttps://arxiv.org/abs/1602.05629"}
          className="min-h-20 bg-background"
        />
        <FieldDescription>The literature search starts from them.</FieldDescription>
      </Field>
    </>
  );
}

/** A section inside the options, with a small heading. */
function OptionGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Everything besides the question, folded away behind one line that says what the run will do with the defaults.
 * Nothing in here is needed to start.
 */
export function RunOptions({
  draft,
  sources,
  onSourcesChange,
  mode,
  onModeChange,
}: {
  draft: TopicDraft;
  sources: RunSources;
  onSourcesChange(sources: RunSources): void;
  /** Shown when the involvement is picked here; the composer has its own toggle. */
  mode?: ReviewMode;
  onModeChange?(mode: ReviewMode): void;
}) {
  const [open, setOpen] = useState(false);
  // Open the options when a start was refused over something in them.
  const intentInvalid = draft.invalid("intent");
  useEffect(() => {
    if (intentInvalid) setOpen(true);
  }, [intentInvalid]);
  const kind = INTENTS.find((it) => it.kind === draft.effectiveKind)?.label ?? "";
  const corpora = selectedCorpora(sources).length;
  const extras = [sources.lab_kg, sources.sciatlas, sources.fulltext && !corpora].filter(Boolean).length;
  const summary = [
    draft.kind ? kind : `${kind} (${FRAMING_LABEL[draft.framing].toLowerCase()})`,
    draft.fields.length ? listed(draft.fields.slice(0, 3)) + (draft.fields.length > 3 ? " …" : "") : null,
    extras ? `OpenAlex + ${extras} more source${extras > 1 ? "s" : ""}` : "OpenAlex",
    corpora ? `${corpora} PaperLab corpus${corpora > 1 ? "es" : ""} read in full text` : null,
    mode && SHOW_REVIEW_MODE ? `${MODES[mode].label} involvement` : null,
  ].filter(Boolean);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ChevronRight
            className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
          />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">Options</span>
            <span className="text-muted-foreground text-xs">
              {draft.topic.trim().length >= MIN_TOPIC
                ? `${summary.join(" · ")}. Fine to leave as is.`
                : "Run type, fields and sources are set from your question. Fine to leave as is."}
            </span>
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3 flex flex-col gap-6 rounded-xl bg-muted/50 p-4">
        <OptionGroup title="Goal">
          <IntentInput draft={draft} />
        </OptionGroup>
        <OptionGroup title="Where to look">
          <FieldsInput draft={draft} />
          <SourcesInput value={sources} onChange={onSourcesChange} />
        </OptionGroup>
        {mode && onModeChange && SHOW_REVIEW_MODE && (
          <OptionGroup title="Your involvement">
            <Field>
              <FieldLabel>How often should Popper stop and ask you?</FieldLabel>
              <RadioGroup
                value={mode}
                onValueChange={(v) => onModeChange(v as ReviewMode)}
                className="grid gap-2 sm:grid-cols-2"
              >
                {RUN_MODES.map((key) => (
                  <label
                    key={key}
                    htmlFor={`${draft.ids.case}-mode-${key}`}
                    className={cn(
                      "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border bg-background px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                      mode === key && "border-foreground ring-1 ring-foreground",
                    )}
                  >
                    <RadioGroupItem id={`${draft.ids.case}-mode-${key}`} value={key} className="row-span-2 mt-0.5" />
                    <span className="flex items-center gap-2 font-semibold text-sm">
                      {MODES[key].label}
                      {key === "light" && (
                        <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground">
                          Recommended
                        </span>
                      )}
                      <span className="ml-auto font-mono font-normal text-[11px] text-muted-foreground">
                        {stopCount(key) ? `${stopCount(key)} stops+` : "0 stops"}
                      </span>
                    </span>
                    <span className="text-muted-foreground text-xs leading-snug">{MODES[key].line}</span>
                  </label>
                ))}
              </RadioGroup>
            </Field>
            <StopsPreview mode={mode} />
          </OptionGroup>
        )}
        <OptionGroup title="More context">
          <p className="-mt-2 text-muted-foreground text-xs">
            Every stage reads these. Left empty, the PI fills the gaps with its own assumptions.
          </p>
          <CaseDetailsInput draft={draft} />
        </OptionGroup>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function FieldsInput({ draft }: { draft: TopicDraft }) {
  const id = draft.ids.field;
  const { fields, newField, setNewField, addField, removeField, bankSuggestions, addSuggested } = draft;
  return (
    <Field>
      <FieldLabel htmlFor={id}>Fields</FieldLabel>
      <div className="flex flex-wrap items-center gap-1.5">
        <AnimatePresence initial={false} mode="popLayout">
          {fields.map((field) => (
            <motion.span
              key={field}
              layout
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ type: "spring", stiffness: 420, damping: 26 }}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-pink-500/10 pr-1 pl-2 font-medium text-pink-700 text-xs ring-1 ring-pink-500/25 dark:text-pink-300"
            >
              {field}
              <button
                type="button"
                onClick={() => removeField(field)}
                aria-label={`Remove ${field}`}
                className="grid size-5 place-items-center rounded hover:bg-pink-500/15"
              >
                <X className="size-3" />
              </button>
            </motion.span>
          ))}
        </AnimatePresence>
        <span className="flex items-center gap-1">
          <Input
            id={id}
            value={newField}
            onChange={(e) => setNewField(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addField();
              }
            }}
            placeholder="Add a field"
            maxLength={60}
            className="h-7 w-32 text-xs md:text-xs"
          />
          {newField.trim() && (
            <Button variant="ghost" size="icon-xs" onClick={addField} aria-label="Add field">
              <Plus />
            </Button>
          )}
        </span>
      </div>
      {bankSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
          <span>Suggested from OpenAlex:</span>
          {bankSuggestions.map((name) => (
            <button
              key={name}
              type="button"
              disabled={fields.length >= MAX_FIELDS}
              onClick={() => addSuggested(name)}
              aria-label={`Add ${name}`}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-dashed px-1.5 text-foreground hover:bg-muted/60 disabled:opacity-50"
            >
              <Plus className="size-3" />
              {name}
            </button>
          ))}
        </div>
      )}
      <FieldDescription>
        {fields.length
          ? "Picked from your question. They decide which skills and sources the agents use."
          : "Fields appear as you type. You can also add your own."}
      </FieldDescription>
    </Field>
  );
}

export function StartRunDialog({
  open,
  onOpenChange,
  defaultMode,
  onStart,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  defaultMode: ReviewMode;
  /** The dialog shows the start as pending until this settles. */
  onStart(mode: ReviewMode, input: RunInput, sources: RunSources): void | Promise<void>;
}) {
  const [mode, setMode] = useState<ReviewMode>(defaultMode);
  const draft = useTopicDraft("run");
  const [sources, setSources] = useRunSources();
  const llm = useLlmChoice();
  const [starting, setStarting] = useState(false);
  const start = async () => {
    if (starting || refuseWithoutLlm(llm)) return;
    const input = draft.input();
    if (!input) return;
    setStarting(true);
    try {
      await onStart(mode, input, sources);
    } finally {
      setStarting(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) {
          setMode(defaultMode);
          setSources({});
          draft.reset();
        }
      }}
    >
      <DialogContent className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 px-5.5 pt-5">
          <DialogTitle className="text-base">Start a research run</DialogTitle>
          <DialogDescription>
            Type one question. Popper works out the rest and stops only where you need to check its work.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4.5 overflow-y-auto overflow-x-hidden px-5.5 py-5">
          <LlmKeyNotice choice={llm} />
          <TopicInput draft={draft} autoFocus onSubmit={start} />
          <RunOptions draft={draft} sources={sources} onSourcesChange={setSources} mode={mode} onModeChange={setMode} />
          <LlmChoiceLine choice={llm} className="self-end" />
        </div>
        <DialogFooter className="m-0 flex-row items-center gap-2.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">Ctrl + Enter to start</span>
          <Button onClick={start} disabled={starting}>
            <Play />
            {starting ? "Starting…" : "Start research run"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
