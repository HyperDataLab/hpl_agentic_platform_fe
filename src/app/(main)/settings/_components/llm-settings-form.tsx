"use client";

import { type FormEvent, useEffect, useId, useState } from "react";

import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSharedLlmQuery } from "@/hooks/use-shared-llm";
import {
  defaultLlmSettings,
  getLlmSettings,
  LLM_ROLES,
  type LlmRole,
  type LlmSettings,
  LlmSettingsError,
  llmSource,
  maskKey,
  resetLlmSettings,
  saveLlmSettings,
} from "@/lib/llm/settings";

import { ROLE_LABELS } from "./llm-roles";

/**
 * A person's own language model: a 9router (OpenAI-compatible) endpoint, its key, a default model and, if wanted, a
 * model per agent. Everything stays in this browser; the key goes to the worker only with a start or a resume. With a
 * key saved here it overrides the lab's shared 9router; without one, the endpoint and models here are not used.
 */
export function LlmSettingsForm() {
  const id = useId();
  const [settings, setSettings] = useState<LlmSettings>(defaultLlmSettings);
  const [savedKey, setSavedKey] = useState<string | undefined>();
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const sharedReady = llmSource(false, useSharedLlmQuery().data) === "shared";

  // localStorage is only there in the browser, after the static HTML has hydrated.
  useEffect(() => {
    const saved = getLlmSettings();
    setSettings(saved);
    setSavedKey(saved.key);
  }, []);

  const update = (patch: Partial<LlmSettings>) => setSettings((current) => ({ ...current, ...patch }));
  const updateRole = (role: LlmRole, model: string) =>
    setSettings((current) => ({ ...current, roleModels: { ...current.roleModels, [role]: model } }));

  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      // An empty field keeps the saved key; "Remove key" clears it.
      const next = { ...settings, key: key.trim() || savedKey };
      saveLlmSettings(next);
      setSavedKey(next.key);
      setKey("");
      toast.success("Your language model settings saved.");
    } catch (cause) {
      toast.error(cause instanceof LlmSettingsError ? cause.message : "Unable to save the settings.");
    }
  }

  function removeKey() {
    try {
      saveLlmSettings({ ...settings, key: undefined });
      setSavedKey(undefined);
      setKey("");
      toast.success("Key removed from this browser.");
    } catch (cause) {
      toast.error(cause instanceof LlmSettingsError ? cause.message : "Unable to remove the key.");
    }
  }

  function reset() {
    resetLlmSettings();
    setSettings(defaultLlmSettings());
    setSavedKey(undefined);
    setKey("");
    toast.success("Your language model settings reset.");
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Your endpoint and key</CardTitle>
          <CardDescription>
            Used only when a key is saved here. The key stays in this browser and goes to the worker with each start or
            resume of your runs; the worker never stores it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-base`}>Endpoint</FieldLabel>
              <Input
                id={`${id}-base`}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={settings.baseUrl}
                onChange={(event) => update({ baseUrl: event.target.value })}
                placeholder="https://9router.example/v1"
              />
              <FieldDescription>An OpenAI-compatible base URL, ending before /chat/completions.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-key`}>API key</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id={`${id}-key`}
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                  placeholder={savedKey ? `Saved (${maskKey(savedKey)}). Type to replace it.` : "sk-…"}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={showKey ? "Hide the key" : "Show the key"}
                  aria-pressed={showKey}
                  onClick={() => setShowKey((shown) => !shown)}
                >
                  {showKey ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </Button>
              </div>
              <FieldDescription>
                {savedKey
                  ? "A key is saved in this browser: your runs use it instead of the lab's shared 9router."
                  : sharedReady
                    ? "No key here: your runs use the lab's shared 9router."
                    : "No key here, and the lab's shared 9router is not set up or is off: runs can't start yet."}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-model`}>Default model</FieldLabel>
              <Input
                id={`${id}-model`}
                autoComplete="off"
                spellCheck={false}
                value={settings.model}
                onChange={(event) => update({ model: event.target.value })}
                placeholder="cx/gpt-6-luna"
              />
              <FieldDescription>Used by every stage, and by any agent below left empty.</FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your models per agent</CardTitle>
          <CardDescription>Optional. The hypothesis stage can give each of its agents its own model.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldSet>
            <FieldLegend className="sr-only">Models per agent</FieldLegend>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              {LLM_ROLES.map((role) => (
                <Field key={role}>
                  <FieldLabel htmlFor={`${id}-${role}`}>{ROLE_LABELS[role].label}</FieldLabel>
                  <Input
                    id={`${id}-${role}`}
                    autoComplete="off"
                    spellCheck={false}
                    value={settings.roleModels[role] ?? ""}
                    onChange={(event) => updateRole(role, event.target.value)}
                    placeholder={settings.model || "Default model"}
                  />
                  <FieldDescription>{ROLE_LABELS[role].line}</FieldDescription>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={reset}>
              Reset
            </Button>
            {savedKey && (
              <Button type="button" variant="outline" onClick={removeKey}>
                Remove key
              </Button>
            )}
            <Button type="submit">Save</Button>
          </div>
        </CardFooter>
      </Card>
    </form>
  );
}
