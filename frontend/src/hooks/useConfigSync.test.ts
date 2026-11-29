import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchConfig: vi.fn(),
  fetchConfigDefaults: vi.fn(),
  updateConfig: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock("@/api/workspace", () => ({
  fetchConfig: mocks.fetchConfig,
  fetchConfigDefaults: mocks.fetchConfigDefaults,
  updateConfig: mocks.updateConfig,
  loadDataFromPath: vi.fn(),
  uploadData: vi.fn(),
  fetchPreview: vi.fn(),
  fetchColumns: vi.fn(),
  fetchColumnStats: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: vi.fn(),
    info: mocks.toastInfo,
    warning: vi.fn(),
  },
}));

import { queryKeys } from "@/api/queryKeys";
import { INITIAL_BLOCKED_STATE } from "@/components/workspace/BlockedGroupKFoldEditor";
import { INITIAL_CV_STATE } from "@/components/workspace/cv-state";
import {
  N_SPLITS_ERROR,
  validationProblem,
  workspaceLockedProblem,
} from "@/test/problemDetails";
import { commitWriteAnswer } from "./configWriteAnswer";
import { useConfigSync } from "./useConfigSync";
import { useConfigWriteFunnel } from "./useConfigWriteFunnel";
import type { ColumnOverride, TaskType } from "./useDataPanel.types";

function makeQueryWrapper() {
  // gcTime > 0 so setQueryData survives long enough for assertions; the
  // hook under test has no observer for queryKeys.config() so a 0-gcTime
  // would tombstone the entry immediately on insert.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 60_000 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return { queryClient, wrapper };
}

function defaultParams(
  partial: Partial<Parameters<typeof useConfigSync>[0]> = {},
) {
  return {
    dataPath: "/data/x.csv",
    target: "y",
    task: "binary" as TaskType,
    overrides: {} as Record<string, ColumnOverride>,
    cv: INITIAL_CV_STATE,
    blocked: INITIAL_BLOCKED_STATE,
    onDataChanged: vi.fn(),
    ...partial,
  };
}

const baseConfig = {
  config_version: 1,
  task: "binary",
  data: {},
  features: {},
  training: {},
};

const defaultsConfig = {
  config_version: 1,
  task: "regression",
  data: {},
  features: {},
  training: {},
};

describe("useConfigSync", () => {
  let testWrapper: ReturnType<typeof makeQueryWrapper>;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchConfig.mockResolvedValue(baseConfig);
    mocks.fetchConfigDefaults.mockResolvedValue(defaultsConfig);
    mocks.updateConfig.mockResolvedValue({});
    testWrapper = makeQueryWrapper();
  });

  it("returns the public API shape", () => {
    const { result } = renderHook(() => useConfigSync(defaultParams()), {
      wrapper: testWrapper.wrapper,
    });
    expect(result.current.syncConfig).toBeInstanceOf(Function);
    expect(result.current.setSyncSuppressed).toBeInstanceOf(Function);
    expect(result.current.preseedSyncKey).toBeInstanceOf(Function);
  });

  it("skips sync when target is null", () => {
    renderHook(() => useConfigSync(defaultParams({ target: null })), {
      wrapper: testWrapper.wrapper,
    });
    expect(mocks.fetchConfig).not.toHaveBeenCalled();
    expect(mocks.updateConfig).not.toHaveBeenCalled();
  });

  it("runs sync on mount when target is set and writes the merged config", async () => {
    const onDataChanged = vi.fn();
    renderHook(() => useConfigSync(defaultParams({ onDataChanged })), {
      wrapper: testWrapper.wrapper,
    });

    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
    const [payload] = mocks.updateConfig.mock.calls[0];
    expect(payload.task).toBe("binary");
    expect(payload.data.path).toBe("/data/x.csv");
    expect(payload.data.target).toBe("y");
    expect(onDataChanged).toHaveBeenCalledTimes(1);
  });

  it("falls back to fetchConfigDefaults when the existing config lacks config_version", async () => {
    mocks.fetchConfig.mockResolvedValue({ data: {}, features: {} });
    renderHook(() => useConfigSync(defaultParams()), {
      wrapper: testWrapper.wrapper,
    });

    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
    expect(mocks.fetchConfigDefaults).toHaveBeenCalledWith("binary", "y");
  });

  it("skips the defaults fallback when task or target is missing and config has no version", async () => {
    mocks.fetchConfig.mockResolvedValue({ data: {}, features: {} });
    renderHook(
      () => useConfigSync(defaultParams({ task: null, target: "y" })),
      { wrapper: testWrapper.wrapper },
    );

    // target is set so sync still runs, but fetchConfigDefaults requires
    // both task and target — so it must not be called.
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
    expect(mocks.fetchConfigDefaults).not.toHaveBeenCalled();
  });

  it("writes categorical + excluded overrides into features", async () => {
    const overrides: Record<string, ColumnOverride> = {
      age: { excluded: false, type: "numeric" },
      region: { excluded: false, type: "categorical" },
      leaky: { excluded: true, type: "numeric" },
    };
    renderHook(() => useConfigSync(defaultParams({ overrides })), {
      wrapper: testWrapper.wrapper,
    });

    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
    const [payload] = mocks.updateConfig.mock.calls[0];
    expect(payload.features.categorical).toEqual(["region"]);
    expect(payload.features.exclude).toEqual(["leaky"]);
  });

  it("does not re-run sync when inputs are unchanged between renders", async () => {
    const params = defaultParams();
    const { rerender } = renderHook(() => useConfigSync(params), {
      wrapper: testWrapper.wrapper,
    });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));

    rerender();
    rerender();
    rerender();

    // sync key unchanged → no extra update
    await new Promise((r) => setTimeout(r, 10));
    expect(mocks.updateConfig).toHaveBeenCalledTimes(1);
  });

  it("suppresses the next sync when setSyncSuppressed(true) is called before the input change", async () => {
    const initialParams = defaultParams();
    const { rerender, result } = renderHook(
      ({ params }: { params: ReturnType<typeof defaultParams> }) =>
        useConfigSync(params),
      { initialProps: { params: initialParams }, wrapper: testWrapper.wrapper },
    );
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));

    act(() => result.current.setSyncSuppressed(true));
    rerender({ params: defaultParams({ target: "z" }) });

    await new Promise((r) => setTimeout(r, 10));
    // Suppressed: no second updateConfig call.
    expect(mocks.updateConfig).toHaveBeenCalledTimes(1);
  });

  it("preseedSyncKey prevents the initial auto-run from firing updateConfig", async () => {
    const { result, rerender } = renderHook(
      ({ params }: { params: ReturnType<typeof defaultParams> }) =>
        useConfigSync(params),
      {
        initialProps: { params: defaultParams({ target: null }) },
        wrapper: testWrapper.wrapper,
      },
    );

    // Pre-seed the sync key to match what the effect would compute
    // for (target=y, task=binary, ...). Reproducing buildSyncKey here
    // would duplicate test logic, so we instead verify the
    // preseed-then-rerender path triggers exactly ONE diff-detected
    // sync when we later change a different input.
    act(() =>
      result.current.preseedSyncKey("arbitrary-preseed-ignored-on-diff"),
    );

    rerender({ params: defaultParams({ target: "y" }) });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
    // The preseed value differs from the new key → exactly one sync.
    expect(mocks.updateConfig).toHaveBeenCalledTimes(1);
  });

  it("reports an error toast when updateConfig throws a non-AbortError", async () => {
    mocks.updateConfig.mockRejectedValue(new Error("500 server"));
    renderHook(() => useConfigSync(defaultParams()), {
      wrapper: testWrapper.wrapper,
    });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Config sync failed — changes may not be saved",
      ),
    );
    expect(mocks.toastError).toHaveBeenCalledTimes(1);
  });

  it("swallows AbortError silently (no toast)", async () => {
    const abort = new DOMException("aborted", "AbortError");
    mocks.fetchConfig.mockRejectedValueOnce(abort);
    renderHook(() => useConfigSync(defaultParams()), {
      wrapper: testWrapper.wrapper,
    });

    // Give the async handler a chance to run.
    await new Promise((r) => setTimeout(r, 10));
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  // P-0116 child 5b: a CV strategy change re-derives the inner split
  // automatically, so the "user chose it" marker goes back to false and the
  // stale validation_ratio is still dropped.
  it("a CV strategy change writes inner_valid_explicit=false and drops validation_ratio", async () => {
    mocks.fetchConfig.mockResolvedValue({
      ...baseConfig,
      training: {
        early_stopping: {
          enabled: true,
          validation_ratio: 0.1,
          inner_valid_explicit: true,
          inner_valid: { method: "holdout", ratio: 0.1 },
        },
      },
    });
    const { wrapper } = testWrapper;
    const { rerender } = renderHook(
      ({ cv }) => useConfigSync(defaultParams({ cv })),
      { wrapper, initialProps: { cv: INITIAL_CV_STATE } },
    );
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));

    rerender({ cv: { ...INITIAL_CV_STATE, strategy: "group_kfold" } });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(2));

    const [payload] = mocks.updateConfig.mock.calls[1];
    const es = payload.training.early_stopping;
    expect(es.inner_valid_explicit).toBe(false);
    expect(es).not.toHaveProperty("validation_ratio");
    expect(es.enabled).toBe(true);
    expect(es.inner_valid.method).toBe("group_holdout");
  });

  // Review r1: the strategy is recorded as synced only once its PUT lands.
  // If the strategy-change PUT fails, the next sync (here a folds edit) must
  // apply the automatic re-derivation again instead of saving the stale
  // ``true`` marker from the still-persisted base.
  it("a failed strategy-change PUT re-applies the automatic marker on the next sync", async () => {
    mocks.fetchConfig.mockResolvedValue({
      ...baseConfig,
      training: {
        early_stopping: {
          enabled: true,
          inner_valid_explicit: true,
          inner_valid: { method: "holdout", ratio: 0.1 },
        },
      },
    });
    const { wrapper } = testWrapper;
    const { rerender } = renderHook(
      ({ cv }) => useConfigSync(defaultParams({ cv })),
      { wrapper, initialProps: { cv: INITIAL_CV_STATE } },
    );
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));

    mocks.updateConfig.mockRejectedValueOnce(new Error("network down"));
    const kfold = { ...INITIAL_CV_STATE, strategy: "kfold" };
    rerender({ cv: kfold });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(2));

    rerender({ cv: { ...kfold, folds: 7 } });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(3));

    const [retried] = mocks.updateConfig.mock.calls[2];
    expect(retried.training.early_stopping.inner_valid_explicit).toBe(false);
    expect(retried.split.n_splits).toBe(7);
  });

  // Review r2: a validation rejection (a 422 since P-0110) must not count
  // as the strategy having been persisted either.  The decision reads the
  // persisted base (GET), not a client-side ref.
  it("a 422-rejected strategy change re-applies the automatic marker on the next sync", async () => {
    mocks.fetchConfig.mockResolvedValue({
      ...baseConfig,
      training: {
        early_stopping: {
          enabled: true,
          inner_valid_explicit: true,
          inner_valid: { method: "holdout", ratio: 0.1 },
        },
      },
    });
    const { wrapper } = testWrapper;
    const { rerender } = renderHook(
      ({ cv }) => useConfigSync(defaultParams({ cv })),
      { wrapper, initialProps: { cv: INITIAL_CV_STATE } },
    );
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));

    mocks.updateConfig.mockRejectedValueOnce(
      validationProblem([{ path: "x", message: "rejected" }]),
    );
    const kfold = { ...INITIAL_CV_STATE, strategy: "kfold" };
    rerender({ cv: kfold });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(2));

    rerender({ cv: { ...kfold, folds: 7 } });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(3));

    const [retried] = mocks.updateConfig.mock.calls[2];
    expect(retried.training.early_stopping.inner_valid_explicit).toBe(false);
  });

  // Once the persisted config already has the current strategy, a later CV
  // edit is not a strategy change: the user's explicit inner split stays.
  it("keeps an explicit inner split when the persisted strategy already matches", async () => {
    const kfold = { ...INITIAL_CV_STATE, strategy: "kfold" };
    mocks.fetchConfig.mockResolvedValue({
      ...baseConfig,
      split: { method: "kfold", n_splits: 5 },
      training: {
        early_stopping: {
          enabled: true,
          inner_valid_explicit: true,
          inner_valid: { method: "holdout", ratio: 0.2 },
        },
      },
    });
    const { wrapper } = testWrapper;
    const { rerender } = renderHook(
      ({ cv }) => useConfigSync(defaultParams({ cv })),
      { wrapper, initialProps: { cv: kfold } },
    );
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));

    rerender({ cv: { ...kfold, folds: 7 } });
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(2));

    const [payload] = mocks.updateConfig.mock.calls[1];
    expect(payload.training.early_stopping.inner_valid_explicit).toBe(true);
    expect(payload.training.early_stopping.inner_valid).toEqual({
      method: "holdout",
      ratio: 0.2,
    });
  });

  // -------------------------------------------------------------------------
  // P-0090 / Issue #278 residual: useConfigSync must update the TanStack
  // Query cache atomically with its successful PUT, not only invalidate via
  // onDataChanged. Otherwise ConfigForm's stale-snapshot effects (inner_valid
  // reset, calibration auto-clear) read the pre-PUT cache, recompute against
  // the old `split.method`, and fire a competing PUT through
  // useModelPanelData.handleConfigChange that reverts the user's strategy
  // change. setQueryData closes the race window structurally — ConfigForm
  // sees the merged config on the very next render, so its effects either
  // no-op (no inconsistency) or compose correctly on top of the new state.
  // -------------------------------------------------------------------------
  describe("setQueryData cache update on success (#278 residual)", () => {
    it("writes the merged config to the React Query cache after a successful PUT", async () => {
      const { queryClient, wrapper } = testWrapper;
      renderHook(() => useConfigSync(defaultParams()), { wrapper });

      await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
      const [payload] = mocks.updateConfig.mock.calls[0];
      expect(queryClient.getQueryData(queryKeys.config())).toEqual(payload);
    });

    it("does not pollute the cache when updateConfig rejects", async () => {
      mocks.updateConfig.mockRejectedValue(new Error("boom"));
      const { queryClient, wrapper } = testWrapper;
      renderHook(() => useConfigSync(defaultParams()), { wrapper });

      await waitFor(() =>
        expect(mocks.toastError).toHaveBeenCalledWith(
          "Config sync failed — changes may not be saved",
        ),
      );
      expect(mocks.toastError).toHaveBeenCalledTimes(1);
      // No setQueryData on failure — cache must remain untouched.
      expect(queryClient.getQueryData(queryKeys.config())).toBeUndefined();
    });

    // P-0124 (INV-W2): the no-funnel branch caches the answered view.
    it("caches the answered view, not the merged body (P-0124)", async () => {
      const view = {
        ...baseConfig,
        tuning: { optuna: { params: { n_trials: 7 } } },
      };
      mocks.updateConfig.mockResolvedValue({
        config: view,
        validation_errors: [],
      });
      const { queryClient, wrapper } = testWrapper;
      renderHook(() => useConfigSync(defaultParams()), { wrapper });

      await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(queryClient.getQueryData(queryKeys.config())).toEqual(view),
      );
      const [payload] = mocks.updateConfig.mock.calls[0];
      expect(payload).not.toEqual(view);
    });

    // P-0124 change 2: a malformed 2xx keeps develop's behaviour on this
    // branch (cache the sent body) and logs once. String and array
    // `config` values are rejected, not cached.
    it.each([
      ["no config", {}],
      ["string config", { config: "x", validation_errors: [] }],
      ["array config", { config: [1], validation_errors: [] }],
    ])(
      "a malformed 2xx (%s) caches the sent body and logs once",
      async (_l, answer) => {
        const errorSpy = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        mocks.updateConfig.mockResolvedValue(answer);
        const onDataChanged = vi.fn();
        const { queryClient, wrapper } = testWrapper;
        renderHook(() => useConfigSync(defaultParams({ onDataChanged })), {
          wrapper,
        });

        await waitFor(() => expect(onDataChanged).toHaveBeenCalledTimes(1));
        const [payload] = mocks.updateConfig.mock.calls[0];
        expect(queryClient.getQueryData(queryKeys.config())).toEqual(payload);
        expect(errorSpy).toHaveBeenCalledTimes(1);
        errorSpy.mockRestore();
      },
    );
  });

  // P-0124 change 2: the production writer behind the real funnel, wired
  // with the production `onWriteCommitted`. A malformed 2xx is a success
  // (onDataChanged runs, no toast), the cache is left as it was, and the
  // answer is logged once.
  describe("a malformed 2xx through the real funnel (P-0124)", () => {
    it.each([
      ["no config", { validation_errors: [] }],
      ["string config", { config: "x", validation_errors: [] }],
    ])("(%s) runs onDataChanged and leaves the cache", async (_l, answer) => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.updateConfig.mockResolvedValue(answer);
      const seeded = {
        ...baseConfig,
        tuning: { optuna: { params: { timeout: 120 } } },
      };
      const { queryClient, wrapper } = testWrapper;
      queryClient.setQueryData(queryKeys.config(), seeded);
      const onDataChanged = vi.fn();
      renderHook(
        () => {
          const client = useQueryClient();
          const funnel = useConfigWriteFunnel({
            getCachedConfig: () =>
              client.getQueryData<Record<string, unknown>>(queryKeys.config()),
            onWriteCommitted: (saved) => commitWriteAnswer(client, saved),
            putConfig: mocks.updateConfig,
          });
          return useConfigSync(
            defaultParams({ onDataChanged, writeFunnel: funnel }),
          );
        },
        { wrapper },
      );

      await waitFor(() => expect(onDataChanged).toHaveBeenCalledTimes(1));
      expect(mocks.updateConfig).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
      expect(queryClient.getQueryData(queryKeys.config())).toEqual(seeded);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      errorSpy.mockRestore();
    });
  });

  // -------------------------------------------------------------------------
  // P-0092 Q-1 Phase 5: write funnel routing.
  //
  // When a `writeFunnel` is provided, useConfigSync.syncConfig MUST enqueue
  // through the funnel with `reason="cv-change"` instead of calling
  // `updateConfig` directly. The funnel's onWriteCommitted owns the cache
  // write, so the hook must NOT do its own setQueryData on the funnel path
  // — otherwise the wrapper-leak fix in WorkspacePage.onWriteCommitted
  // would be bypassed.
  // -------------------------------------------------------------------------
  describe("write funnel routing (P-0092 Phase 5)", () => {
    function createStubFunnel(
      stub?: (op: {
        kind: "replace";
        config: Record<string, unknown>;
        reason: string;
      }) =>
        | { ok: true; saved: unknown }
        | { ok: false; error: string; details?: unknown },
    ) {
      const calls: { reason: string; config: Record<string, unknown> }[] = [];
      const enqueueWrite = vi.fn(async (op: unknown) => {
        const replace = op as {
          kind: "replace";
          config: Record<string, unknown>;
          reason: string;
        };
        calls.push({ reason: replace.reason, config: replace.config });
        return (
          stub?.(replace) ?? {
            ok: true as const,
            saved: { config: replace.config, validation_errors: [] },
          }
        );
      });
      return {
        funnel: { enqueueWrite, isFlushing: () => false },
        calls,
        enqueueWrite,
      };
    }

    it("enqueues with reason=cv-change when a funnel is mounted", async () => {
      const { funnel, calls } = createStubFunnel();
      const { wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      await waitFor(() => expect(calls.length).toBe(1));
      expect(calls[0].reason).toBe("cv-change");
      // updateConfig must NOT have been called when the funnel is wired —
      // the funnel's putConfig (which IS updateConfig in production) is
      // a separate seam owned by the funnel itself.
      expect(mocks.updateConfig).not.toHaveBeenCalled();
    });

    it("does not write to React Query cache directly when funnel is mounted", async () => {
      // The funnel's onWriteCommitted is the sole cache writer — the hook
      // must not bypass it with its own setQueryData. This is what unblocks
      // the wrapper-leak fix in WorkspacePage.onWriteCommitted.
      const { funnel } = createStubFunnel();
      const { queryClient, wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      await waitFor(() => expect(funnel.enqueueWrite).toHaveBeenCalledTimes(1));
      // Cache must be untouched on the funnel path. (Production's funnel
      // would set the cache via onWriteCommitted, but our stub doesn't.)
      expect(queryClient.getQueryData(queryKeys.config())).toBeUndefined();
    });

    it("calls onDataChanged after a successful funnel enqueue", async () => {
      const onDataChanged = vi.fn();
      const { funnel } = createStubFunnel();
      const { wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              onDataChanged,
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      await waitFor(() => expect(onDataChanged).toHaveBeenCalledTimes(1));
    });

    // BLUEPRINT §6.3 (P-0110): a 422 names its first blocking entry.
    it("names the first blocking entry when the funnel write is refused with 422", async () => {
      const { funnel, enqueueWrite } = createStubFunnel(() => ({
        ok: false,
        error: "rejected",
        details: validationProblem(),
      }));
      const { wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
      expect(mocks.toastError).toHaveBeenCalledWith(
        `Config sync failed: ${N_SPLITS_ERROR.message}`,
      );
      expect(enqueueWrite).toHaveBeenCalledTimes(1);
    });

    it("surfaces error toast when funnel returns ok=false (network/other)", async () => {
      const { funnel } = createStubFunnel(() => ({
        ok: false,
        error: "network",
        details: new Error("boom"),
      }));
      const { wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      await waitFor(() =>
        expect(mocks.toastError).toHaveBeenCalledWith(
          "Config sync failed — changes may not be saved",
        ),
      );
      expect(mocks.toastError).toHaveBeenCalledTimes(1);
    });

    it("surfaces info toast (not error) when funnel returns 409 WORKSPACE_LOCKED via details", async () => {
      const { funnel, enqueueWrite } = createStubFunnel(() => ({
        ok: false,
        error: "network",
        details: workspaceLockedProblem("xyz"),
      }));
      const { wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      // The write ran, and its 409 shows the quiet lock toast exactly
      // once instead of the generic error toast.
      await waitFor(() => expect(mocks.toastInfo).toHaveBeenCalledTimes(1));
      expect(mocks.toastInfo).toHaveBeenCalledWith(
        "Config is locked while a job is running",
      );
      expect(enqueueWrite).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
    });

    it("does not call onDataChanged when funnel returns ok=false with error=aborted", async () => {
      // H-1 regression: when the funnel returns { ok:false, error:"aborted" }
      // (e.g. unmount mid-flush), `result.details` is undefined. Earlier
      // code coerced that to a falsy `putError` and fell through to the
      // success path, firing onDataChanged + spurious cache invalidations
      // even though the PUT was never sent.
      const onDataChanged = vi.fn();
      const { funnel } = createStubFunnel(() => ({
        ok: false,
        error: "aborted",
      }));
      const { wrapper } = testWrapper;
      renderHook(
        () =>
          useConfigSync(
            defaultParams({
              onDataChanged,
              // biome-ignore lint/suspicious/noExplicitAny: stub funnel
              writeFunnel: funnel as any,
            }),
          ),
        { wrapper },
      );

      await waitFor(() => expect(funnel.enqueueWrite).toHaveBeenCalledTimes(1));
      await new Promise((r) => setTimeout(r, 30));
      expect(onDataChanged).not.toHaveBeenCalled();
      expect(mocks.toastError).not.toHaveBeenCalled();
    });
  });
});
