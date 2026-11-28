import type {
  APIRequestContext,
  Locator,
  Page,
  TestInfo,
} from "@playwright/test";
import { expect } from "@playwright/test";
import * as fs from "node:fs";
import { API } from "./api";
import { seedUiWorkspace } from "./workspace-ui";

/** Shared setup for the Issue #783 regression specs. */

export const CSV_PATH = "/tmp/e2e_regression_783.csv";

export function writeCsv(): void {
  const rows = ["id,age,income,target"];
  for (let i = 0; i < 100; i += 1) {
    rows.push(`${i},${20 + (i % 50)},${(i * 7) % 13},${i % 2}`);
  }
  fs.writeFileSync(CSV_PATH, rows.join("\n"));
}

export async function getConfig(
  request: APIRequestContext,
): Promise<Record<string, any>> {
  const res = await request.get(`${API}/workspace/config`);
  expect(res.status()).toBe(200);
  return (await res.json()) as Record<string, any>;
}

export function metricNames(cfg: Record<string, any>): string[] {
  const m = (cfg.evaluation?.metrics ?? []) as unknown[];
  return m.map((e) =>
    typeof e === "string" ? e : String((e as any)?.name ?? ""),
  );
}

/** Click without actionability waits: a disabled control stays inert. */
export async function fastClick(loc: Locator, timeout = 1500): Promise<boolean> {
  try {
    await loc.click({ force: true, timeout });
    return true;
  } catch {
    return false;
  }
}

export function chip(page: Page, name: string): Locator {
  return page
    .getByRole("region", { name: "Evaluation" })
    .getByRole("button", { name, exact: true });
}

/** Wait until the server config is unchanged across a window. */
export async function quiesce(
  page: Page,
  request: APIRequestContext,
  ms = 600,
): Promise<void> {
  let last = "";
  let stableSince = Date.now();
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const cur = JSON.stringify(await getConfig(request));
    if (cur !== last) {
      last = cur;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= ms) return;
    await page.waitForTimeout(60);
  }
}

export async function seed(
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
): Promise<void> {
  writeCsv();
  await request.post(`${API}/workspace/reset`);
  await seedUiWorkspace(page, testInfo, {
    csvPath: CSV_PATH,
    target: "target",
    expectedRows: 100,
  });
  await quiesce(page, request, 700);
}

/**
 * History gets [e1] (f1 off) with preset "P" holding e1, then e2 turns f1
 * back on, so Undo is enabled and both Undo and preset "P" would turn f1 off.
 */
export async function setupHistoryAndPreset(
  page: Page,
  request: APIRequestContext,
): Promise<void> {
  for (let i = 0; i < 3 && metricNames(await getConfig(request)).includes("f1"); i += 1) {
    await fastClick(chip(page, "f1"), 3000);
    await quiesce(page, request, 700);
  }
  expect(metricNames(await getConfig(request))).not.toContain("f1");
  await page.getByRole("button", { name: "Save Preset" }).click();
  await page.getByPlaceholder("e.g. lgbm-tuned").fill("P");
  await page.getByRole("button", { name: /^save$/i }).click();
  await page.waitForTimeout(200);
  await fastClick(chip(page, "f1"), 3000);
  await quiesce(page, request, 700);
  expect(metricNames(await getConfig(request))).toContain("f1");
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
}
