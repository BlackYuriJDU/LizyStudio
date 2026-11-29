import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/api/queryKeys";
import {
  answeredConfig,
  commitWriteAnswer,
  readWriteAnswer,
  withTuningOffIfAbsent,
} from "./configWriteAnswer";

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
});

const MALFORMED: [string, unknown][] = [
  ["undefined answer", undefined],
  ["no config", { validation_errors: [] }],
  ["null config", { config: null }],
  ["false config", { config: false }],
  ["string config", { config: "x" }],
  ["array config", { config: [1] }],
  ["number config", { config: 3 }],
];

describe("answeredConfig / readWriteAnswer (P-0124)", () => {
  it("returns the answered object", () => {
    const config = { task: "binary" };
    expect(answeredConfig({ config, validation_errors: [] })).toBe(config);
    expect(readWriteAnswer({ config }, "w")).toBe(config);
    expect(errorSpy).toHaveBeenCalledTimes(0);
  });

  it.each(MALFORMED)(
    "rejects a %s; only readWriteAnswer logs, once",
    (_l, saved) => {
      expect(answeredConfig(saved)).toBeNull();
      expect(errorSpy).toHaveBeenCalledTimes(0);
      expect(readWriteAnswer(saved, "w")).toBeNull();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    },
  );
});

describe("commitWriteAnswer, the production onWriteCommitted (P-0124)", () => {
  it("caches the answered view", () => {
    const qc = new QueryClient();
    commitWriteAnswer(qc, { config: { a: 1 }, validation_errors: [] });
    expect(qc.getQueryData(queryKeys.config())).toEqual({ a: 1 });
  });

  it.each(MALFORMED)(
    "leaves the cache untouched on a %s and logs once",
    (_l, saved) => {
      const qc = new QueryClient();
      qc.setQueryData(queryKeys.config(), { before: true });
      commitWriteAnswer(qc, saved);
      expect(qc.getQueryData(queryKeys.config())).toEqual({ before: true });
      expect(errorSpy).toHaveBeenCalledTimes(1);
    },
  );
});

describe("withTuningOffIfAbsent (P-0122 change 2)", () => {
  it("adds tuning: null only when the key is absent", () => {
    expect(withTuningOffIfAbsent({ a: 1 })).toEqual({ a: 1, tuning: null });
    const on = { a: 1, tuning: { re_tune: { n_rounds: 3 } } };
    expect(withTuningOffIfAbsent(on)).toBe(on);
    const off = { a: 1, tuning: null };
    expect(withTuningOffIfAbsent(off)).toBe(off);
  });
});
