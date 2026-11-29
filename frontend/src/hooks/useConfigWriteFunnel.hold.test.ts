import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useConfigWriteFunnel } from "./useConfigWriteFunnel";

/**
 * Issue #783: `holdPending` lets a writer that has not queued its write
 * yet (target select, while it fetches columns and defaults) keep undo /
 * redo / preset load disabled. A hold is not a flush.
 */
function renderFunnel() {
  return renderHook(() =>
    useConfigWriteFunnel({
      getCachedConfig: () => undefined,
      putConfig: vi.fn(),
    }),
  );
}

describe("lifetime (Issue #783)", () => {
  it("is one signal across renders and aborts when the owner unmounts", () => {
    const { result, rerender, unmount } = renderFunnel();
    const first = result.current.lifetime?.();
    expect(first?.aborted).toBe(false);
    rerender();
    expect(result.current.lifetime?.()).toBe(first);
    unmount();
    expect(first?.aborted).toBe(true);
  });
});

describe("a torn-down funnel (Issue #783)", () => {
  it("refuses a write enqueued after unmount without a network call", async () => {
    const putConfig = vi.fn();
    const { result, unmount } = renderHook(() =>
      useConfigWriteFunnel({ getCachedConfig: () => undefined, putConfig }),
    );
    const { enqueueWrite } = result.current;
    unmount();
    const out = await enqueueWrite({
      kind: "replace",
      config: { task: "binary" },
      reason: "target-select",
    });
    expect(out).toEqual({ ok: false, error: "aborted" });
    expect(putConfig).toHaveBeenCalledTimes(0);
  });
});

describe("holdPending (Issue #783)", () => {
  it("is held between holdPending() and its release, and notifies listeners", () => {
    const { result } = renderFunnel();
    const listener = vi.fn();
    result.current.subscribe?.(listener);
    expect(result.current.isHeld?.()).toBe(false);

    let release: () => void = () => {};
    act(() => {
      release = result.current.holdPending?.() ?? (() => {});
    });
    expect(result.current.isHeld?.()).toBe(true);
    // Holding is not a flush: isFlushing keeps its meaning for other readers.
    expect(result.current.isFlushing()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    act(() => release());
    expect(result.current.isHeld?.()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    // Releasing the same hold twice is a no-op.
    act(() => release());
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("stays held until every hold is released", () => {
    const { result } = renderFunnel();
    let a: () => void = () => {};
    let b: () => void = () => {};
    act(() => {
      a = result.current.holdPending?.() ?? (() => {});
      b = result.current.holdPending?.() ?? (() => {});
    });
    act(() => a());
    expect(result.current.isHeld?.()).toBe(true);
    act(() => b());
    expect(result.current.isHeld?.()).toBe(false);
  });
});
