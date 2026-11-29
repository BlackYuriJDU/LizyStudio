/**
 * P-0124 (INV-W2) and P-0122 change 2, on the writers of useModelPanelData.
 *
 * - The cache and the history entry of a 2xx config write are the answered
 *   stored view, never the body. Stubs answer a view that differs from the
 *   body (the `tuning` block replaced by the one the overrides project).
 * - Preset load and undo / redo add `tuning: null` to an entry that has no
 *   `tuning` key, so Tune state (Re-tune included) switches off.
 * - A malformed 2xx (`config` not a plain object) keeps develop's per-writer
 *   behaviour and logs once (P-0124 change 2).
 *
 * Funnel-path tests mount the real funnel with the production
 * `onWriteCommitted` (`renderWithRealFunnel`).
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/api/queryKeys";
import type { ConfigUpdateResponse } from "@/api/types";
import { renderWithRealFunnel } from "@/test/realFunnelHarness";
import type { WriteResult } from "./useConfigWriteFunnel";
import { useModelPanelData } from "./useModelPanelData";

const INITIAL = { model: { name: "lgbm" }, training: { seed: 1 } };

vi.mock("@/api/workspace", () => ({
  fetchBackends: vi.fn().mockResolvedValue([{ name: "lizyml", version: "0" }]),
  fetchColumns: vi.fn().mockResolvedValue({ columns: [] }),
  fetchConfig: vi.fn(),
  fetchConfigSchema: vi.fn().mockResolvedValue({ type: "object" }),
  fetchUiSchema: vi.fn().mockResolvedValue({}),
  getConfigDownloadUrl: vi.fn().mockReturnValue("/api/config/download"),
  updateConfig: vi.fn(),
  uploadConfig: vi.fn(),
  validateConfig: vi.fn().mockResolvedValue({ errors: [] }),
}));

import { fetchConfig, updateConfig } from "@/api/workspace";

type Config = Record<string, unknown>;

/** The view the server answers: the body with `tuning` from the overrides. */
function viewOf(body: Config, tuning: unknown): Config {
  const { tuning: _dropped, ...rest } = body;
  return tuning === undefined ? rest : { ...rest, tuning };
}

// The stub answers are typed as the real response; malformed ones are cast.
function answer(config: unknown): ConfigUpdateResponse {
  return { config, validation_errors: [] } as ConfigUpdateResponse;
}

const OVERRIDES_TUNING = { optuna: { params: { n_trials: 7 } } };

function presetStore(presets: { name: string; config: Config }[]) {
  localStorage.setItem(
    "lizystudio-config-presets",
    JSON.stringify(
      presets.map((p) => ({ ...p, createdAt: "2026-01-01T00:00:00Z" })),
    ),
  );
}

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchConfig).mockResolvedValue(INITIAL);
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
  localStorage.removeItem("lizystudio-config-presets");
});

function renderNoFunnel() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 60_000 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const { result } = renderHook(
    () =>
      useModelPanelData({ hasData: true, running: false, writeFunnel: null }),
    { wrapper },
  );
  return { result, queryClient };
}

function cacheOf(queryClient: QueryClient) {
  return queryClient.getQueryData(queryKeys.config());
}

// ---------------------------------------------------------------------------
// The answer is the view (INV-W2)
// ---------------------------------------------------------------------------

describe("handleConfigChange caches and records the answered view", () => {
  it("funnel path: cache and history hold the answer, not the body", async () => {
    const putConfig = vi.fn(async (body: Config) =>
      answer(viewOf(body, OVERRIDES_TUNING)),
    );
    const { result, queryClient } = await renderWithRealFunnel(putConfig);
    const body = {
      ...INITIAL,
      tuning: { optuna: { params: { n_trials: 9 } } },
    };

    await act(async () => {
      await result.current.panel.handleConfigChange(body);
    });

    const view = viewOf(body, OVERRIDES_TUNING);
    expect(putConfig).toHaveBeenCalledTimes(1);
    expect(cacheOf(queryClient)).toEqual(view);
    expect(result.current.panel.history.peekCurrent()).toEqual(view);
    expect(errorSpy).toHaveBeenCalledTimes(0);
  });

  it("no-funnel branch: cache and history hold the answer, not the body", async () => {
    vi.mocked(updateConfig).mockImplementation(async (body: Config) =>
      answer(viewOf(body, OVERRIDES_TUNING)),
    );
    const { result, queryClient } = renderNoFunnel();
    await waitFor(() => expect(result.current.config).toBeDefined());
    const body = {
      ...INITIAL,
      tuning: { optuna: { params: { n_trials: 9 } } },
    };

    await act(async () => {
      await result.current.handleConfigChange(body);
    });

    const view = viewOf(body, OVERRIDES_TUNING);
    expect(updateConfig).toHaveBeenCalledTimes(1);
    expect(cacheOf(queryClient)).toEqual(view);
    expect(result.current.history.peekCurrent()).toEqual(view);
  });
});

describe("undo / redo record the answered view and keep redo", () => {
  // Two edits answer V1 and V2; the undo answers U, the redo answers R.
  const V1 = {
    ...INITIAL,
    training: { seed: 2 },
    tuning: { re_tune: { n_rounds: 3 } },
  };
  const V2 = {
    ...INITIAL,
    training: { seed: 3 },
    tuning: { re_tune: { n_rounds: 3 } },
  };
  const U = { ...V1, tuning: { optuna: { params: { n_trials: 5 } } } };
  const R = { ...V2, tuning: { optuna: { params: { n_trials: 6 } } } };

  function scripted() {
    const answers = [V1, V2, U, R];
    return vi.fn(async (_body: Config) => answer(answers.shift()));
  }

  async function drive(
    handlers: {
      change: (c: Config) => Promise<boolean>;
      undo: () => Promise<void>;
      redo: () => Promise<void>;
    },
    peek: () => {
      current: Config | null;
      undo: Config | null;
      redo: Config | null;
    },
    cache: () => unknown,
    sent: () => Config[],
  ) {
    await act(async () => {
      await handlers.change({ ...INITIAL, training: { seed: 2 } });
    });
    await act(async () => {
      await handlers.change({ ...INITIAL, training: { seed: 3 } });
    });
    await act(async () => {
      await handlers.undo();
    });
    // The undo sent the V1 entry (it has `tuning`, so no null was added).
    expect(sent()[2]).toEqual(V1);
    expect(peek().current).toEqual(U);
    expect(peek().redo).toEqual(V2);
    expect(cache()).toEqual(U);

    await act(async () => {
      await handlers.redo();
    });
    expect(sent()[3]).toEqual(V2);
    expect(peek().current).toEqual(R);
    expect(peek().undo).toEqual(U);
    expect(peek().redo).toBeNull();
    expect(cache()).toEqual(R);
  }

  it("funnel path", async () => {
    const putConfig = scripted();
    const { result, queryClient } = await renderWithRealFunnel(putConfig);
    await drive(
      {
        change: (c) => result.current.panel.handleConfigChange(c),
        undo: () => result.current.panel.handleUndo(),
        redo: () => result.current.panel.handleRedo(),
      },
      () => ({
        current: result.current.panel.history.peekCurrent(),
        undo: result.current.panel.history.peekUndo(),
        redo: result.current.panel.history.peekRedo(),
      }),
      () => cacheOf(queryClient),
      () => putConfig.mock.calls.map((c) => c[0]),
    );
    expect(putConfig).toHaveBeenCalledTimes(4);
  });

  it("no-funnel branch", async () => {
    const put = scripted();
    vi.mocked(updateConfig).mockImplementation(put);
    const { result, queryClient } = renderNoFunnel();
    await waitFor(() => expect(result.current.config).toBeDefined());
    await drive(
      {
        change: (c) => result.current.handleConfigChange(c),
        undo: () => result.current.handleUndo(),
        redo: () => result.current.handleRedo(),
      },
      () => ({
        current: result.current.history.peekCurrent(),
        undo: result.current.history.peekUndo(),
        redo: result.current.history.peekRedo(),
      }),
      () => cacheOf(queryClient),
      () => put.mock.calls.map((c) => c[0]),
    );
    expect(put).toHaveBeenCalledTimes(4);
  });
});

// ---------------------------------------------------------------------------
// P-0122 change 2: entries without `tuning` switch Tune state off
// ---------------------------------------------------------------------------

describe("preset load and undo / redo send tuning: null for a tuning-less entry (P-0122)", () => {
  const ON = { re_tune: { n_rounds: 3 } };

  it("loading a tuning-less preset while Re-tune is on sends one PUT with tuning: null", async () => {
    vi.mocked(fetchConfig).mockResolvedValue({ ...INITIAL, tuning: ON });
    presetStore([{ name: "plain", config: { model: { name: "lgbm" } } }]);
    const putConfig = vi.fn(async (body: Config) =>
      answer(viewOf(body, undefined)),
    );
    const { result } = await renderWithRealFunnel(putConfig);

    await act(async () => {
      await result.current.panel.handleLoadPreset("plain");
    });

    expect(putConfig).toHaveBeenCalledTimes(1);
    expect(putConfig.mock.calls[0][0]).toMatchObject({ tuning: null });
  });

  it("a preset that carries tuning is sent as saved", async () => {
    presetStore([
      { name: "on", config: { model: { name: "lgbm" }, tuning: ON } },
    ]);
    const putConfig = vi.fn(async (body: Config) => answer(body));
    const { result } = await renderWithRealFunnel(putConfig);

    await act(async () => {
      await result.current.panel.handleLoadPreset("on");
    });

    expect(putConfig).toHaveBeenCalledTimes(1);
    expect(putConfig.mock.calls[0][0]).toMatchObject({ tuning: ON });
  });

  it("undo to a tuning-less entry sends tuning: null", async () => {
    // Entry 1: an edit whose answer has no tuning; entry 2: Re-tune on.
    const answers = [
      { ...INITIAL, training: { seed: 2 } },
      { ...INITIAL, training: { seed: 2 }, tuning: ON },
      { ...INITIAL, training: { seed: 2 } },
    ];
    const putConfig = vi.fn(async (_b: Config) => answer(answers.shift()));
    const { result } = await renderWithRealFunnel(putConfig);
    await act(async () => {
      await result.current.panel.handleConfigChange({
        ...INITIAL,
        training: { seed: 2 },
      });
    });
    await act(async () => {
      await result.current.panel.handleConfigChange({
        ...INITIAL,
        training: { seed: 2 },
        tuning: ON,
      });
    });
    await act(async () => {
      await result.current.panel.handleUndo();
    });

    expect(putConfig).toHaveBeenCalledTimes(3);
    expect(putConfig.mock.calls[2][0]).toEqual({
      ...INITIAL,
      training: { seed: 2 },
      tuning: null,
    });
  });

  it("redo to a tuning-less entry sends tuning: null, undo to an ON entry sends it as is", async () => {
    // Entry 1: Re-tune on; entry 2: an answer with no tuning.
    const answers = [
      { ...INITIAL, tuning: ON },
      { ...INITIAL, training: { seed: 4 } },
      { ...INITIAL, tuning: ON },
      { ...INITIAL, training: { seed: 4 } },
    ];
    const putConfig = vi.fn(async (_b: Config) => answer(answers.shift()));
    const { result } = await renderWithRealFunnel(putConfig);
    await act(async () => {
      await result.current.panel.handleConfigChange({ ...INITIAL, tuning: ON });
    });
    await act(async () => {
      await result.current.panel.handleConfigChange({
        ...INITIAL,
        training: { seed: 4 },
      });
    });
    await act(async () => {
      await result.current.panel.handleUndo();
    });
    await act(async () => {
      await result.current.panel.handleRedo();
    });

    expect(putConfig).toHaveBeenCalledTimes(4);
    expect(putConfig.mock.calls[2][0]).toEqual({ ...INITIAL, tuning: ON });
    expect(putConfig.mock.calls[3][0]).toEqual({
      ...INITIAL,
      training: { seed: 4 },
      tuning: null,
    });
  });
});

// ---------------------------------------------------------------------------
// Malformed 2xx: per-writer develop behaviour, one log (P-0124 change 2)
// ---------------------------------------------------------------------------

const MALFORMED: [string, unknown][] = [
  ["no config", { validation_errors: [] }],
  ["null config", { config: null, validation_errors: [] }],
  ["string config", { config: "x", validation_errors: [] }],
  ["array config", { config: [1, 2], validation_errors: [] }],
];

describe.each(MALFORMED)("a malformed 2xx (%s)", (_label, bad) => {
  it("handleConfigChange (funnel): treated as saved, caches and records the body; a queued auto-reset patch lands on it", async () => {
    const putConfig = vi
      .fn<(body: Config) => Promise<unknown>>()
      .mockResolvedValueOnce(bad)
      .mockImplementation(async (body: Config) => answer(body));
    const { result, queryClient } = await renderWithRealFunnel(putConfig);
    const body = { ...INITIAL, training: { seed: 7 } };

    let saved: boolean | undefined;
    await act(async () => {
      const pending = result.current.panel.handleConfigChange(body);
      // ConfigForm's auto-reset queues a patch behind the edit.
      const patch = result.current.funnel.enqueueWrite({
        kind: "patch",
        path: ["model", "params", "objective"],
        value: "binary",
        reason: "auto-reset",
      });
      saved = await pending;
      await patch;
    });

    expect(saved).toBe(true);
    expect(putConfig).toHaveBeenCalledTimes(2);
    // The patch was materialised on the cached body: the saved seed stays.
    expect(putConfig.mock.calls[1][0]).toEqual({
      ...body,
      model: { name: "lgbm", params: { objective: "binary" } },
    });
    expect(result.current.panel.history.peekCurrent()).toEqual(body);
    // The patch's own (well-formed) answer is now cached.
    expect(cacheOf(queryClient)).toEqual(putConfig.mock.calls[1][0]);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("preset load (funnel): caches and records the sent body", async () => {
    presetStore([{ name: "p", config: { model: { name: "P" } } }]);
    const putConfig = vi.fn(async (_b: Config) => bad);
    const { result, queryClient } = await renderWithRealFunnel(putConfig);

    await act(async () => {
      await result.current.panel.handleLoadPreset("p");
    });

    const sent = putConfig.mock.calls[0][0];
    expect(putConfig).toHaveBeenCalledTimes(1);
    expect(sent).toEqual({ model: { name: "P" }, tuning: null });
    expect(cacheOf(queryClient)).toEqual(sent);
    expect(result.current.panel.history.peekCurrent()).toEqual(sent);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("handleConfigChange (no funnel): caches and records the body", async () => {
    vi.mocked(updateConfig).mockResolvedValue(bad as never);
    const { result, queryClient } = renderNoFunnel();
    await waitFor(() => expect(result.current.config).toBeDefined());
    const body = { ...INITIAL, training: { seed: 8 } };

    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.handleConfigChange(body);
    });

    expect(saved).toBe(true);
    expect(cacheOf(queryClient)).toEqual(body);
    expect(result.current.history.peekCurrent()).toEqual(body);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("undo / redo (funnel): cursor moves, entries and cache unchanged", async () => {
    const A = { ...INITIAL, training: { seed: 2 } };
    const B = { ...INITIAL, training: { seed: 3 } };
    const putConfig = vi
      .fn<(body: Config) => Promise<unknown>>()
      .mockImplementationOnce(async (b) => answer(b))
      .mockImplementationOnce(async (b) => answer(b))
      .mockResolvedValue(bad);
    const { result, queryClient } = await renderWithRealFunnel(putConfig);
    await act(async () => {
      await result.current.panel.handleConfigChange(A);
    });
    await act(async () => {
      await result.current.panel.handleConfigChange(B);
    });

    await act(async () => {
      await result.current.panel.handleUndo();
    });
    expect(putConfig.mock.calls[2][0]).toEqual({ ...A, tuning: null });
    expect(result.current.panel.history.peekCurrent()).toEqual(A);
    expect(result.current.panel.history.peekRedo()).toEqual(B);
    expect(cacheOf(queryClient)).toEqual(B);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.panel.handleRedo();
    });
    expect(putConfig.mock.calls[3][0]).toEqual({ ...B, tuning: null });
    expect(result.current.panel.history.peekCurrent()).toEqual(B);
    expect(result.current.panel.history.peekUndo()).toEqual(A);
    expect(cacheOf(queryClient)).toEqual(B);
    // One log per malformed answer.
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it("undo / redo (no funnel): caches the sent body, entries unchanged", async () => {
    const A = { ...INITIAL, training: { seed: 2 } };
    const B = { ...INITIAL, training: { seed: 3 } };
    vi.mocked(updateConfig)
      .mockImplementationOnce(async (b: Config) => answer(b))
      .mockImplementationOnce(async (b: Config) => answer(b))
      .mockResolvedValue(bad as never);
    const { result, queryClient } = renderNoFunnel();
    await waitFor(() => expect(result.current.config).toBeDefined());
    await act(async () => {
      await result.current.handleConfigChange(A);
    });
    await act(async () => {
      await result.current.handleConfigChange(B);
    });

    await act(async () => {
      await result.current.handleUndo();
    });
    expect(cacheOf(queryClient)).toEqual({ ...A, tuning: null });
    expect(result.current.history.peekCurrent()).toEqual(A);
    expect(result.current.history.peekRedo()).toEqual(B);

    await act(async () => {
      await result.current.handleRedo();
    });
    expect(cacheOf(queryClient)).toEqual({ ...B, tuning: null });
    expect(result.current.history.peekCurrent()).toEqual(B);
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it("Apply to Fit (funnel only): cache unchanged; the next Tune edit keeps the timeout", async () => {
    const cached = {
      ...INITIAL,
      tuning: { optuna: { params: { timeout: 120 } } },
    };
    vi.mocked(fetchConfig).mockResolvedValue(cached);
    const putConfig = vi
      .fn<(body: Config) => Promise<unknown>>()
      .mockResolvedValueOnce(bad)
      .mockImplementation(async (body: Config) => answer(body));
    const { result, queryClient } = await renderWithRealFunnel(putConfig);

    let ok: boolean | undefined;
    await act(async () => {
      const r = await result.current.funnel.enqueueWrite({
        kind: "replace",
        config: { ...INITIAL, model: { name: "lgbm", params: { lr: 0.1 } } },
        reason: "apply-to-fit",
      });
      ok = r.ok;
    });
    expect(ok).toBe(true);
    expect(cacheOf(queryClient)).toEqual(cached);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    // Number of trials edit, built from the cache.
    await act(async () => {
      await result.current.panel.handleConfigChange({
        ...cached,
        tuning: { optuna: { params: { timeout: 120, n_trials: 10 } } },
      });
    });
    expect(putConfig).toHaveBeenCalledTimes(2);
    expect(putConfig.mock.calls[1][0]).toMatchObject({
      tuning: { optuna: { params: { timeout: 120, n_trials: 10 } } },
    });
  });

  it("an auto-reset patch with a malformed answer: cache and history unchanged", async () => {
    const putConfig = vi.fn(async (_b: Config) => bad);
    const { result, queryClient } = await renderWithRealFunnel(putConfig);
    const before = cacheOf(queryClient);

    let outcome: WriteResult | undefined;
    await act(async () => {
      outcome = await result.current.funnel.enqueueWrite({
        kind: "patch",
        path: ["model", "params", "objective"],
        value: "binary",
        reason: "auto-reset",
      });
    });

    // P-0124 change 2: a malformed 2xx is still a success for the writer.
    expect(outcome?.ok).toBe(true);
    expect(putConfig).toHaveBeenCalledTimes(1);
    expect(cacheOf(queryClient)).toEqual(before);
    expect(result.current.panel.history.peekCurrent()).toBeNull();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it.each(["cv-change", "target-select"] as const)(
    "a funnel %s write: cache and history unchanged until the refetch",
    async (reason) => {
      const putConfig = vi.fn(async (_b: Config) => bad);
      const { result, queryClient } = await renderWithRealFunnel(putConfig);
      const before = cacheOf(queryClient);

      await act(async () => {
        await result.current.funnel.enqueueWrite({
          kind: "replace",
          config: { ...INITIAL, training: { seed: 99 } },
          reason,
        });
      });
      expect(cacheOf(queryClient)).toEqual(before);
      expect(result.current.panel.history.peekCurrent()).toBeNull();
      expect(errorSpy).toHaveBeenCalledTimes(1);

      // `onDataChanged` invalidates the config query; the refetch is GET.
      const served = { ...INITIAL, training: { seed: 99 } };
      vi.mocked(fetchConfig).mockResolvedValue(served);
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: queryKeys.config() });
      });
      await waitFor(() => expect(cacheOf(queryClient)).toEqual(served));
    },
  );
});
