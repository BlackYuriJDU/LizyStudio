import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useConfigHistory } from "./useConfigHistory";

describe("useConfigHistory", () => {
  it("starts with canUndo=false and canRedo=false", () => {
    const { result } = renderHook(() => useConfigHistory());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it("push enables undo after second config", () => {
    const { result } = renderHook(() => useConfigHistory());

    act(() => result.current.push({ a: 1 }));
    expect(result.current.canUndo).toBe(false);

    act(() => result.current.push({ a: 2 }));
    expect(result.current.canUndo).toBe(true);
  });

  it("undo returns previous config", () => {
    const { result } = renderHook(() => useConfigHistory());

    act(() => result.current.push({ v: 1 }));
    act(() => result.current.push({ v: 2 }));
    act(() => result.current.push({ v: 3 }));

    let prev: Record<string, unknown> | null = null;
    act(() => {
      prev = result.current.undo();
    });
    expect(prev).toEqual({ v: 2 });
    expect(result.current.canRedo).toBe(true);
  });

  it("redo returns next config", () => {
    const { result } = renderHook(() => useConfigHistory());

    act(() => result.current.push({ v: 1 }));
    act(() => result.current.push({ v: 2 }));
    act(() => result.current.undo());

    let next: Record<string, unknown> | null = null;
    act(() => {
      next = result.current.redo();
    });
    expect(next).toEqual({ v: 2 });
    expect(result.current.canRedo).toBe(false);
  });

  it("push after undo clears redo stack", () => {
    const { result } = renderHook(() => useConfigHistory());

    act(() => result.current.push({ v: 1 }));
    act(() => result.current.push({ v: 2 }));
    act(() => result.current.undo());
    act(() => result.current.push({ v: 3 }));

    expect(result.current.canRedo).toBe(false);
  });

  it("ignores duplicate pushes", () => {
    const { result } = renderHook(() => useConfigHistory());

    act(() => result.current.push({ v: 1 }));
    act(() => result.current.push({ v: 1 }));

    expect(result.current.canUndo).toBe(false);
  });

  it("undo returns null when history is empty", () => {
    const { result } = renderHook(() => useConfigHistory());

    let prev: Record<string, unknown> | null = null;
    act(() => {
      prev = result.current.undo();
    });
    expect(prev).toBeNull();
  });

  it("redo returns null when future is empty", () => {
    const { result } = renderHook(() => useConfigHistory());

    let next: Record<string, unknown> | null = null;
    act(() => {
      next = result.current.redo();
    });
    expect(next).toBeNull();
  });

  // P-0110: undo/redo send a PUT first; the cursor must not move before
  // the backend accepts it, so callers read the target with peek* and
  // commit with undo()/redo() only on success.
  it("peekUndo / peekRedo return the target without moving the cursor", () => {
    const { result } = renderHook(() => useConfigHistory());
    act(() => {
      result.current.push({ v: 1 });
      result.current.push({ v: 2 });
    });

    expect(result.current.peekUndo()).toEqual({ v: 1 });
    expect(result.current.peekUndo()).toEqual({ v: 1 });
    expect(result.current.peekRedo()).toBeNull();
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);

    act(() => {
      result.current.undo();
    });
    expect(result.current.peekRedo()).toEqual({ v: 2 });
    expect(result.current.peekUndo()).toBeNull();
    expect(result.current.canRedo).toBe(true);
  });

  it("peekUndo returns null on an empty history", () => {
    const { result } = renderHook(() => useConfigHistory());
    expect(result.current.peekUndo()).toBeNull();
    expect(result.current.peekRedo()).toBeNull();
  });

  // P-0124: undo / redo rewrite the cursor entry with the answered view.
  it("replaceCurrent rewrites only the cursor entry and keeps redo", () => {
    const { result } = renderHook(() => useConfigHistory());
    act(() => result.current.push({ a: 1 }));
    act(() => result.current.push({ a: 2 }));
    act(() => result.current.push({ a: 3 }));
    act(() => {
      result.current.undo();
    });
    act(() => result.current.replaceCurrent({ a: 2, view: true }));

    expect(result.current.peekCurrent()).toEqual({ a: 2, view: true });
    expect(result.current.peekUndo()).toEqual({ a: 1 });
    expect(result.current.peekRedo()).toEqual({ a: 3 });
    expect(result.current.canRedo).toBe(true);
    let redone: Record<string, unknown> | null = null;
    act(() => {
      redone = result.current.redo();
    });
    expect(redone).toEqual({ a: 3 });
    expect(result.current.peekUndo()).toEqual({ a: 2, view: true });
  });

  it("replaceCurrent is a no-op on an empty history", () => {
    const { result } = renderHook(() => useConfigHistory());
    act(() => result.current.replaceCurrent({ a: 1 }));
    expect(result.current.peekCurrent()).toBeNull();
    expect(result.current.canUndo).toBe(false);
  });
});
