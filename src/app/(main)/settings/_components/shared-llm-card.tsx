"use client";

import { type FormEvent, useId, useState } from "react";

import { Cpu } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useDeleteSharedLlm, useSaveSharedLlm, useSharedLlmQuery, useTestSharedLlm } from "@/hooks/use-shared-llm";
import type { SharedLlm, SharedLlmInput } from "@/lib/api/services/fetch-shared-llm";
import { defaultLlmSettings, LLM_ROLES, type LlmRole, LlmSettingsError, validateLlmSettings } from "@/lib/llm/settings";

import { timeAgo } from "../../projects/[projectId]/_components/dataset-format";
import { ROLE_LABELS } from "./llm-roles";

const trimUrl = (url: string) => url.trim().replace(/\/+$/, "");

interface Draft {
  baseUrl: string;
  model: string;
  roleModels: Partial<Record<LlmRole, string>>;
}

function draftOf(shared: SharedLlm): Draft {
  const defaults = defaultLlmSettings();
  return {
    baseUrl: shared.base_url ?? defaults.baseUrl,
    model: shared.model ?? defaults.model,
    roleModels: { ...shared.role_models },
  };
}

/** The fields of the form as the worker takes them. */
function toInput(draft: Draft, apiKey: string): SharedLlmInput {
  const roleModels: SharedLlmInput["role_models"] = {};
  for (const role of LLM_ROLES) {
    const model = draft.roleModels[role]?.trim();
    if (model) roleModels[role] = model;
  }
  return {
    base_url: trimUrl(draft.baseUrl),
    model: draft.model.trim(),
    role_models: roleModels,
    ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
  };
}

function SharedLlmForm({ shared }: { readonly shared: SharedLlm }) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(shared));
  // The shared key is typed here and sent once; it is never saved in this browser and never comes back.
  const [apiKey, setApiKey] = useState("");
  const [removing, setRemoving] = useState(false);
  const save = useSaveSharedLlm();
  const toggle = useSaveSharedLlm();
  const remove = useDeleteSharedLlm();
  const test = useTestSharedLlm();
  const hasKey = Boolean(shared.key_hint);
  const busy = save.isPending || remove.isPending;

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const updateRole = (role: LlmRole, model: string) =>
    setDraft((current) => ({ ...current, roleModels: { ...current.roleModels, [role]: model } }));

  /** The form as a request, or a toast saying what is missing. */
  function checked(): SharedLlmInput | null {
    try {
      validateLlmSettings({ ...draft, roleModels: {} });
    } catch (cause) {
      toast.error(cause instanceof LlmSettingsError ? cause.message : "Check the endpoint and the model.");
      return null;
    }
    const input = toInput(draft, apiKey);
    if (!input.api_key && !hasKey) {
      toast.error("Paste the lab's 9router key.");
      return null;
    }
    // The saved key is never sent to a different endpoint: a new endpoint needs its key typed again.
    if (!input.api_key && shared.base_url && input.base_url !== trimUrl(shared.base_url)) {
      toast.error("Type the key again: a new endpoint needs its key.");
      return null;
    }
    return input;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = checked();
    if (!input) return;
    save.mutate(shared.configured ? input : { ...input, enabled: true }, {
      onSuccess: (saved) => {
        setDraft(draftOf(saved));
        setApiKey("");
        toast.success("Shared 9router saved.");
      },
    });
  }

  function runTest() {
    const input = checked();
    if (!input) return;
    // The test calls the default model once; the agents' models are not part of it.
    const { role_models: _roles, ...probe } = input;
    test.mutate(probe, {
      onSuccess: (result) => {
        if (result.ok) toast.success("The connection works", { description: result.model || input.model });
        else toast.error("The connection failed", { description: result.error || "The endpoint did not answer." });
      },
    });
  }

  function setEnabled(enabled: boolean) {
    // Turning it on or off keeps what is saved, not what is being edited in the form.
    if (!shared.base_url || !shared.model) return;
    toggle.mutate(
      { base_url: shared.base_url, model: shared.model, role_models: shared.role_models, enabled },
      { onSuccess: () => toast.success(enabled ? "Shared 9router turned on." : "Shared 9router turned off.") },
    );
  }

  function confirmRemove() {
    remove.mutate(undefined, {
      onSuccess: () => {
        setDraft(draftOf({ ...shared, base_url: null, model: null, role_models: {} }));
        setApiKey("");
        toast.success("Shared 9router removed.");
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Shared endpoint and key
            {!shared.configured ? (
              <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                Not set up
              </Badge>
            ) : (
              !shared.enabled && (
                <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                  Off
                </Badge>
              )
            )}
          </CardTitle>
          <CardDescription>
            Used by everyone in the lab who has no key of their own. Saved on the server; the key never reaches a
            browser.
          </CardDescription>
          {shared.configured && (
            <CardAction>
              <Switch
                checked={shared.enabled}
                onCheckedChange={setEnabled}
                disabled={toggle.isPending || busy}
                aria-label="Use the shared 9router"
              />
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-base`}>Endpoint</FieldLabel>
              <Input
                id={`${id}-base`}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={draft.baseUrl}
                onChange={(event) => update({ baseUrl: event.target.value })}
                placeholder="https://9router.example/v1"
              />
              <FieldDescription>An OpenAI-compatible base URL, ending before /chat/completions.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-key`}>API key</FieldLabel>
              <Input
                id={`${id}-key`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={hasKey ? "Leave empty to keep the current key" : "sk-…"}
              />
              <FieldDescription>
                {hasKey
                  ? `Key set ${shared.key_hint}. Type a new key to replace it.`
                  : "No key yet. It is sent to the server once and never shown again."}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-model`}>Default model</FieldLabel>
              <Input
                id={`${id}-model`}
                autoComplete="off"
                spellCheck={false}
                value={draft.model}
                onChange={(event) => update({ model: event.target.value })}
                placeholder="cx/gpt-6-luna"
              />
              <FieldDescription>Used by every stage, and by any agent below left empty.</FieldDescription>
            </Field>
          </FieldGroup>
          <FieldSet>
            <FieldLegend variant="label">Models per agent</FieldLegend>
            <FieldDescription>
              Optional. The hypothesis stage can give each of its agents its own model.
            </FieldDescription>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              {LLM_ROLES.map((role) => (
                <Field key={role}>
                  <FieldLabel htmlFor={`${id}-${role}`}>{ROLE_LABELS[role].label}</FieldLabel>
                  <Input
                    id={`${id}-${role}`}
                    autoComplete="off"
                    spellCheck={false}
                    value={draft.roleModels[role] ?? ""}
                    onChange={(event) => updateRole(role, event.target.value)}
                    placeholder={draft.model || "Default model"}
                  />
                  <FieldDescription>{ROLE_LABELS[role].line}</FieldDescription>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">
            {shared.updated_at
              ? `Last changed ${timeAgo(shared.updated_at)}${shared.updated_by ? ` by ${shared.updated_by}` : ""}.`
              : ""}
          </span>
          <div className="flex flex-wrap gap-2">
            {shared.configured && (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                onClick={() => setRemoving(true)}
                disabled={busy}
              >
                Remove
              </Button>
            )}
            <Button type="button" variant="outline" onClick={runTest} disabled={test.isPending || busy}>
              {test.isPending && <Spinner />}
              Test connection
            </Button>
            <Button type="submit" disabled={busy}>
              {save.isPending && <Spinner />}
              Save
            </Button>
          </div>
        </CardFooter>
      </Card>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the lab's shared 9router?</AlertDialogTitle>
            <AlertDialogDescription>
              Its saved key is deleted. People without a key of their own can't start runs until it is set up again.
              This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRemove}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

/** The lab-wide 9router: what everyone without a personal key runs on. Any lab member can change it. */
export function SharedLlmCard() {
  const { data, isPending, isError, isFetching, refetch } = useSharedLlmQuery();

  if (isPending)
    return (
      <div aria-busy="true">
        <span className="sr-only">Loading the lab's shared 9router</span>
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );

  if (isError)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Cpu />
          </EmptyMedia>
          <EmptyTitle>The shared 9router can't be shown</EmptyTitle>
          <EmptyDescription>Try again in a moment.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            {isFetching && <Spinner />}
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    );

  return <SharedLlmForm shared={data} />;
}
