import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import apiService from "../core";
import { respond } from "../test-utils";
import { fetchSourceSettings } from "./fetch-source-settings";

const account = (id: string, position: number) => ({
  id,
  label: `Lab ${id}`,
  email: `${id}@example.com`,
  key_hint: "••••ab12",
  has_key: true,
  enabled: true,
  position,
  updated_at: "2026-12-01T00:00:00Z",
  updated_by: "admin@example.com",
});

const listBody = {
  sources: [
    {
      id: "openalex",
      name: "OpenAlex",
      fields: ["api_key", "email"],
      key_url: "https://openalex.org/settings/api",
      help: "Sign in with this email.",
      accounts: [account("b", 2), account("a", 1)],
    },
    { id: "arxiv", name: "arXiv", fields: [], key_url: "", help: "", accounts: [] },
  ],
};

describe("literature source settings client", () => {
  const adapter = vi.fn<(config: InternalAxiosRequestConfig) => Promise<ReturnType<typeof respond>>>();

  beforeEach(() => {
    adapter.mockReset();
    // The real Axios pipeline runs (token, error parsing); only the network is replaced.
    const request = apiService.request.bind(apiService);
    vi.spyOn(apiService, "request").mockImplementation((config) => request({ ...config, adapter }));
  });

  it("lists the sources with each source's accounts in the order the engine tries them", async () => {
    adapter.mockImplementation(async (config) => respond(config, listBody));
    const signal = new AbortController().signal;

    const sources = await fetchSourceSettings.list(signal);

    expect(adapter.mock.calls[0][0]).toMatchObject({ method: "get", url: "/settings/sources", signal });
    expect(sources.map((source) => source.id)).toEqual(["openalex", "arxiv"]);
    expect(sources[0].accounts.map((item) => item.id)).toEqual(["a", "b"]);
    expect(sources[0].accounts[0]).not.toHaveProperty("api_key");
    expect(sources[1].fields).toEqual([]);
  });

  it("drops fields it does not know instead of failing the list", async () => {
    const body = { sources: [{ ...listBody.sources[0], fields: ["api_key", "token"] }] };
    adapter.mockImplementation(async (config) => respond(config, body));

    const [source] = await fetchSourceSettings.list();

    expect(source.fields).toEqual(["api_key"]);
  });

  it("rejects a body that is not a source list", async () => {
    adapter.mockImplementation(async (config) => respond(config, { items: [] }));

    await expect(fetchSourceSettings.list()).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("adds an account with a POST to the source's accounts", async () => {
    adapter.mockImplementation(async (config) => respond(config, account("new", 3), 201));
    const input = { label: "Lab 3", email: "lab3@example.com", api_key: "secret", enabled: true };

    const created = await fetchSourceSettings.createAccount("semantic_scholar", input);

    const config = adapter.mock.calls[0][0];
    expect(config).toMatchObject({ method: "post", url: "/settings/sources/semantic_scholar/accounts" });
    expect(JSON.parse(config.data)).toEqual(input);
    expect(created).toMatchObject({ id: "new", key_hint: "••••ab12", has_key: true });
  });

  it("sends only the changed fields: a missing key keeps it, an empty key clears it", async () => {
    adapter.mockImplementation(async (config) => respond(config, account("a/1", 1)));

    await fetchSourceSettings.updateAccount("openalex", "a/1", { enabled: false });
    await fetchSourceSettings.updateAccount("openalex", "a/1", { api_key: "" });

    const [keep, clear] = adapter.mock.calls.map(([config]) => config);
    expect(keep).toMatchObject({ method: "patch", url: "/settings/sources/openalex/accounts/a%2F1" });
    expect(JSON.parse(keep.data)).toEqual({ enabled: false });
    expect(JSON.parse(clear.data)).toEqual({ api_key: "" });
  });

  it("deletes an account and accepts the empty 204", async () => {
    adapter.mockImplementation(async (config) => respond(config, "", 204));

    await expect(fetchSourceSettings.deleteAccount("crossref", "acc 1")).resolves.toBeUndefined();

    expect(adapter.mock.calls[0][0]).toMatchObject({
      method: "delete",
      url: "/settings/sources/crossref/accounts/acc%201",
    });
  });

  it("turns the worker's { error, message } into an ApiError with its code and message", async () => {
    adapter.mockImplementation(async (config) =>
      respond(config, { error: "accounts_not_supported", message: "arXiv needs no key." }, 400),
    );

    const failure = fetchSourceSettings.createAccount("arxiv", { label: "x" });

    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({
      status: 400,
      code: "ACCOUNTS_NOT_SUPPORTED",
      message: "arXiv needs no key.",
    });
  });
});
