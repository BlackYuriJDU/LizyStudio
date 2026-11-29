import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/api/queryKeys";

/**
 * P-0124 (INV-W2): the config a 2xx config write answered with.
 *
 * `PUT /config` answers `{config, validation_errors}`, and `config` is the
 * stored view, equal to the next `GET /config` (INV-W1). Writers cache that
 * view and push it to history, never the body they sent.
 *
 * A malformed 2xx (`config` missing or not a plain object) yields `null`.
 * Each writer then keeps develop's behaviour (P-0124 change 2): the
 * funnel's commit leaves the cache alone, and `handleConfigChange` and the
 * no-funnel branches cache the body they sent. Unlike develop, a string or
 * array `config` is rejected rather than cached.
 */
export type AnsweredConfig = Record<string, unknown>;

/** Pure extraction: the answer's `config` when it is a plain object. */
export function answeredConfig(saved: unknown): AnsweredConfig | null {
  if (typeof saved !== "object" || saved === null) return null;
  const config = (saved as { config?: unknown }).config;
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    return null;
  }
  return config as AnsweredConfig;
}

/**
 * Extraction that reports a malformed answer once.
 *
 * Call it exactly once per write: the funnel's commit
 * (`commitWriteAnswer`) on the funnel path, the writer itself on a
 * no-funnel branch. A writer behind the funnel reads the same answer with
 * `answeredConfig`, which does not log, so one bad answer logs once.
 */
export function readWriteAnswer(
  saved: unknown,
  writer: string,
): AnsweredConfig | null {
  const config = answeredConfig(saved);
  if (config === null) {
    console.error(
      `${writer}: the config write answered without a config object; keeping the previous behaviour`,
      saved,
    );
  }
  return config;
}

/**
 * The production `onWriteCommitted` of the Workspace write funnel: cache the
 * answered view; on a malformed answer, leave the cache untouched.
 */
export function commitWriteAnswer(
  queryClient: QueryClient,
  saved: unknown,
): void {
  const config = readWriteAnswer(saved, "config write funnel");
  if (config !== null) {
    queryClient.setQueryData(queryKeys.config(), config);
  }
}

/**
 * P-0122 change 2: a full replace that carries no `tuning` key (a preset or
 * history entry saved from a view without Tune state) switches Tune state,
 * Re-tune included, off. The server keeps the overrides for a body with no
 * `tuning` key, so the key is added as `null`.
 */
export function withTuningOffIfAbsent(
  config: Record<string, unknown>,
): Record<string, unknown> {
  return "tuning" in config ? config : { ...config, tuning: null };
}
