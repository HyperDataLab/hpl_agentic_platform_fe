"use client";

import { LlmSettingsForm } from "./llm-settings-form";
import { SettingsShell } from "./settings-shell";

export function SettingsPage() {
  return (
    <SettingsShell
      title="Language model"
      description="The endpoint, key and models every run in every project uses, saved in this browser."
    >
      <LlmSettingsForm />
    </SettingsShell>
  );
}
