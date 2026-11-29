import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getErrorMessage } from "@/api/errors";
import type { ColumnInfo, UiSchema } from "@/api/types";
import { fetchColumns, fetchConfigDefaults } from "@/api/workspace";
import type { BlockedGroupKFoldState } from "@/components/workspace/BlockedGroupKFoldEditor";
import {
  type CvState,
  getEffectiveCvStrategy,
  resetCvState,
} from "@/components/workspace/cv-state";
import { evalMetricMap } from "@/components/workspace/metric-options";
import { readWriteAnswer } from "./configWriteAnswer";
import { surfaceWriteFailure } from "./surfaceWriteFailure";
import type { ConfigWriteFunnel } from "./useConfigWriteFunnel";
import { isWritePending } from "./useConfigWritePending";
import {
  buildMergedConfig,
  buildOverridesFromColumns,
  buildSyncKey,
  type ColumnOverride,
  type TaskType,
} from "./useDataPanel.types";

/**
 * B-5 (H-0077): the target-selection mutation extracted from
 * {@link useDataPanel} so the top-level orchestration hook stays lean.
 *
 * The function mutates four React state cells (target, task, columns,
 * cv) plus two sibling-hook registries (column overrides, config sync).
 * All of those are threaded in as params so this hook holds no state of
 * its own — it is just the combined side-effect chain of "user picked a
 * new target column".
 */
interface UseTargetSelectionParams {
  /** Current target, columns and overrides: restored when the server
   * refuses the target-select write (P-0110). */
  target: string | null;
  columns: ColumnInfo[];
  overrides: Record<string, ColumnOverride>;
  task: TaskType | null;
  cv: CvState;
  blocked: BlockedGroupKFoldState;
  dataPath: string;
  uiSchema?: UiSchema;
  setTarget: (value: string | null) => void;
  setTask: (task: TaskType | null) => void;
  setCv: (cv: CvState) => void;
  setBlocked: (blocked: BlockedGroupKFoldState) => void;
  setColumns: (columns: ColumnInfo[]) => void;
  setOverrides: (overrides: Record<string, ColumnOverride>) => void;
  setSyncSuppressed: (flag: boolean) => void;
  preseedSyncKey: (key: string) => void;
  onDataChanged: () => void;
  onTaskChanged?: (task: string | null) => void;
  /**
   * P-0092 Q-1 Phase 3: write funnel injected by `useDataPanel`. When
   * provided, the merged-config PUT goes through `enqueueWrite` so the
   * target-select operation serialises behind any in-flight cv-change
   * or auto-reset writers. When `null` (test paths that render the
   * hook without a Provider), falls back to the legacy direct
   * `updateConfig` + `setQueryData` pair via `legacyUpdateConfig`.
   */
  writeFunnel?: ConfigWriteFunnel | null;
  /**
   * Legacy code path used only when `writeFunnel` is not supplied.
   * Tests inject a stubbed pair to assert the merged config that
   * would have been PUT.
   */
  legacyUpdateConfig?: {
    putConfig: (body: Record<string, unknown>) => Promise<unknown>;
    setQueryData: (config: Record<string, unknown>) => void;
  };
}

export function useTargetSelection({
  target,
  columns,
  overrides,
  task,
  cv,
  blocked,
  dataPath,
  uiSchema,
  setTarget,
  setTask,
  setCv,
  setBlocked,
  setColumns,
  setOverrides,
  setSyncSuppressed,
  preseedSyncKey,
  onDataChanged,
  onTaskChanged,
  writeFunnel,
  legacyUpdateConfig,
}: UseTargetSelectionParams) {
  // Owner ruling (PR #781 round 2): one target change at a time, and none
  // while another config write is pending. A change reads the current
  // selection, writes once, then rolls back or commits on that write's
  // result; a second change or another writer in between would make the
  // rollback overwrite it. `selecting` covers the whole change, including
  // the column / defaults fetches before its write is enqueued, which the
  // funnel's own pending flag does not.
  const inFlightRef = useRef(false);
  const [selecting, setSelecting] = useState(false);
  // Issue #783: the pick in progress. Its lifetime belongs to the funnel
  // instance (the Workspace), not to this panel: the mobile layout unmounts
  // the Data panel on a tab switch and the pick must still land. The pick is
  // cancelled when the funnel is disposed (its fetches abort, it never
  // enqueues, its hold is released) or when the funnel instance is replaced
  // under a mounted caller. The funnel object itself is rebuilt on most
  // renders, so identity is the stable `lifetime` signal.
  const lifetime = writeFunnel?.lifetime?.();
  const lifetimeRef = useRef(lifetime);
  lifetimeRef.current = lifetime;
  const pickRef = useRef<{
    controller: AbortController;
    release: (() => void) | undefined;
    lifetime: AbortSignal | undefined;
  } | null>(null);
  useEffect(() => {
    const pick = pickRef.current;
    if (!pick || pick.lifetime === lifetime) return;
    pick.controller.abort();
    pick.release?.();
    pickRef.current = null;
  }, [lifetime]);

  const handleTargetChange = useCallback(
    async (value: string) => {
      if (inFlightRef.current || isWritePending(writeFunnel)) return;
      inFlightRef.current = true;
      setSelecting(true);
      // Issue #783: keep preset load and undo / redo refused from the pick
      // until the write committed or failed, including the fetches that
      // run before the write is queued.
      const pick = {
        controller: new AbortController(),
        release: writeFunnel?.holdPending?.(),
        lifetime: writeFunnel?.lifetime?.(),
      };
      pickRef.current = pick;
      const isCurrent = () =>
        pickRef.current === pick &&
        !pick.controller.signal.aborted &&
        lifetimeRef.current === pick.lifetime;
      // Funnel disposed (Workspace unmounted): cancel the pick.
      const onDispose = () => pick.controller.abort();
      if (pick.lifetime?.aborted) onDispose();
      pick.lifetime?.addEventListener("abort", onDispose, { once: true });
      // The selection the server holds before this change, restored when
      // the server refuses the target-select write (P-0110). The restored
      // selection's sync key is recorded too: the sync effect had already
      // recorded the optimistic key while suppressed, so without this the
      // restored state would read as a new change and send a cv-change PUT
      // once suppression ends.
      const restorePrior = () => {
        setTarget(target);
        setColumns(columns);
        setOverrides(overrides);
        setTask(task);
        onTaskChanged?.(task);
        setCv(cv);
        setBlocked(blocked);
        preseedSyncKey(buildSyncKey(target, task, overrides, cv, blocked));
      };
      // A pick cancelled by teardown or funnel replacement shows the prior
      // selection again, like a refused write does.
      const cancelPick = () => restorePrior();
      setSyncSuppressed(true);
      setTarget(value);
      try {
        const cols = await fetchColumns(value, pick.controller.signal);
        if (!isCurrent()) return cancelPick();
        setColumns(cols.columns);

        let detectedTask: TaskType | null = task;
        let detectedStrategy = cv.strategy;
        let nextCv = cv;
        let nextBlocked = blocked;
        if (cols.suggested_task) {
          const t = cols.suggested_task as TaskType;
          detectedTask = t;
          setTask(t);
          onTaskChanged?.(t);
          detectedStrategy = getEffectiveCvStrategy(t, uiSchema);
          nextCv = resetCvState(detectedStrategy);
          setCv(nextCv);
          // P-0116 child 3b: regression has no Stratify control, so reset
          // a stale choice to "auto" (the only value the backend accepts).
          if (t === "regression" && blocked.stratify !== "auto") {
            nextBlocked = { ...blocked, stratify: "auto" };
            setBlocked(nextBlocked);
          }
        }

        const newOverrides = buildOverridesFromColumns(cols.columns);
        setOverrides(newOverrides);

        if (detectedTask) {
          const defaults = await fetchConfigDefaults(
            detectedTask,
            value,
            pick.controller.signal,
          );
          if (!isCurrent()) return cancelPick();
          // Issue #529: seed `evaluation.metrics` from the UiSchema's
          // task-keyed eval registry. Without this the merged-config PUT
          // ships `evaluation.metrics: []`, which lets MetricsChips'
          // task-change useEffect race the target-select PUT and emit a
          // partial-body PUT that the backend rejects (422 since P-0110).
          const evaluationMetrics = evalMetricMap(uiSchema)[detectedTask] ?? [];
          const merged = buildMergedConfig({
            defaults,
            task: detectedTask,
            strategy: detectedStrategy,
            // Use nextCv.folds (post-reset) so the merged split config
            // matches the cv state the sync effect will observe next;
            // otherwise the pre-reset cv.folds could leak into the PUT
            // while preseedSyncKey uses nextCv.
            folds: nextCv.folds,
            dataPath,
            target: value,
            overrides: newOverrides,
            evaluationMetrics,
          });
          // P-0092 Phase 3: route the merged-config PUT through the
          // write funnel when one is wired. The funnel's
          // `onWriteCommitted` writes the saved snapshot to the
          // React Query cache, so the legacy `setQueryData` is no
          // longer needed in that path. Test paths that mount the
          // hook without a Provider keep using `legacyUpdateConfig`
          // — the seam exists for the exact reason the funnel does:
          // we want to migrate this writer without breaking unit
          // tests that drive it directly.
          if (writeFunnel) {
            const result = await writeFunnel.enqueueWrite({
              kind: "replace",
              config: merged,
              reason: "target-select",
            });
            if (!isCurrent()) return cancelPick();
            if (!result.ok) {
              // P-0110: the server refused the write (422 / 409 / network)
              // and still holds its previous config. Say why, put the
              // controls back on the selection the server holds, and
              // neither preseed the sync key nor report a data change:
              // the rolled-back state matches the pre-change sync key, so
              // useConfigSync has nothing to resync. An aborted write
              // means the caller tore down; leave its state alone.
              surfaceWriteFailure(result);
              if (result.error !== "aborted") restorePrior();
              return;
            }
          } else if (legacyUpdateConfig) {
            const saved = await legacyUpdateConfig.putConfig(merged);
            // P-0124 (INV-W2): cache the answered stored view; a malformed
            // answer keeps develop's behaviour and caches the sent body.
            legacyUpdateConfig.setQueryData(
              readWriteAnswer(saved, "useTargetSelection") ?? merged,
            );
          } else {
            // No writer wired — surface clearly instead of silently
            // dropping the user's target pick.
            throw new Error(
              "useTargetSelection: neither writeFunnel nor legacyUpdateConfig was provided",
            );
          }
          preseedSyncKey(
            buildSyncKey(
              value,
              detectedTask,
              newOverrides,
              nextCv,
              nextBlocked,
            ),
          );
          onDataChanged();
        }
      } catch (err) {
        // A cancelled pick (unmount, new funnel) aborts its own fetches.
        if (!isCurrent()) return cancelPick();
        toast.error(`Column detection failed: ${getErrorMessage(err)}`);
      } finally {
        pick.release?.();
        pick.lifetime?.removeEventListener("abort", onDispose);
        if (pickRef.current === pick) pickRef.current = null;
        inFlightRef.current = false;
        setSelecting(false);
        setSyncSuppressed(false);
        // Radix Select returns focus to the trigger on close via
        // `onCloseAutoFocus`, which runs AFTER our finally block. Defer
        // the blur to the next animation frame so it fires after Radix
        // has restored focus, otherwise `:focus-visible` matches and the
        // 3px focus ring combined with the 1px border reads as a doubled
        // outline. Keyboard users regain the ring on subsequent Tab.
        requestAnimationFrame(() => {
          (document.activeElement as HTMLElement | null)?.blur();
        });
      }
    },
    [
      target,
      columns,
      overrides,
      task,
      cv,
      blocked,
      dataPath,
      uiSchema,
      onDataChanged,
      onTaskChanged,
      setTarget,
      setTask,
      setCv,
      setBlocked,
      setColumns,
      setOverrides,
      setSyncSuppressed,
      preseedSyncKey,
      writeFunnel,
      legacyUpdateConfig,
    ],
  );

  return { handleTargetChange, selecting };
}
