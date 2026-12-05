import {
  BookOpen,
  Cpu,
  Database,
  FileText,
  FlaskConical,
  LayoutDashboard,
  PenLine,
  Plug,
  Settings,
  Users,
  Workflow,
} from "lucide-react";

import { SHOW_EXPERIMENT_STAGES } from "@/lib/run-stream/features";
import { ProjectRole } from "@/types/enums";

import type { NavGroup, NavMainItem } from "./sidebar-items";

/**
 * Project sections the old Platform API served: datasets, data connections, documents, members and project settings.
 * The i2h-worker has none of their routes, so they are hidden; the pages are kept, and turning this on brings them back.
 */
export const SHOW_PLATFORM_SECTIONS = false;

/** Project sections the i2h-worker serves. */
export const I2H_SECTIONS: ReadonlySet<string> = new Set(["experiments", "experiment-runs", "writing"]);

/**
 * The research stages, numbered: 1 the Research flow (its route keeps its old name, `experiments`, so existing links
 * still work), 2 Experiments and 3 Writing.
 */
function researchStages(baseUrl: string): NavMainItem[] {
  const stages = SHOW_EXPERIMENT_STAGES;
  const flow: NavMainItem = {
    id: "project-experiments",
    title: stages ? "1 · Research flow" : "Research flow",
    url: `${baseUrl}/experiments`,
    icon: Workflow,
    activeMatch: "prefix",
  };
  if (!stages) return [flow];
  return [
    flow,
    { id: "project-experiment-runs", title: "2 · Experiments", url: `${baseUrl}/experiment-runs`, icon: FlaskConical },
    { id: "project-writing", title: "3 · Writing", url: `${baseUrl}/writing`, icon: PenLine },
  ];
}

export function getProjectSidebarItems(
  projectId: string,
  role: ProjectRole | null,
  platformSections = SHOW_PLATFORM_SECTIONS,
): NavGroup[] {
  const baseUrl = `/projects/${projectId}`;
  // The 9router runs use: the lab's shared one (kept by the worker) or a personal key kept in this browser.
  const languageModel = { id: "llm-settings", title: "Language model", url: "/settings", icon: Cpu };
  // The API keys and emails of the literature sources, kept by the worker for every run.
  const literatureSources = {
    id: "source-settings",
    title: "Literature sources",
    url: "/settings/sources",
    icon: BookOpen,
  };

  if (!platformSections) {
    return [
      { id: 1, items: [{ id: "project-overview", title: "Overview", url: baseUrl, icon: LayoutDashboard }] },
      { id: 2, label: "RESEARCH", items: researchStages(baseUrl) },
      { id: 4, label: "SETTINGS", items: [languageModel, literatureSources] },
    ];
  }

  return [
    {
      id: 1,
      items: [{ id: "project-overview", title: "Overview", url: baseUrl, icon: LayoutDashboard }],
    },
    { id: 2, label: "RESEARCH", items: researchStages(baseUrl) },
    {
      id: 3,
      label: "LIBRARY",
      items: [
        {
          id: "project-datasets",
          title: "Datasets",
          url: `${baseUrl}/datasets`,
          icon: Database,
          activeMatch: "prefix",
        },
        {
          id: "project-connections",
          title: "Data Connections",
          url: `${baseUrl}/connections`,
          icon: Plug,
          activeMatch: "prefix",
        },
        { id: "project-files", title: "Documents", url: `${baseUrl}/files`, icon: FileText },
      ],
    },
    {
      id: 4,
      label: "PROJECT",
      items: [
        ...(role === ProjectRole.ProjectManager
          ? [{ id: "project-settings", title: "Settings", url: `${baseUrl}/settings`, icon: Settings }]
          : [{ id: "project-members", title: "Members", url: `${baseUrl}/members`, icon: Users }]),
        languageModel,
        literatureSources,
      ],
    },
  ];
}
