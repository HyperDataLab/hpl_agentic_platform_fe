import { describe, expect, it } from "vitest";

import { ProjectRole } from "@/types/enums";

import { getProjectSidebarItems } from "./project-sidebar-items";

describe("project settings navigation", () => {
  it.each([
    [ProjectRole.ProjectManager, true],
    [ProjectRole.Researcher, false],
    [ProjectRole.Reviewer, false],
    [null, false],
  ] as const)("shows Settings for %s: %s", (role, visible) => {
    const items = getProjectSidebarItems("project", role, true).flatMap((group) => group.items);
    expect(items.some((item) => item.id === "project-settings")).toBe(visible);
  });

  it("shows only what the i2h-worker serves, and the language model and source settings", () => {
    const items = getProjectSidebarItems("p", ProjectRole.ProjectManager).flatMap((group) => group.items);
    expect(items.map((item) => item.id)).toEqual([
      "project-overview",
      "project-experiments",
      "project-experiment-runs",
      "project-writing",
      "llm-settings",
      "source-settings",
    ]);
    expect(items.find((item) => item.id === "llm-settings")).toMatchObject({ url: "/settings" });
    expect(items.find((item) => item.id === "source-settings")).toMatchObject({ url: "/settings/sources" });
  });

  it("numbers the three research stages and keeps the Research flow's route", () => {
    const research = getProjectSidebarItems("p", null).find((group) => group.label === "RESEARCH");
    expect(research?.items.map((item) => [item.title, "url" in item ? item.url : ""])).toEqual([
      ["1 · Research flow", "/projects/p/experiments"],
      ["2 · Experiments", "/projects/p/experiment-runs"],
      ["3 · Writing", "/projects/p/writing"],
    ]);
  });
});
