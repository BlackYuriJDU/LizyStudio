/**
 * Unit tests for useTargetSelection — the target-column mutation hook
 * extracted from useDataPanel in B-5 (H-0077). Most end-to-end paths
 * are covered by useDataPanel.test.ts; this file pins down the
 * contract of the isolated hook (params wiring + state mutation order)
 * so the extraction stays reversible.
 */
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/api/queryKeys";
import type { ColumnInfo, ColumnsResponse, UiSchema } from "@/api/types";
import {
  type BlockedGroupKFoldState,
  INITIAL_BLOCKED_STATE,
} from "@/components/workspace/BlockedGroupKFoldEditor";
import {
  type CvState,
  INITIAL_CV_STATE,
} from "@/components/workspace/cv-state";
import {
  N_SPLITS_ERROR,
  validationProblem,
  workspaceLockedProblem,
} from "@/test/problemDetails";
import { commitWriteAnswer } from "./configWriteAnswer";
import { useConfigWriteFunnel, type WriteResult } from "./useConfigWriteFunnel";
import { buildSyncKey, type ColumnOverride } from "./useDataPanel.types";

const mocks = vi.hoisted(() => ({
  fetchColumns: vi.fn(),
  fetchConfigDefaults: vi.fn(),
  updateConfig: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock("@/api/workspace", () => ({
  fetchColumns: mocks.fetchColumns,
  fetchConfigDefaults: mocks.fetchConfigDefaults,
  updateConfig: mocks.updateConfig,
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: vi.fn(),
    info: mocks.toastInfo,
    warning: vi.fn(),
  },
}));

import { useTargetSelection } from "./useTargetSelection";

const COLS_OK: ColumnsResponse = {
  target: null,
  suggested_task: "binary",
  columns: [
    {
      name: "a",
      dtype: "float64",
      unique_count: 10,
      suggested_type: "numeric",
      suggested_excluded: false,
      exclude_reason: null,
    } as ColumnInfo,
  ],
};

function createWrapper(): ({ children }: { children: ReactNode }) => ReactNode {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

// ``vi.fn()`` returns a widely-typed ``Mock<Procedure | Constructable>``
// that TS 5.x refuses to narrow to specific signatures like
// ``(flag: boolean) => void``. We pre-cast each mock so the renderHook
// call site accepts them without casting per-field.
type Fn<A extends unknown[] = never[]> = ((...args: A) => void) & {
  mock: { calls: A[] };
};

function fn<A extends unknown[] = never[]>(): Fn<A> {
  return vi.fn() as unknown as Fn<A>;
}

interface HookDeps {
  uiSchema?: UiSchema;
  blocked?: BlockedGroupKFoldState;
  setTarget: Fn<[string | null]>;
  setTask: Fn<[string | null]>;
  setCv: Fn<[CvState]>;
  setBlocked: Fn<[BlockedGroupKFoldState]>;
  setColumns: Fn<[ColumnInfo[]]>;
  setOverrides: Fn<[Record<string, unknown>]>;
  setSyncSuppressed: Fn<[boolean]>;
  preseedSyncKey: Fn<[string]>;
  onDataChanged: Fn<[]>;
  onTaskChanged: Fn<[string | null]>;
}

function setupHook(overrides: Partial<HookDeps> = {}) {
  const deps: HookDeps = {
    setTarget: fn(),
    setTask: fn(),
    setCv: fn(),
    setBlocked: fn(),
    setColumns: fn(),
    setOverrides: fn(),
    setSyncSuppressed: fn(),
    preseedSyncKey: fn(),
    onDataChanged: fn(),
    onTaskChanged: fn(),
    ...overrides,
  };
  const { result } = renderHook(
    () =>
      useTargetSelection({
        target: null,
        columns: [],
        overrides: {},
        task: null,
        cv: INITIAL_CV_STATE,
        blocked: deps.blocked ?? INITIAL_BLOCKED_STATE,
        dataPath: "/data/x.csv",
        uiSchema: deps.uiSchema,
        setTarget: deps.setTarget,
        setTask: deps.setTask,
        setCv: deps.setCv,
        setBlocked: deps.setBlocked,
        setColumns: deps.setColumns,
        setOverrides: deps.setOverrides,
        setSyncSuppressed: deps.setSyncSuppressed,
        preseedSyncKey: deps.preseedSyncKey,
        onDataChanged: deps.onDataChanged,
        onTaskChanged: deps.onTaskChanged,
      }),
    { wrapper: createWrapper() },
  );
  return { result, deps };
}

describe("useTargetSelection", () => {
  beforeEach(() => {
    for (const m of Object.values(mocks)) m.mockReset?.();
    // The hook schedules a rAF-based blur inside the finally block
    // (Radix focus workaround). Stubbing the callback to a no-op keeps
    // pending frames from leaking into the next test without having
    // to flush fake timers.
    vi.stubGlobal(
      "requestAnimationFrame",
      (_cb: FrameRequestCallback) => 0 as unknown as number,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("wraps the mutation in setSyncSuppressed(true)/false bookends", async () => {
    mocks.fetchColumns.mockResolvedValue(COLS_OK);
    mocks.fetchConfigDefaults.mockResolvedValue({
      config_version: 1,
      task: "binary",
      data: {},
      features: {},
      split: { method: "kfold", n_splits: 5 },
      model: { name: "lgbm", params: {} },
    });
    mocks.updateConfig.mockResolvedValue(undefined);

    const { result, deps } = setupHook();

    await act(async () => {
      await result.current.handleTargetChange("a");
    });

    expect(deps.setSyncSuppressed).toHaveBeenNthCalledWith(1, true);
    expect(deps.setSyncSuppressed).toHaveBeenLastCalledWith(false);
  });

  it("propagates fetchColumns errors through a toast and still releases the suppress flag", async () => {
    mocks.fetchColumns.mockRejectedValue(new Error("column load failed"));

    const { result, deps } = setupHook();

    await act(async () => {
      await result.current.handleTargetChange("a");
    });

    expect(mocks.toastError).toHaveBeenCalledWith(
      expect.stringContaining("Column detection failed"),
    );
    // Suppress flag must still be released even on error — otherwise
    // the next legitimate edit skips its sync silently.
    expect(deps.setSyncSuppressed).toHaveBeenLastCalledWith(false);
  });

  it("prefers uiSchema.capabilities.cv_default_strategy over the hard-coded fallback", async () => {
    mocks.fetchColumns.mockResolvedValue(COLS_OK);
    mocks.fetchConfigDefaults.mockResolvedValue({
      config_version: 1,
      task: "binary",
      data: {},
      features: {},
      split: { method: "kfold", n_splits: 5 },
      model: { name: "lgbm", params: {} },
    });
    mocks.updateConfig.mockResolvedValue(undefined);

    const uiSchema = {
      capabilities: {
        cv_default_strategy: { binary: "group_kfold" },
        cv_strategies: ["kfold", "group_kfold"],
        tune: { allow_empty_space: true },
      },
    } as unknown as UiSchema;

    const { result, deps } = setupHook({ uiSchema });

    await act(async () => {
      await result.current.handleTargetChange("a");
    });

    const setCvCall = deps.setCv.mock.calls.at(-1)?.[0];
    expect(setCvCall?.strategy).toBe("group_kfold");
  });

  describe("P-0116 child 3b: regression resets blocked.stratify", () => {
    const DEFAULTS = {
      config_version: 1,
      task: "binary",
      data: {},
      features: {},
      split: { method: "kfold", n_splits: 5 },
      model: { name: "lgbm", params: {} },
    };
    const STRATIFY_ON = { ...INITIAL_BLOCKED_STATE, stratify: "on" } as const;

    beforeEach(() => {
      mocks.fetchConfigDefaults.mockResolvedValue(DEFAULTS);
      mocks.updateConfig.mockResolvedValue(undefined);
    });

    it("resets stratify to auto when the suggested task is regression", async () => {
      mocks.fetchColumns.mockResolvedValue({
        ...COLS_OK,
        suggested_task: "regression",
      });
      const { result, deps } = setupHook({ blocked: STRATIFY_ON });

      await act(async () => {
        await result.current.handleTargetChange("a");
      });

      expect(deps.setBlocked).toHaveBeenCalledTimes(1);
      expect(deps.setBlocked.mock.calls[0][0].stratify).toBe("auto");
      expect(deps.setCv.mock.calls.at(-1)?.[0].strategy).toBe("kfold");
    });

    it("leaves stratify alone when the suggested task is classification", async () => {
      mocks.fetchColumns.mockResolvedValue(COLS_OK);
      const { result, deps } = setupHook({ blocked: STRATIFY_ON });

      await act(async () => {
        await result.current.handleTargetChange("a");
      });

      expect(deps.setBlocked).not.toHaveBeenCalled();
    });

    it("does not touch blocked state that is already auto", async () => {
      mocks.fetchColumns.mockResolvedValue({
        ...COLS_OK,
        suggested_task: "regression",
      });
      const { result, deps } = setupHook();

      await act(async () => {
        await result.current.handleTargetChange("a");
      });

      expect(deps.setBlocked).not.toHaveBeenCalled();
    });
  });

  // P-0110: the target-select PUT goes through the write funnel. A refused
  // write (422 / 409) used to arrive as a 200 with saved=false that this
  // hook never read; it is now a failed WriteResult. The hook must say why
  // AND put the controls back on the selection the server still holds,
  // without preseeding the sync key or reporting a data change.
  describe("funnel write result (P-0110)", () => {
    const PRIOR_COLUMNS: ColumnInfo[] = [
      {
        name: "old_target",
        dtype: "float64",
        unique_count: 40,
        suggested_type: "numeric",
        suggested_excluded: false,
        exclude_reason: null,
      } as ColumnInfo,
    ];
    const PRIOR_OVERRIDES = {
      a: { type: "numeric", excluded: false },
    } as unknown as Record<string, ColumnOverride>;
    const PRIOR_CV: CvState = {
      ...INITIAL_CV_STATE,
      strategy: "kfold",
      folds: 7,
    };

    function renderWithFunnel(
      result: WriteResult | (() => Promise<WriteResult>),
      isFlushing: () => boolean = () => false,
    ) {
      const enqueueWrite = vi.fn(async () =>
        typeof result === "function" ? result() : result,
      );
      const deps = {
        setTarget: fn<[string | null]>(),
        setTask: fn<[string | null]>(),
        setCv: fn<[CvState]>(),
        setBlocked: fn<[BlockedGroupKFoldState]>(),
        setColumns: fn<[ColumnInfo[]]>(),
        setOverrides: fn<[Record<string, unknown>]>(),
        preseedSyncKey: fn<[string]>(),
        onDataChanged: fn<[]>(),
        onTaskChanged: fn<[string | null]>(),
      };
      const { result: hook } = renderHook(
        () =>
          useTargetSelection({
            target: "old_target",
            columns: PRIOR_COLUMNS,
            overrides: PRIOR_OVERRIDES,
            task: "regression",
            cv: PRIOR_CV,
            blocked: INITIAL_BLOCKED_STATE,
            dataPath: "/data/x.csv",
            uiSchema: undefined,
            setSyncSuppressed: fn(),
            ...deps,
            writeFunnel: { enqueueWrite, isFlushing },
          }),
        { wrapper: createWrapper() },
      );
      return { hook, enqueueWrite, deps };
    }

    function expectRolledBack(
      deps: ReturnType<typeof renderWithFunnel>["deps"],
    ) {
      // Each setter ran twice: the optimistic change, then the rollback.
      expect(deps.setTarget).toHaveBeenCalledTimes(2);
      expect(deps.setTarget).toHaveBeenNthCalledWith(1, "a");
      expect(deps.setTarget).toHaveBeenLastCalledWith("old_target");
      expect(deps.setColumns).toHaveBeenCalledTimes(2);
      expect(deps.setColumns).toHaveBeenLastCalledWith(PRIOR_COLUMNS);
      expect(deps.setOverrides).toHaveBeenCalledTimes(2);
      expect(deps.setOverrides).toHaveBeenLastCalledWith(PRIOR_OVERRIDES);
      expect(deps.setTask).toHaveBeenCalledTimes(2);
      expect(deps.setTask).toHaveBeenNthCalledWith(1, "binary");
      expect(deps.setTask).toHaveBeenLastCalledWith("regression");
      expect(deps.onTaskChanged).toHaveBeenCalledTimes(2);
      expect(deps.onTaskChanged).toHaveBeenLastCalledWith("regression");
      expect(deps.setCv).toHaveBeenCalledTimes(2);
      expect(deps.setCv).toHaveBeenLastCalledWith(PRIOR_CV);
      // The restored selection's key is recorded once, so the sync
      // effect sees no change and sends no PUT; no data change is
      // reported.
      expect(deps.preseedSyncKey).toHaveBeenCalledTimes(1);
      expect(deps.preseedSyncKey).toHaveBeenCalledWith(
        buildSyncKey(
          "old_target",
          "regression",
          PRIOR_OVERRIDES,
          PRIOR_CV,
          INITIAL_BLOCKED_STATE,
        ),
      );
      expect(deps.onDataChanged).toHaveBeenCalledTimes(0);
    }

    beforeEach(() => {
      mocks.fetchColumns.mockResolvedValue(COLS_OK);
      mocks.fetchConfigDefaults.mockResolvedValue({
        config_version: 1,
        task: "binary",
        data: {},
        features: {},
        split: { method: "kfold", n_splits: 5 },
        model: { name: "lgbm", params: {} },
      });
    });

    it("a 422 refusal shows one error toast and restores the prior selection", async () => {
      const { hook, enqueueWrite, deps } = renderWithFunnel({
        ok: false,
        error: "rejected",
        details: validationProblem(),
      });

      await act(async () => {
        await hook.current.handleTargetChange("a");
      });

      expect(enqueueWrite).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledWith(
        `Config not saved: ${N_SPLITS_ERROR.message}`,
      );
      expectRolledBack(deps);
    });

    it("a 409 lock shows the quiet info toast and restores the prior selection", async () => {
      const { hook, deps } = renderWithFunnel({
        ok: false,
        error: "locked",
        details: workspaceLockedProblem(),
      });

      await act(async () => {
        await hook.current.handleTargetChange("a");
      });

      expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
      expect(mocks.toastInfo).toHaveBeenCalledWith(
        "Config is locked while a job is running",
      );
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
      expectRolledBack(deps);
    });

    it("an aborted write neither toasts nor rolls back nor reports", async () => {
      const { hook, enqueueWrite, deps } = renderWithFunnel({
        ok: false,
        error: "aborted",
      });

      await act(async () => {
        await hook.current.handleTargetChange("a");
      });

      expect(enqueueWrite).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
      expect(deps.setTarget).toHaveBeenCalledTimes(1);
      expect(deps.preseedSyncKey).toHaveBeenCalledTimes(0);
      expect(deps.onDataChanged).toHaveBeenCalledTimes(0);
    });

    // Owner ruling (PR #781 round 2): no target change while another
    // config write is pending, and one target change at a time.
    it("is a no-op while another config write is pending", async () => {
      const { hook, enqueueWrite, deps } = renderWithFunnel(
        { ok: true, saved: { config: {}, validation_errors: [] } },
        () => true,
      );

      await act(async () => {
        await hook.current.handleTargetChange("a");
      });

      expect(enqueueWrite).toHaveBeenCalledTimes(0);
      expect(mocks.fetchColumns).toHaveBeenCalledTimes(0);
      expect(deps.setTarget).toHaveBeenCalledTimes(0);
      expect(deps.preseedSyncKey).toHaveBeenCalledTimes(0);
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
    });

    // Issue #783: the funnel does not flush while the column / defaults
    // fetches run, so the change holds the funnel's pending state from the
    // pick until its write has committed or failed.
    describe("holds the funnel pending for the whole change (Issue #783)", () => {
      function makeFunnel(write: () => Promise<WriteResult>) {
        const release = vi.fn();
        const holdPending = vi.fn(() => release);
        const enqueueWrite = vi.fn(write);
        // The funnel instance's lifetime: aborts when its owner (the
        // Workspace) unmounts.
        const lifetimeController = new AbortController();
        const funnel = {
          enqueueWrite,
          isFlushing: () => false,
          holdPending,
          lifetime: () => lifetimeController.signal,
        };
        const dispose = () => lifetimeController.abort();
        return { funnel, release, holdPending, enqueueWrite, dispose };
      }

      function renderHeld(write: () => Promise<WriteResult>) {
        const made = makeFunnel(write);
        const { release, holdPending, enqueueWrite, dispose } = made;
        const setTarget = fn<[string | null]>();
        const { result, unmount, rerender } = renderHook(
          ({ funnel }: { funnel: typeof made.funnel }) =>
            useTargetSelection({
              target: "old_target",
              columns: PRIOR_COLUMNS,
              overrides: PRIOR_OVERRIDES,
              task: "regression",
              cv: PRIOR_CV,
              blocked: INITIAL_BLOCKED_STATE,
              dataPath: "/data/x.csv",
              uiSchema: undefined,
              setSyncSuppressed: fn(),
              setTarget,
              setTask: fn(),
              setCv: fn(),
              setBlocked: fn(),
              setColumns: fn(),
              setOverrides: fn(),
              preseedSyncKey: fn(),
              onDataChanged: fn(),
              onTaskChanged: fn(),
              writeFunnel: funnel,
            }),
          {
            wrapper: createWrapper(),
            initialProps: { funnel: made.funnel },
          },
        );
        return {
          hook: result,
          holdPending,
          release,
          enqueueWrite,
          unmount,
          rerender,
          dispose,
          setTarget,
        };
      }

      function deferredColumns() {
        let resolveColumns: (c: ColumnsResponse) => void = () => {};
        mocks.fetchColumns.mockReturnValue(
          new Promise<ColumnsResponse>((resolve) => {
            resolveColumns = resolve;
          }),
        );
        return (c: ColumnsResponse) => resolveColumns(c);
      }

      const OK: WriteResult = {
        ok: true,
        saved: { config: {}, validation_errors: [] },
      };

      it("holds while the write is pending and releases once it committed", async () => {
        let settle: (r: WriteResult) => void = () => {};
        const { hook, holdPending, release } = renderHeld(
          () =>
            new Promise<WriteResult>((resolve) => {
              settle = resolve;
            }),
        );
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        expect(holdPending).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(0);
        await act(async () => {
          settle(OK);
          await change;
        });
        expect(release).toHaveBeenCalledTimes(1);
      });

      it("holds before the write is queued, while the fetches run", async () => {
        let resolveColumns: (c: ColumnsResponse) => void = () => {};
        mocks.fetchColumns.mockReturnValue(
          new Promise<ColumnsResponse>((resolve) => {
            resolveColumns = resolve;
          }),
        );
        const { hook, holdPending, release } = renderHeld(async () => OK);
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        expect(holdPending).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(0);
        await act(async () => {
          resolveColumns(COLS_OK);
          await change;
        });
        expect(release).toHaveBeenCalledTimes(1);
      });

      it("releases when the write is refused", async () => {
        const { hook, holdPending, release } = renderHeld(async () => ({
          ok: false,
          error: "rejected",
          details: validationProblem(),
        }));
        await act(async () => {
          await hook.current.handleTargetChange("a");
        });
        expect(holdPending).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
      });

      it("unmounting the panel (a mobile tab switch) does not discard the pick", async () => {
        const resolveColumns = deferredColumns();
        const { hook, release, enqueueWrite, unmount } = renderHeld(
          async () => OK,
        );
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        const signal = mocks.fetchColumns.mock.calls[0][1] as AbortSignal;
        unmount();
        // Still held, not aborted: the funnel (the Workspace) is alive.
        expect(signal.aborted).toBe(false);
        expect(release).toHaveBeenCalledTimes(0);

        await act(async () => {
          resolveColumns(COLS_OK);
          await change;
        });
        expect(enqueueWrite).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
      });

      it("disposing the funnel aborts the fetches, releases the hold and never enqueues", async () => {
        const resolveColumns = deferredColumns();
        const { hook, release, enqueueWrite, dispose } = renderHeld(
          async () => OK,
        );
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        const signal = mocks.fetchColumns.mock.calls[0][1] as AbortSignal;
        expect(signal.aborted).toBe(false);

        dispose();
        expect(signal.aborted).toBe(true);

        // Even if the request still resolves, the pick does not continue.
        await act(async () => {
          resolveColumns(COLS_OK);
          await change;
        });
        expect(release).toHaveBeenCalledTimes(1);
        expect(mocks.fetchConfigDefaults).toHaveBeenCalledTimes(0);
        expect(enqueueWrite).toHaveBeenCalledTimes(0);
        expect(mocks.toastError).toHaveBeenCalledTimes(0);
      });

      it("disposing the funnel during the defaults fetch never enqueues", async () => {
        let resolveDefaults: (d: Record<string, unknown>) => void = () => {};
        mocks.fetchConfigDefaults.mockReturnValue(
          new Promise<Record<string, unknown>>((resolve) => {
            resolveDefaults = resolve;
          }),
        );
        const { hook, release, enqueueWrite, dispose } = renderHeld(
          async () => OK,
        );
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        const signal = mocks.fetchConfigDefaults.mock
          .calls[0][2] as AbortSignal;
        dispose();
        expect(signal.aborted).toBe(true);
        await act(async () => {
          resolveDefaults({ config_version: 1, task: "binary" });
          await change;
        });
        expect(release).toHaveBeenCalledTimes(1);
        expect(enqueueWrite).toHaveBeenCalledTimes(0);
      });

      it("a stalled pick of a disposed funnel never writes through the funnel of a re-entered Workspace", async () => {
        const resolveOld = deferredColumns();
        const old = renderHeld(async () => OK);
        let oldChange: Promise<void> = Promise.resolve();
        await act(async () => {
          oldChange = old.hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        // Leaving Workspace: the panel unmounts and its funnel is disposed.
        old.unmount();
        old.dispose();
        expect(old.release).toHaveBeenCalledTimes(0);

        // Workspace is entered again: a fresh funnel and a fresh hook.
        mocks.fetchColumns.mockResolvedValue(COLS_OK);
        const fresh = renderHeld(async () => OK);
        // The old hold is not visible to, or taken from, the fresh funnel.
        expect(fresh.holdPending).toHaveBeenCalledTimes(0);
        await act(async () => {
          await fresh.hook.current.handleTargetChange("a");
        });
        expect(fresh.enqueueWrite).toHaveBeenCalledTimes(1);
        expect(fresh.release).toHaveBeenCalledTimes(1);

        // The old request finally resolves: it must not enqueue anywhere.
        await act(async () => {
          resolveOld(COLS_OK);
          await oldChange;
        });
        expect(old.release).toHaveBeenCalledTimes(1);
        expect(old.enqueueWrite).toHaveBeenCalledTimes(0);
        expect(fresh.enqueueWrite).toHaveBeenCalledTimes(1);
        expect(mocks.toastError).toHaveBeenCalledTimes(0);
      });

      it("replacing the funnel instance under a mounted caller cancels the pick", async () => {
        const resolveColumns = deferredColumns();
        const { hook, release, enqueueWrite, rerender, setTarget } = renderHeld(
          async () => OK,
        );
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = hook.current.handleTargetChange("a");
          await new Promise((r) => setTimeout(r, 10));
        });
        // The new value is displayed optimistically.
        expect(setTarget).toHaveBeenLastCalledWith("a");
        const signal = mocks.fetchColumns.mock.calls[0][1] as AbortSignal;
        const fresh = makeFunnel(async () => OK);
        rerender({ funnel: fresh.funnel });
        expect(signal.aborted).toBe(true);
        expect(release).toHaveBeenCalledTimes(1);

        await act(async () => {
          resolveColumns(COLS_OK);
          await change;
        });
        // The cancelled pick shows the prior target again.
        expect(setTarget).toHaveBeenLastCalledWith("old_target");
        expect(enqueueWrite).toHaveBeenCalledTimes(0);
        expect(fresh.enqueueWrite).toHaveBeenCalledTimes(0);
        expect(fresh.holdPending).toHaveBeenCalledTimes(0);
        expect(mocks.toastError).toHaveBeenCalledTimes(0);
      });

      it("releases when a fetch fails", async () => {
        mocks.fetchColumns.mockRejectedValue(new Error("column load failed"));
        const { hook, holdPending, release } = renderHeld(async () => OK);
        await act(async () => {
          await hook.current.handleTargetChange("a");
        });
        expect(holdPending).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
      });
    });

    it("ignores a second change while the first is still in progress", async () => {
      let settle: (r: WriteResult) => void = () => {};
      const { hook, enqueueWrite, deps } = renderWithFunnel(
        () =>
          new Promise<WriteResult>((resolve) => {
            settle = resolve;
          }),
      );

      let first: Promise<void> = Promise.resolve();
      await act(async () => {
        first = hook.current.handleTargetChange("a");
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(hook.current.selecting).toBe(true);
      await act(async () => {
        await hook.current.handleTargetChange("c");
      });
      await act(async () => {
        settle({ ok: true, saved: { config: {}, validation_errors: [] } });
        await first;
      });

      expect(enqueueWrite).toHaveBeenCalledTimes(1);
      expect(mocks.fetchColumns).toHaveBeenCalledTimes(1);
      expect(deps.setTarget).toHaveBeenCalledTimes(1);
      expect(deps.setTarget).toHaveBeenCalledWith("a");
      expect(hook.current.selecting).toBe(false);
    });

    it("a committed write preseeds the sync key and reports the change once", async () => {
      const { hook, enqueueWrite, deps } = renderWithFunnel({
        ok: true,
        saved: { config: {}, validation_errors: [] },
      });

      await act(async () => {
        await hook.current.handleTargetChange("a");
      });

      expect(enqueueWrite).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
      expect(deps.setTarget).toHaveBeenCalledTimes(1);
      expect(deps.setTarget).toHaveBeenCalledWith("a");
      expect(deps.preseedSyncKey).toHaveBeenCalledTimes(1);
      expect(deps.onDataChanged).toHaveBeenCalledTimes(1);
    });
  });

  // P-0124 (INV-W2): the no-funnel branch caches the answered view; a
  // malformed 2xx keeps develop's behaviour (cache the sent body) and logs
  // once. String and array `config` values are rejected.
  describe("no-funnel cache write (P-0124)", () => {
    const DEFAULTS = {
      config_version: 1,
      task: "binary",
      data: {},
      features: {},
      split: { method: "kfold", n_splits: 5 },
      model: { name: "lgbm", params: {} },
    };

    function renderLegacy(answer: unknown) {
      mocks.fetchColumns.mockResolvedValue(COLS_OK);
      mocks.fetchConfigDefaults.mockResolvedValue(DEFAULTS);
      const putConfig = vi.fn(async (_body: Record<string, unknown>) => answer);
      const setQueryData = vi.fn((_config: Record<string, unknown>) => {});
      const { result } = renderHook(
        () =>
          useTargetSelection({
            target: null,
            columns: [],
            overrides: {},
            task: null,
            cv: INITIAL_CV_STATE,
            blocked: INITIAL_BLOCKED_STATE,
            dataPath: "/data/x.csv",
            setTarget: fn(),
            setTask: fn(),
            setCv: fn(),
            setBlocked: fn(),
            setColumns: fn(),
            setOverrides: fn(),
            setSyncSuppressed: fn(),
            preseedSyncKey: fn(),
            onDataChanged: fn(),
            onTaskChanged: fn(),
            writeFunnel: null,
            legacyUpdateConfig: { putConfig, setQueryData },
          }),
        { wrapper: createWrapper() },
      );
      return { result, putConfig, setQueryData };
    }

    it("caches the answered view, not the merged body", async () => {
      const view = {
        ...DEFAULTS,
        tuning: { optuna: { params: { n_trials: 7 } } },
      };
      const { result, putConfig, setQueryData } = renderLegacy({
        config: view,
        validation_errors: [],
      });
      await act(async () => {
        await result.current.handleTargetChange("a");
      });
      expect(putConfig).toHaveBeenCalledTimes(1);
      expect(putConfig.mock.calls[0][0]).not.toEqual(view);
      expect(setQueryData).toHaveBeenCalledTimes(1);
      expect(setQueryData.mock.calls[0][0]).toEqual(view);
    });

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
        const { result, putConfig, setQueryData } = renderLegacy(answer);
        await act(async () => {
          await result.current.handleTargetChange("a");
        });
        expect(putConfig).toHaveBeenCalledTimes(1);
        expect(setQueryData).toHaveBeenCalledTimes(1);
        expect(setQueryData.mock.calls[0][0]).toEqual(
          putConfig.mock.calls[0][0],
        );
        expect(errorSpy).toHaveBeenCalledTimes(1);
        errorSpy.mockRestore();
      },
    );
  });

  // P-0124 change 2: the production writer behind the real funnel, wired
  // with the production `onWriteCommitted`. A malformed 2xx is a committed
  // pick (target set, sync key preseeded, onDataChanged once, no toast),
  // the cache is left as it was, and the answer is logged once.
  describe("a malformed 2xx through the real funnel (P-0124)", () => {
    it.each([
      ["no config", { validation_errors: [] }],
      ["array config", { config: [1], validation_errors: [] }],
    ])("(%s) commits the pick and leaves the cache", async (_l, answer) => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.fetchColumns.mockResolvedValue(COLS_OK);
      mocks.fetchConfigDefaults.mockResolvedValue({
        config_version: 1,
        task: "binary",
        data: {},
        features: {},
        split: { method: "kfold", n_splits: 5 },
        model: { name: "lgbm", params: {} },
      });
      mocks.updateConfig.mockResolvedValue(answer);
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 60_000 } },
      });
      const seeded = {
        task: "binary",
        tuning: { optuna: { params: { timeout: 120 } } },
      };
      queryClient.setQueryData(queryKeys.config(), seeded);
      const deps = {
        setTarget: fn<[string | null]>(),
        preseedSyncKey: fn<[string]>(),
        onDataChanged: fn<[]>(),
      };
      const { result } = renderHook(
        () => {
          const client = useQueryClient();
          const funnel = useConfigWriteFunnel({
            getCachedConfig: () =>
              client.getQueryData<Record<string, unknown>>(queryKeys.config()),
            onWriteCommitted: (saved) => commitWriteAnswer(client, saved),
            putConfig: mocks.updateConfig,
          });
          return useTargetSelection({
            target: null,
            columns: [],
            overrides: {},
            task: null,
            cv: INITIAL_CV_STATE,
            blocked: INITIAL_BLOCKED_STATE,
            dataPath: "/data/x.csv",
            setTarget: deps.setTarget,
            setTask: fn(),
            setCv: fn(),
            setBlocked: fn(),
            setColumns: fn(),
            setOverrides: fn(),
            setSyncSuppressed: fn(),
            preseedSyncKey: deps.preseedSyncKey,
            onDataChanged: deps.onDataChanged,
            onTaskChanged: fn(),
            writeFunnel: funnel,
          });
        },
        {
          wrapper: ({ children }: { children: ReactNode }) =>
            createElement(
              QueryClientProvider,
              { client: queryClient },
              children,
            ),
        },
      );

      await act(async () => {
        await result.current.handleTargetChange("a");
      });

      expect(mocks.updateConfig).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(0);
      expect(deps.setTarget).toHaveBeenCalledTimes(1);
      expect(deps.setTarget).toHaveBeenCalledWith("a");
      expect(deps.preseedSyncKey).toHaveBeenCalledTimes(1);
      expect(deps.onDataChanged).toHaveBeenCalledTimes(1);
      expect(queryClient.getQueryData(queryKeys.config())).toEqual(seeded);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      errorSpy.mockRestore();
    });
  });
});
