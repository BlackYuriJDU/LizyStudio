import { expect, type Page, test } from "@playwright/test";
import { chip, fastClick, getConfig, seed } from "./helpers/issue-783";

/**
 * Issue #783 case 4 regression: a stale validation clears an import refusal.
 *
 * Before the fix, a valid edit followed by an import the server refuses
 * (422) showed the refusal, but the edit's validation (pending in its 500 ms
 * debounce, or already in flight) came back later, replaced the errors with
 * an empty list and enabled Fit again (measured 50/50 back to back).
 *
 * The pending-timer variant (a refused import cancels the armed debounce)
 * is covered by the unit test in useModelPanelData.test.ts: the timer state
 * is not observable from the browser.
 *
 * The test checks that the edit really was saved (a PUT carrying the metric
 * change succeeded), so a missed click cannot pass vacuously, and controls
 * the response ordering instead of relying on timing.
 */

const IS_CONFIG_PUT_WITHOUT_F1 = (res: {
  request: () => { method: () => string; postDataJSON: () => unknown };
  url: () => string;
  status: () => number;
}) => {
  if (res.request().method() !== "PUT") return false;
  if (!res.url().endsWith("/api/workspace/config")) return false;
  if (res.status() !== 200) return false;
  let body: any = null;
  try {
    body = res.request().postDataJSON();
  } catch {
    return false;
  }
  return !JSON.stringify(body?.evaluation?.metrics ?? []).includes('"f1"');
};

async function importRefusedConfig(
  page: Page,
  bad: Record<string, unknown>,
): Promise<void> {
  await page
    .locator('input[type="file"][accept=".yaml,.yml,.json"]')
    .setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(bad)),
    });
}

test.describe("A refused import is not cleared by an older validation (Issue #783)", () => {
  test("an in-flight validation of the earlier edit is ignored", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    await seed(page, request, testInfo);
    const fit = page.getByRole("button", { name: "Fit", exact: true });
    await expect(fit).toBeEnabled();
    const bad = JSON.parse(JSON.stringify(await getConfig(request)));
    bad.calibration = { method: "x" };

    // Hold the edit's validation response so it is in flight when the
    // import is refused.
    let openGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let validationStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      validationStarted = resolve;
    });
    await page.route("**/api/workspace/config/validate", async (route) => {
      validationStarted();
      await gate;
      await route.continue();
    });

    const saved = page.waitForResponse(IS_CONFIG_PUT_WITHOUT_F1);
    // The released validation must succeed with no errors: the stale result
    // that would re-enable Fit.
    const validated = page.waitForResponse(async (res) => {
      if (!res.url().endsWith("/api/workspace/config/validate")) return false;
      if (res.status() !== 200) return false;
      const body = await res.json();
      return Array.isArray(body.errors) && body.errors.length === 0;
    });
    expect(await fastClick(chip(page, "f1"))).toBe(true);
    await saved;
    await started; // the validation request is now in flight

    await importRefusedConfig(page, bad);
    await expect(page.getByText(/Import failed/)).toBeVisible();
    await expect(fit).toBeDisabled();

    // Let the stale validation (valid config, no errors) come back.
    openGate();
    await validated;
    // Let the app process the response before looking at Fit.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => setTimeout(resolve, 0)),
        ),
    );
    await expect(fit).toBeDisabled();
  });
});
