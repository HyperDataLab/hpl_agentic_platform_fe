"use client";

import { LlmSettingsForm } from "./llm-settings-form";
import { SettingsShell } from "./settings-shell";
import { SharedLlmCard } from "./shared-llm-card";

function SectionHeading({ id, title, line }: { readonly id: string; readonly title: string; readonly line: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 id={id} className="font-heading text-lg">
        {title}
      </h2>
      <p className="text-muted-foreground text-sm">{line}</p>
    </div>
  );
}

export function SettingsPage() {
  return (
    <SettingsShell
      title="Language model"
      description="The 9router every run calls. A personal key, if you save one, wins over the lab's shared one."
    >
      <section aria-labelledby="llm-shared" className="flex flex-col gap-4">
        <SectionHeading
          id="llm-shared"
          title="Lab shared 9router"
          line="Used by everyone without a personal key. Any lab member can change it."
        />
        <SharedLlmCard />
      </section>
      <section aria-labelledby="llm-personal" className="flex flex-col gap-4 border-t pt-6">
        <SectionHeading
          id="llm-personal"
          title="Your personal key"
          line="Optional. Overrides the shared one for the runs and writings you start from this browser."
        />
        <LlmSettingsForm />
      </section>
    </SettingsShell>
  );
}
