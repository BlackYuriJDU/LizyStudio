/**
 * P-0124 change 2, through the real WorkspacePage wiring: CV sync
 * (useConfigSync) and target select (useTargetSelection) write behind the
 * Workspace's real funnel and its production `onWriteCommitted`, and
 * report a data change to WorkspacePage's `handleDataChanged`, which
 * invalidates the config query.
 *
 * DataPanel is replaced by a probe that runs the real hook with the
 * `onDataChanged` WorkspacePage passes and the funnel from its provider.
 * After a malformed 2xx the old cache must stay at commit, then be replaced
 * by the value the normal GET returns.
 */

import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { forwardRef, useImperativeHandle, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/api/queryKeys";
import { TooltipProvider } from "@/components/ui/tooltip";
import { INITIAL_BLOCKED_STATE } from "@/components/workspace/BlockedGroupKFoldEditor";
import { INITIAL_CV_STATE } from "@/components/workspace/cv-state";
import { useConfigSync } from "@/hooks/useConfigSync";
import { useConfigWriteFunnelOptional } from "@/hooks/useConfigWriteFunnelContext";
import { useTargetSelection } from "@/hooks/useTargetSelection";
import { WorkspacePage } from "./WorkspacePage";

const { server, probe } = vi.hoisted(() => ({
  server: {
    config: {} as Record<string, unknown>,
    answer: undefined as unknown,
    // Set once a PUT landed: later GETs wait on it (the refetch).
    gate: null as null | Promise<void>,
    openGate: () => {},
    gatedGets: 0,
    puts: 0,
  },
  probe: {
    mode: "sync" as "sync" | "target",
    setTarget: null as null | ((t: string) => void),
    pick: null as null | ((t: string) => Promise<void>),
    client: null as null | { getQueryData: (k: readonly unknown[]) => unknown },
  },
}));

vi.mock("@/api/workspace", () => ({
  fetchConfig: async () => {
    if (server.gate !== null) {
      server.gatedGets += 1;
      await server.gate;
    }
    return JSON.parse(JSON.stringify(server.config));
  },
  updateConfig: async (body: Record<string, unknown>) => {
    server.puts += 1;
    server.config = body;
    server.gate = new Promise<void>((resolve) => {
      server.openGate = resolve;
    });
    return server.answer;
  },
  fetchConfigDefaults: vi.fn().mockResolvedValue({
    config_version: 1,
    task: "binary",
    data: {},
    features: {},
    split: { method: "kfold", n_splits: 5 },
    model: { name: "lgbm", params: {} },
  }),
  fetchColumns: vi.fn().mockResolvedValue({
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
      },
    ],
  }),
  fetchUiSchema: vi.fn().mockResolvedValue({}),
  fetchWorkspaceStatus: vi.fn().mockResolvedValue({
    has_data: false,
    has_config: false,
    has_result: false,
    data_ref: null,
    current_job_id: null,
    files_root: "/home/rem",
  }),
  runFit: vi.fn(),
  runTune: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/components/ui/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResizablePanel: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResizableHandle: () => <div />,
}));

let dataPanelProps: Record<string, unknown> = {};

function SyncProbe({ onDataChanged }: { onDataChanged: () => void }) {
  const [target, setTarget] = useState<string | null>(null);
  probe.setTarget = setTarget;
  useConfigSync({
    dataPath: "/data/x.csv",
    target,
    task: "binary",
    overrides: {},
    cv: INITIAL_CV_STATE,
    blocked: INITIAL_BLOCKED_STATE,
    onDataChanged,
  });
  return null;
}

function TargetProbe({ onDataChanged }: { onDataChanged: () => void }) {
  const funnel = useConfigWriteFunnelOptional();
  const noop = () => {};
  const { handleTargetChange } = useTargetSelection({
    target: null,
    columns: [],
    overrides: {},
    task: null,
    cv: INITIAL_CV_STATE,
    blocked: INITIAL_BLOCKED_STATE,
    dataPath: "/data/x.csv",
    setTarget: noop,
    setTask: noop,
    setCv: noop,
    setBlocked: noop,
    setColumns: noop,
    setOverrides: noop,
    setSyncSuppressed: noop,
    preseedSyncKey: noop,
    onDataChanged,
    onTaskChanged: noop,
    writeFunnel: funnel,
  });
  probe.pick = handleTargetChange;
  return null;
}

vi.mock("@/components/workspace/DataPanel", () => ({
  DataPanel: forwardRef((props: Record<string, unknown>, ref) => {
    dataPanelProps = props;
    useImperativeHandle(ref, () => ({
      getSubmitConfig: async () => ({}),
      hydrateFromServer: async () => {},
    }));
    const onDataChanged = props.onDataChanged as () => void;
    return probe.mode === "sync" ? (
      <SyncProbe onDataChanged={onDataChanged} />
    ) : (
      <TargetProbe onDataChanged={onDataChanged} />
    );
  }),
}));

function ModelPanelProbe() {
  probe.client = useQueryClient();
  return <div>ModelPanel</div>;
}

vi.mock("@/components/workspace/ModelPanel", () => ({
  ModelPanel: () => <ModelPanelProbe />,
}));

vi.mock("@/components/workspace/ResultsPanel", () => ({
  ResultsPanel: () => <div>ResultsPanel</div>,
}));

function cached(): unknown {
  return probe.client?.getQueryData(queryKeys.config());
}

const OLD = {
  config_version: 1,
  task: "binary",
  data: { path: "/data/x.csv", target: "old" },
  features: {},
  training: {},
};

async function renderWithCache() {
  server.config = OLD;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter>
          <WorkspacePage />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  // Data loaded: the config query is enabled and caches GET.
  act(() => (dataPanelProps.onDataChanged as () => void)());
  await waitFor(() => expect(cached()).toEqual(OLD));
}

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  server.answer = undefined;
  server.gate = null;
  server.gatedGets = 0;
  server.puts = 0;
  dataPanelProps = {};
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  errorSpy.mockRestore();
  cleanup();
});

async function expectOldThenServed() {
  // The refetch started by handleDataChanged is held: at that point the
  // malformed answer has committed and the cache is still the old value.
  await waitFor(() => expect(server.gatedGets).toBeGreaterThanOrEqual(1));
  expect(server.puts).toBe(1);
  expect(cached()).toEqual(OLD);
  expect(errorSpy).toHaveBeenCalledTimes(1);

  // The normal GET then replaces it with what the server holds.
  const served = server.config;
  expect(served).not.toEqual(OLD);
  await act(async () => {
    server.openGate();
  });
  await waitFor(() => expect(cached()).toEqual(served));
}

describe.each([
  ["no config", { validation_errors: [] }],
  ["string config", { config: "x", validation_errors: [] }],
])("a malformed 2xx (%s) through WorkspacePage", (_l, bad) => {
  it("CV sync: the old cache stays at commit, then the refetch replaces it", async () => {
    probe.mode = "sync";
    await renderWithCache();
    server.answer = bad;

    act(() => probe.setTarget?.("y"));

    await expectOldThenServed();
  });

  it("target select: the old cache stays at commit, then the refetch replaces it", async () => {
    probe.mode = "target";
    await renderWithCache();
    server.answer = bad;

    await act(async () => {
      await probe.pick?.("a");
    });

    await expectOldThenServed();
  });
});
