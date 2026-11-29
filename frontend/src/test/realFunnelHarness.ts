import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode, useMemo } from "react";
import { expect, vi } from "vitest";
import { queryKeys } from "@/api/queryKeys";
import { commitWriteAnswer } from "@/hooks/configWriteAnswer";
import {
  type ConfigWriteFunnel,
  useConfigWriteFunnel,
  type WriteOp,
} from "@/hooks/useConfigWriteFunnel";
import { useModelPanelData } from "@/hooks/useModelPanelData";

/**
 * P-0124: mount `useModelPanelData` behind the real write funnel wired the
 * way `WorkspacePage` wires it — `getCachedConfig` reads the config query
 * and `onWriteCommitted` is the production `commitWriteAnswer`. The fake
 * funnel (`fakeFunnel.ts`) never calls `onWriteCommitted`, so tests of the
 * cache on the funnel path use this harness.
 *
 * The calling test file mocks `@/api/workspace` (the config query's
 * `fetchConfig`); `putConfig` is the funnel's network call.
 */
export async function renderWithRealFunnel(
  putConfig: (body: Record<string, unknown>) => Promise<unknown>,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 60_000 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  // Every op the panel hands to the funnel, recorded at enqueue time; the
  // calls pass through to the real funnel unchanged.
  const enqueue = vi.fn<(op: WriteOp) => void>();
  const { result } = renderHook(
    () => {
      const client = useQueryClient();
      const real = useConfigWriteFunnel({
        getCachedConfig: () =>
          client.getQueryData<Record<string, unknown>>(queryKeys.config()),
        onWriteCommitted: (saved) => commitWriteAnswer(client, saved),
        putConfig,
      });
      const funnel = useMemo<ConfigWriteFunnel>(
        () => ({
          ...real,
          enqueueWrite: (op) => {
            enqueue(op);
            return real.enqueueWrite(op);
          },
        }),
        [real],
      );
      const panel = useModelPanelData({
        hasData: true,
        running: false,
        writeFunnel: funnel,
      });
      return { funnel, panel };
    },
    { wrapper },
  );
  await waitFor(() => expect(result.current.panel.config).toBeDefined());
  return { result, queryClient, enqueue };
}
