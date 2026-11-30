import { describe, expect, it } from "vitest";

import { EXAMPLE_QUESTIONS, inferFraming, inferKind } from "./infer-case";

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
});

describe("inferFraming", () => {
  it("follows the Writing Bank's research-question examples", () => {
    expect(
      inferFraming(
        "How does the tail latency of eager indexing compare with lazy indexing under the same burst workload?",
      ),
    ).toBe("comparative");
    expect(
      inferFraming(
        "How is code ownership turnover associated with review latency among pull requests in infrastructure projects?",
      ),
    ).toBe("relational");
    expect(
      inferFraming(
        "What is the effect of enabling incremental compilation versus a clean rebuild on waiting time for developers?",
      ),
    ).toBe("causal");
    expect(inferFraming("How frequently do CI jobs fail because of dependency resolution?")).toBe("descriptive");
  });

  it("gives examples that read as their own framing", () => {
    for (const example of EXAMPLE_QUESTIONS) expect(inferFraming(example.text)).toBe(example.framing);
  });
});
