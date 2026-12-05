import { describe, expect, it } from "vitest";

import { checkErp, type Erp, erpAnalyses, erpCounts } from "./erp";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The sample shipped with the upload dialog, the dropout package of the writing stage exported to JSON. */
const dropout = (): Erp =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL("../../../public/examples/external-results/erp-dropout.json", import.meta.url)),
      "utf8",
    ),
  ) as Erp;

describe("the shipped dropout package", () => {
  it("is complete and every id it names resolves", () => {
    const erp = dropout();
    expect(erp.status).toBe("complete");
    expect(checkErp(erp)).toEqual([]);
  });

  it("holds one run per planned job and one attempt per run", () => {
    expect(erpCounts(dropout())).toMatchObject({ planned: 20, notStarted: 0, attempts: 20, retries: 0 });
  });

  it("lists the planned analyses, then those added after the lock", () => {
    expect(erpAnalyses(dropout()).map((a) => a.analysis_id)).toEqual(["A1", "A2", "A3", "A4", "SA", "A5"]);
  });

  it("says when a retry became a second run", () => {
    const erp = dropout();
    erp.execution.runs.push({ ...erp.execution.runs[0], run_id: "again" });
    expect(checkErp(erp)).toContainEqual(expect.stringMatching(/has 2 runs; a retry is an attempt/));
  });
});
