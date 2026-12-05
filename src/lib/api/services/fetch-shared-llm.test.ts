import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import apiService from "../core";
import { respond } from "../test-utils";
import { fetchSharedLlm } from "./fetch-shared-llm";

const saved = {
  configured: true,
  enabled: true,
  base_url: "https://9router.example/v1",
  model: "cx/model",
  role_models: { judge: "cx/judge", skeptic: "", reviewer: "cx/rev" },
  key_hint: "••••abcd",
  updated_by: "pi@example.com",
  updated_at: "2026-12-01T00:00:00Z",
};

const empty = {
  configured: false,
  enabled: false,
  base_url: null,
  model: null,
  role_models: {},
  key_hint: null,
  updated_by: null,
  updated_at: null,
};

describe("lab shared 9router client", () => {
  const adapter = vi.fn<(config: InternalAxiosRequestConfig) => Promise<ReturnType<typeof respond>>>();

  beforeEach(() => {
    adapter.mockReset();
    // The real Axios pipeline runs (token, error parsing); only the network is replaced.
    const request = apiService.request.bind(apiService);
    vi.spyOn(apiService, "request").mockImplementation((config) => request({ ...config, adapter }));
  });

  it("reads the shared setting, keeping only the agents the engine knows and never a key", async () => {
    adapter.mockImplementation(async (config) => respond(config, saved));
    const signal = new AbortController().signal;

    const shared = await fetchSharedLlm.get(signal);

    expect(adapter.mock.calls[0][0]).toMatchObject({ method: "get", url: "/settings/llm", signal });
    expect(shared).toMatchObject({ configured: true, enabled: true, model: "cx/model", key_hint: "••••abcd" });
    expect(shared.role_models).toEqual({ judge: "cx/judge" });
    expect(shared).not.toHaveProperty("api_key");
  });

  it("reads the empty answer when nothing is set up", async () => {
    adapter.mockImplementation(async (config) => respond(config, { ...empty, role_models: null }));

    await expect(fetchSharedLlm.get()).resolves.toEqual(empty);
  });

  it("rejects a body that is not the shared setting", async () => {
    adapter.mockImplementation(async (config) => respond(config, { settings: [] }));

    await expect(fetchSharedLlm.get()).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("saves with a PUT; a key left out keeps the saved one", async () => {
    adapter.mockImplementation(async (config) => respond(config, saved));
    const input = { base_url: "https://9router.example/v1", model: "cx/model", role_models: {} };

    const result = await fetchSharedLlm.save(input);
    await fetchSharedLlm.save({ ...input, api_key: "sk-new", enabled: false });

    const [keep, replace] = adapter.mock.calls.map(([config]) => config);
    expect(keep).toMatchObject({ method: "put", url: "/settings/llm" });
    expect(JSON.parse(keep.data)).toEqual(input);
    expect(JSON.parse(replace.data)).toEqual({ ...input, api_key: "sk-new", enabled: false });
    expect(result.configured).toBe(true);
  });

  it("removes the setting and accepts the empty 204", async () => {
    adapter.mockImplementation(async (config) => respond(config, "", 204));

    await expect(fetchSharedLlm.remove()).resolves.toBeUndefined();

    expect(adapter.mock.calls[0][0]).toMatchObject({ method: "delete", url: "/settings/llm" });
  });

  it("tests what is saved, or the values in the form", async () => {
    adapter
      .mockImplementationOnce(async (config) => respond(config, { ok: true, model: "cx/model" }))
      .mockImplementationOnce(async (config) =>
        respond(config, { ok: false, model: "cx/other", error: "the endpoint answered 401" }),
      );

    const works = await fetchSharedLlm.test();
    const fails = await fetchSharedLlm.test({ base_url: "https://other.example/v1", model: "cx/other", api_key: "k" });

    const [savedTest, formTest] = adapter.mock.calls.map(([config]) => config);
    expect(savedTest).toMatchObject({ method: "post", url: "/settings/llm/test" });
    expect(JSON.parse(savedTest.data)).toEqual({});
    expect(JSON.parse(formTest.data)).toEqual({
      base_url: "https://other.example/v1",
      model: "cx/other",
      api_key: "k",
    });
    expect(works).toEqual({ ok: true, model: "cx/model" });
    expect(fails).toEqual({ ok: false, model: "cx/other", error: "the endpoint answered 401" });
  });

  it("turns the worker's { error, message } into an ApiError with its code and message", async () => {
    adapter.mockImplementation(async (config) =>
      respond(config, { error: "invalid", message: "A new endpoint needs its key." }, 422),
    );

    const failure = fetchSharedLlm.save({ base_url: "https://new.example/v1", model: "m", role_models: {} });

    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({
      status: 422,
      code: "INVALID",
      message: "A new endpoint needs its key.",
    });
  });
});
