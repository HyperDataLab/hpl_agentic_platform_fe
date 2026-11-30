import { afterEach, describe, expect, it, vi } from "vitest";

import { getApiBaseUrl, getWorkerUrl, getWriterUrl, writerConfigured } from "./config";

afterEach(() => vi.unstubAllEnvs());

describe("API URL configuration", () => {
  it("talks to the local worker by default", () => {
    vi.stubEnv("NEXT_PUBLIC_I2H_WORKER_URL", "");
    expect(getApiBaseUrl()).toBe("http://localhost:8787/v1");
  });

  it("uses the configured worker without a trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_I2H_WORKER_URL", "https://i2h-worker.example.workers.dev//");
    expect(getWorkerUrl()).toBe("https://i2h-worker.example.workers.dev");
    expect(getApiBaseUrl()).toBe("https://i2h-worker.example.workers.dev/v1");
  });

  it("talks to the local writer by default in development", () => {
    vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(getWriterUrl()).toBe("http://localhost:8788");
    expect(writerConfigured()).toBe(true);
  });

  it("has no writer in a production build without a URL", () => {
    vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(getWriterUrl()).toBeNull();
    expect(writerConfigured()).toBe(false);
  });

  it("uses the configured writer in a production build", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "https://writer-worker.hyperdatalab.workers.dev");
    expect(getWriterUrl()).toBe("https://writer-worker.hyperdatalab.workers.dev");
    expect(writerConfigured()).toBe(true);
  });

  it("uses the configured writer without a trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_WRITER_WORKER_URL", "https://writer.example.workers.dev//");
    expect(getWriterUrl()).toBe("https://writer.example.workers.dev");
  });
});
