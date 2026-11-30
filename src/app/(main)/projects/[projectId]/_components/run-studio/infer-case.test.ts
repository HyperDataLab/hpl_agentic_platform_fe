import { describe, expect, it } from "vitest";

import { EXAMPLE_QUESTIONS, inferKind } from "./infer-case";

describe("inferKind", () => {
  it("reads comparisons", () => {
    expect(inferKind("FedAvg vs FedProx on non-IID data")).toBe("compare");
    expect(inferKind("Which works better for retention, spacing or cramming?")).toBe("compare");
    expect(inferKind("So sánh hiệu quả của hai phương pháp dạy học")).toBe("compare");
  });

  it("reads questions that ask why or how", () => {
    expect(inferKind("Why do students procrastinate before exams?")).toBe("explain");
    expect(inferKind("Tại sao sinh viên trì hoãn việc học?")).toBe("explain");
  });

  it("reads yes/no and effect questions as claims to test", () => {
    expect(inferKind("Does caffeine improve reaction time?")).toBe("test");
    expect(inferKind("The effect of remote work on productivity")).toBe("test");
    expect(inferKind("Ngủ trưa có cải thiện trí nhớ không?")).toBe("test");
  });

  it("falls back to explain without a cue", () => {
    expect(inferKind("Urban heat islands in Southeast Asian cities")).toBe("explain");
  });

  it("gives examples that read as their own kind", () => {
    for (const example of EXAMPLE_QUESTIONS) expect(inferKind(example.text)).toBe(example.kind);
  });
});
