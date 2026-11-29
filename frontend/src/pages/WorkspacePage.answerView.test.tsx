/**
 * P-0124 / P-0122: the production Apply to Fit handler of WorkspacePage,
 * behind the Workspace's real write funnel and its production
 * `onWriteCommitted`.
 *
 * ModelPanel is replaced by a probe that runs the real `useModelPanelData`
 * (reading the funnel from the Workspace provider), so a Tune-tab edit is
 * built from the cache exactly as the Tune tab builds it. A small in-memory
 * server stands in for the backend: PUT stores the body, keeping the stored
 * `tuning` when the body has no `tuning` key (the P-0122 rule), and
 * `fetchConfig` (GET) returns what is stored.
 */

import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { forwardRef, useImperativeHandle } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/api/queryKeys";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useModelPanelData } from "@/hooks/useModelPanelData";
import { WorkspacePage } from "./WorkspacePage";

type Config = Record<string, unknown>;

const { server, mockToast, probe } = vi.hoisted(() => ({
  server: {
    config: {} as Record<string, unknown>,
    // Answers to hand out in order; `undefined` answers the stored view.
    answers: [] as unknown[],
    puts: [] as Record<string, unknown>[],
  },
  mockToast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
  probe: {
    panel: null as null | {
      handleConfigChange: (c: Record<string, unknown>) => Promise<boolean>;
      config: unknown;
    },
    client: null as null | { getQueryData: (k: readonly unknown[]) => unknown },
  },
}));

vi.mock("@/api/workspace", () => ({
  fetchConfig: async () => JSON.parse(JSON.stringify(server.config)),
  updateConfig: async (body: Record<string, unknown>) => {
    server.puts.push(body);
    const prev = server.config;
    server.config =
      "tuning" in body || prev.tuning === undefined
        ? body
        : { ...body, tuning: prev.tuning };
    const next = server.answers.shift();
    return next === undefined
      ? {
          config: JSON.parse(JSON.stringify(server.config)),
          validation_errors: [],
        }
      : next;
  },
  fetchUiSchema: vi.fn().mockResolvedValue({}),
  fetchConfigSchema: vi.fn().mockResolvedValue({ type: "object" }),
  fetchBackends: vi.fn().mockResolvedValue([{ name: "lizyml", version: "0" }]),
  fetchColumns: vi.fn().mockResolvedValue({ columns: [] }),
  fetchWorkspaceStatus: vi.fn().mockResolvedValue({
    has_data: false,
    has_config: false,
    has_result: false,
    data_ref: null,
    current_job_id: null,
    files_root: "/home/rem",
  }),
  validateConfig: vi.fn().mockResolvedValue({ errors: [] }),
  uploadConfig: vi.fn(),
  getConfigDownloadUrl: vi.fn().mockReturnValue("/api/config/download"),
  runFit: vi.fn(),
  runTune: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: mockToast }));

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
let modelPanelProps: Record<string, unknown> = {};
let resultsPanelProps: Record<string, unknown> = {};

vi.mock("@/components/workspace/DataPanel", () => ({
  DataPanel: forwardRef((props: Record<string, unknown>, ref) => {
    dataPanelProps = props;
    useImperativeHandle(ref, () => ({
      getSubmitConfig: async () => ({}),
      hydrateFromServer: async () => {},
    }));
    return <div>DataPanel</div>;
  }),
}));

function ModelPanelProbe(props: Record<string, unknown>) {
  modelPanelProps = props;
  const panel = useModelPanelData({
    hasData: props.hasData === true,
    running: false,
  });
  probe.panel = panel;
  probe.client = useQueryClient();
  return <div>ModelPanel</div>;
}

vi.mock("@/components/workspace/ModelPanel", () => ({
  ModelPanel: (props: Record<string, unknown>) => (
    <ModelPanelProbe {...props} />
  ),
}));

vi.mock("@/components/workspace/ResultsPanel", () => ({
  ResultsPanel: (props: Record<string, unknown>) => {
    resultsPanelProps = props;
    return <div>ResultsPanel</div>;
  },
}));

function cached(): Config | undefined {
  return probe.client?.getQueryData(queryKeys.config()) as Config | undefined;
}

async function renderWithData(initial: Config) {
  server.config = initial;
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
  act(() => (dataPanelProps.onDataChanged as () => void)());
  await waitFor(() => expect(cached()).toEqual(initial));
}

async function applyToFit(body: Config) {
  const onApplyToFit = resultsPanelProps.onApplyToFit as (
    c: Config,
  ) => Promise<void>;
  await act(async () => onApplyToFit(body));
}

const BASE = { task: "binary", model: { name: "lgbm", params: {} } };
const APPLY_BODY = {
  task: "binary",
  model: { name: "lgbm", params: { lr: 0.1 } },
};

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  server.answers = [];
  server.puts = [];
  dataPanelProps = {};
  modelPanelProps = {};
  resultsPanelProps = {};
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

describe("Apply to Fit (WorkspacePage handler, real funnel)", () => {
  it("answered with the view: the live cache keeps Re-tune and the next Tune edit carries it (P-0122)", async () => {
    const tuning = {
      optuna: { params: { n_trials: 2 } },
      re_tune: { n_rounds: 3 },
    };
    await renderWithData({ ...BASE, tuning });

    await applyToFit(APPLY_BODY);

    expect(server.puts).toHaveLength(1);
    expect("tuning" in server.puts[0]).toBe(false);
    expect(mockToast.success).toHaveBeenCalledTimes(1);
    // Right after the commit, before any refetch: the cache is the answer.
    expect((cached() as { tuning: Config }).tuning.re_tune).toEqual({
      n_rounds: 3,
    });
    expect(cached()).toEqual(server.config);

    // The Tune tab builds its edit from the cached config.
    const fromCache = cached() as Config;
    await act(async () => {
      await probe.panel?.handleConfigChange({
        ...fromCache,
        tuning: {
          ...(fromCache.tuning as Config),
          optuna: { params: { n_trials: 5 } },
        },
      });
    });
    expect(server.puts).toHaveLength(2);
    expect((server.puts[1].tuning as Config).re_tune).toEqual({ n_rounds: 3 });
    expect(errorSpy).toHaveBeenCalledTimes(0);
  });

  it.each([
    ["no config", { validation_errors: [] }],
    ["string config", { config: "x", validation_errors: [] }],
  ])(
    "a malformed 2xx (%s): success, the cached timeout stays, and GET keeps it after the next Tune edit (P-0124 change 2)",
    async (_l, bad) => {
      const before = {
        ...BASE,
        tuning: { optuna: { params: { timeout: 120 } } },
      };
      await renderWithData(before);
      server.answers = [bad];

      await applyToFit(APPLY_BODY);

      expect(server.puts).toHaveLength(1);
      expect(mockToast.success).toHaveBeenCalledTimes(1);
      expect(mockToast.success).toHaveBeenCalledWith(
        "Best params applied to Fit tab. Click Fit to run.",
      );
      expect(mockToast.error).toHaveBeenCalledTimes(0);
      await waitFor(() => expect(modelPanelProps.activeTab).toBe("fit"));
      expect(cached()).toEqual(before);
      expect(errorSpy).toHaveBeenCalledTimes(1);

      // Number of trials edit on the Tune tab, built from the cache.
      const fromCache = cached() as Config;
      const params = (fromCache.tuning as { optuna: { params: Config } }).optuna
        .params;
      await act(async () => {
        await probe.panel?.handleConfigChange({
          ...fromCache,
          tuning: { optuna: { params: { ...params, n_trials: 10 } } },
        });
      });
      expect(server.puts).toHaveLength(2);
      const served = await (await import("@/api/workspace")).fetchConfig();
      expect(served.tuning).toEqual({
        optuna: { params: { timeout: 120, n_trials: 10 } },
      });
    },
  );
});
