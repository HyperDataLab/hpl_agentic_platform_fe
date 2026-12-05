import type { Metadata } from "next";

import { SettingsPage } from "./_components/settings-page";

export const metadata: Metadata = {
  title: "Settings · OpenAI Scientist",
  description: "The lab's shared 9router and your own language model key.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <SettingsPage />;
}
