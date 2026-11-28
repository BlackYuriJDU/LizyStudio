import { act, render } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { useConfigWriteFunnel, type WriteOp } from "./useConfigWriteFunnel";

/**
 * Issue #783: the funnel refuses writes enqueued after it was torn down.
 * StrictMode's simulated unmount / remount must not make that flag refuse
 * the replayed effect of a descendant.
 */
describe("StrictMode replay (Issue #783)", () => {
  it("does not refuse a descendant's replayed enqueue during the remount", async () => {
    const putConfig = vi.fn().mockResolvedValue({ config: {} });
    const results: unknown[] = [];
    function Child({
      enqueue,
    }: {
      enqueue: (op: WriteOp) => Promise<unknown>;
    }) {
      useEffect(() => {
        void enqueue({
          kind: "replace",
          config: { task: "binary" },
          reason: "target-select",
        }).then((r) => results.push(r));
      }, [enqueue]);
      return null;
    }
    function Parent() {
      const funnel = useConfigWriteFunnel({
        getCachedConfig: () => undefined,
        putConfig,
      });
      return <Child enqueue={funnel.enqueueWrite} />;
    }
    render(
      <StrictMode>
        <Parent />
      </StrictMode>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    // The replayed enqueue (the last one) reached the network.
    expect(results.at(-1)).toMatchObject({ ok: true });
    expect(putConfig.mock.calls.length).toBeGreaterThanOrEqual(1);
  });
});
