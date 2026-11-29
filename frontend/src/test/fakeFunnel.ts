import { act } from "@testing-library/react";
import { vi } from "vitest";
import type {
  ConfigWriteFunnel,
  WriteOp,
  WriteResult,
} from "@/hooks/useConfigWriteFunnel";

/**
 * A config write funnel whose busy state the test drives (P-0110 round 2).
 *
 * `setBusy(true)` stands for "another write is queued or in flight": it
 * flips `isFlushing()` and notifies `subscribe` listeners, so components
 * reading `useConfigWritePending` re-render disabled. Every
 * `enqueueWrite` is recorded, so a test can count the PUTs a handler
 * sent while it should have been a no-op.
 */
export function createControllableFunnel(
  // P-0124: writers read the answered view from `saved.config`. The default
  // stands for a server whose view equals the replace body. This fake never
  // calls `onWriteCommitted`, so tests of the cache use the real funnel.
  respond: (op: WriteOp) => WriteResult | Promise<WriteResult> = (op) => ({
    ok: true,
    saved: {
      config: op.kind === "replace" ? op.config : {},
      validation_errors: [],
    },
  }),
) {
  let busy = false;
  let held = false;
  const listeners = new Set<() => void>();
  const enqueueWrite = vi.fn(async (op: WriteOp) => respond(op));
  const funnel: ConfigWriteFunnel = {
    enqueueWrite,
    isFlushing: () => busy,
    isHeld: () => held,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const setBusy = (next: boolean) => {
    act(() => {
      busy = next;
      for (const listener of listeners) listener();
    });
  };
  // Issue #783: stands for "a target change is in progress before its write
  // is queued", the funnel's own `holdPending` window.
  const setHeld = (next: boolean) => {
    act(() => {
      held = next;
      for (const listener of listeners) listener();
    });
  };
  return { funnel, enqueueWrite, setBusy, setHeld };
}
