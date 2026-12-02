import type { Metadata } from "next";

import { SourcesSettingsPage } from "./_components/sources-settings-page";

export const metadata: Metadata = {
  title: "Literature sources · OpenAI Scientist",
  description: "The keys and emails runs use to search the literature.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <SourcesSettingsPage />;
}
