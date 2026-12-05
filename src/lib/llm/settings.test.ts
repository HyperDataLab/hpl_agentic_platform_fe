import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import {
  defaultLlmSettings,
  explainNoLlm,
  getLlmSettings,
  isNoLlmError,
  KEY_KEY,
  LlmSettingsError,
  llmSource,
  maskKey,
  NO_LLM_MESSAGE,
  resetLlmSettings,
  SETTINGS_KEY,
  saveLlmSettings,
  toLlmPayload,
  withoutPersonalKey,
} from "./settings";

class MemoryStorage {
  items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal("window", { localStorage: storage });
  vi.stubEnv("NEXT_PUBLIC_LLM_BASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_LLM_MODEL", "");
});

describe("language model settings", () => {
  it("starts from the defaults, with no key", () => {
    expect(getLlmSettings()).toEqual(defaultLlmSettings());
    expect(getLlmSettings().key).toBeUndefined();
  });

  it("saves the settings and the key apart, trimmed, and reads them back", () => {
    saveLlmSettings({
      baseUrl: " https://9router.example/v1/ ",
      model: " cx/model ",
      roleModels: { judge: " cx/judge ", skeptic: "  " },
      key: " sk-secret ",
    });
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? "")).toEqual({
      baseUrl: "https://9router.example/v1",
      model: "cx/model",
      roleModels: { judge: "cx/judge" },
    });
    // The key never goes into the settings object that could be shown or exported.
    expect(storage.getItem(SETTINGS_KEY)).not.toContain("sk-secret");
    expect(storage.getItem(KEY_KEY)).toBe("sk-secret");
    expect(getLlmSettings()).toEqual({
      baseUrl: "https://9router.example/v1",
      model: "cx/model",
      roleModels: { judge: "cx/judge" },
      key: "sk-secret",
    });
  });

  it("removes the key when saved without one, and resets everything", () => {
    saveLlmSettings({ ...defaultLlmSettings(), key: "sk-1" });
    saveLlmSettings({ ...defaultLlmSettings(), key: "" });
    expect(storage.getItem(KEY_KEY)).toBeNull();
    saveLlmSettings({ ...defaultLlmSettings(), model: "other", key: "sk-2" });
    resetLlmSettings();
    expect(storage.items.size).toBe(0);
  });

  it.each([
    ["ftp://9router.example", "https"],
    ["http://9router.example/v1", "https"],
    ["https://user:pass@9router.example", "user name"],
    ["https://9router.example/v1?key=1", "query"],
    ["not a url", "full URL"],
  ])("refuses the endpoint %s", (baseUrl, message) => {
    expect(() => saveLlmSettings({ ...defaultLlmSettings(), baseUrl })).toThrow(message);
  });

  it("allows http on localhost", () => {
    expect(() => saveLlmSettings({ ...defaultLlmSettings(), baseUrl: "http://localhost:20128/v1" })).not.toThrow();
  });

  it("ignores stored settings it can't read", () => {
    storage.setItem(SETTINGS_KEY, "{broken");
    expect(getLlmSettings()).toEqual(defaultLlmSettings());
  });

  it("builds the worker's llm body from a personal key", () => {
    expect(
      toLlmPayload({ baseUrl: "https://r.example/v1/", model: "m", roleModels: { theorist: "t" }, key: "sk" }),
    ).toEqual({ base_url: "https://r.example/v1", api_key: "sk", model: "m", role_models: { theorist: "t" } });
    expect(toLlmPayload({ baseUrl: "https://r.example/v1", model: "m", roleModels: {}, key: "sk" })).not.toHaveProperty(
      "role_models",
    );
  });

  it("shows only the last four characters of a key", () => {
    expect(maskKey("sk-abcdef1234")).toBe("••••1234");
    expect(maskKey("abc")).toBe("••••");
    expect(maskKey(undefined)).toBe("");
  });

  it("works without localStorage (rendering the static page)", () => {
    vi.stubGlobal("window", undefined);
    expect(getLlmSettings()).toEqual(defaultLlmSettings());
  });
});

describe("roles the engine does not accept", () => {
  it("never sends a reviewer model, and still loads settings saved with one", () => {
    storage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        baseUrl: "https://9router.example/v1",
        model: "cx/model",
        roleModels: { judge: "cx/judge", reviewer: "cx/rev" },
      }),
    );
    storage.setItem(KEY_KEY, "sk-secret");
    const loaded = getLlmSettings();
    expect(loaded.roleModels).toEqual({ judge: "cx/judge" });
    expect(toLlmPayload(loaded)?.role_models).toEqual({ judge: "cx/judge" });
    const withReviewer = { ...loaded, roleModels: { judge: "cx/judge", reviewer: "x" } } as never;
    expect(toLlmPayload(withReviewer)?.role_models).toEqual({ judge: "cx/judge" });
  });
});

describe("personal key, then the lab's shared 9router", () => {
  it("sends nothing without a personal key, so the worker uses the shared one", () => {
    expect(toLlmPayload({ ...defaultLlmSettings() })).toBeUndefined();
    expect(toLlmPayload({ ...defaultLlmSettings(), key: "   " })).toBeUndefined();
    expect(toLlmPayload()).toBeUndefined();
  });

  it("does not let a broken personal endpoint block the shared one when there is no personal key", () => {
    expect(toLlmPayload({ baseUrl: "not a url", model: "", roleModels: {} })).toBeUndefined();
    expect(() => toLlmPayload({ baseUrl: "not a url", model: "m", roleModels: {}, key: "sk" })).toThrow(
      LlmSettingsError,
    );
  });

  it("sends the personal key saved in this browser", () => {
    saveLlmSettings({ baseUrl: "https://r.example/v1", model: "m", roleModels: {}, key: "sk-mine" });
    expect(toLlmPayload()).toMatchObject({ api_key: "sk-mine", model: "m" });
  });

  it.each([
    [true, { configured: true, enabled: true }, "personal"],
    [true, { configured: false, enabled: false }, "personal"],
    [true, null, "personal"],
    [false, { configured: true, enabled: true }, "shared"],
    [false, { configured: true, enabled: false }, "none"],
    [false, { configured: false, enabled: true }, "none"],
    [false, null, "none"],
    [false, undefined, "none"],
  ] as const)("personal key %s with shared %o uses %s", (hasKey, shared, source) => {
    expect(llmSource(hasKey, shared)).toBe(source);
  });
});

describe("answers that mean there is no language model", () => {
  it("knows the worker's codes, whatever their case", () => {
    expect(isNoLlmError(new ApiError(503, "LLM_KEY_REQUIRED", "Send the key again"))).toBe(true);
    expect(isNoLlmError({ code: "llm_required" })).toBe(true);
    expect(isNoLlmError(new ApiError(422, "LLM_SETTINGS_INVALID", "Bad endpoint"))).toBe(false);
    expect(isNoLlmError(new Error("boom"))).toBe(false);
    expect(isNoLlmError(null)).toBe(false);
  });

  it("points to Settings and the shared option, keeping status and code", () => {
    const explained = explainNoLlm(new ApiError(503, "LLM_KEY_REQUIRED", "Send the key again"));
    expect(explained).toBeInstanceOf(ApiError);
    expect(explained).toMatchObject({ status: 503, code: "LLM_KEY_REQUIRED", message: NO_LLM_MESSAGE });
    expect(NO_LLM_MESSAGE).toMatch(/Settings → Language model/);
    expect(NO_LLM_MESSAGE).toMatch(/shared/);
    const other = new ApiError(500, "INTERNAL", "Down");
    expect(explainNoLlm(other)).toBe(other);
  });

  it("rewrites only the no-model answer of a request sent without a personal key", async () => {
    await expect(withoutPersonalKey(Promise.resolve(1))).resolves.toBe(1);
    await expect(
      withoutPersonalKey(Promise.reject(new ApiError(503, "LLM_KEY_REQUIRED", "Send the key again"))),
    ).rejects.toMatchObject({ message: NO_LLM_MESSAGE });
    await expect(withoutPersonalKey(Promise.reject(new ApiError(409, "RUN_ACTIVE", "Busy")))).rejects.toMatchObject({
      code: "RUN_ACTIVE",
      message: "Busy",
    });
  });
});
