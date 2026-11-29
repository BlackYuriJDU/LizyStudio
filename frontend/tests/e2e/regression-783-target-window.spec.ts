import { expect, test } from "@playwright/test";
import { API } from "./helpers/api";
import {
  CSV_PATH,
  fastClick,
  getConfig,
  quiesce,
  seed,
  setupHistoryAndPreset,
  writeCsv,
} from "./helpers/issue-783";
import {
  isMobileProject,
  openWorkspaceSectionIfMobile,
} from "./helpers/mobile";

/**
 * Issue #783 case 1 regression: the target-select window.
 *
 * Before the fix, picking a target and at once loading a preset or
 * clicking Undo showed a success toast, but the target-select
 * whole-config replace (queued after the column / defaults fetches)
 * overwrote it on the server (measured 21/50 and 22/50, no injected delay).
 *
 * Here the column fetch for the new target is held with `page.route`, so
 * the window is always open. While it is open, Undo and preset load must
 * be disabled and inert: no toast, no PUT. After the target change settles
 * the server holds the new target and the untouched config.
 */
test.describe("Target-select window blocks preset load and Undo (Issue #783)", () => {
  test("Undo and preset load are inert until the target change settles", async ({
    page,
    request,
  }, testInfo) => {
    // On the mobile layout the Target combobox (Data tab) and Undo / Load
    // preset (Model tab) are never on screen together; the next test covers
    // the tab switch during a pick instead.
    test.skip(
      isMobileProject(testInfo),
      "Data and Model are separate tabs on mobile; see the tab-switch test",
    );
    test.setTimeout(120_000);
    await seed(page, request, testInfo);
    await setupHistoryAndPreset(page, request);

    const puts: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "PUT" && req.url().endsWith("/api/workspace/config")) {
        puts.push(req.url());
      }
    });

    let openGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    await page.route("**/api/workspace/data/columns?*target=age*", async (route) => {
      await gate;
      await route.continue();
    });

    const combo = page.getByRole("combobox", { name: /target column/i });
    await combo.click();
    await page.getByRole("option", { name: "age", exact: true }).click();

    const undo = page.getByRole("button", { name: "Undo" });
    const loadPreset = page.getByRole("button", { name: "Load preset" });
    await expect(undo).toBeDisabled();
    await expect(loadPreset).toBeDisabled();

    // A call that bypasses the disabled controls is refused as well.
    await fastClick(undo);
    await fastClick(loadPreset);
    await page.waitForTimeout(400);
    await expect(page.getByText(/Config undone/)).toHaveCount(0);
    await expect(page.getByText(/Preset "P" loaded/)).toHaveCount(0);
    expect(puts).toHaveLength(0);

    openGate();
    await expect(undo).toBeEnabled({ timeout: 15_000 });
    await quiesce(page, request, 800);

    const after = await getConfig(request);
    expect(after.data?.target).toBe("age");
    // Nothing was written before the release (asserted above), and neither
    // Undo nor the preset reported success afterwards.
    await expect(page.getByText(/Config undone/)).toHaveCount(0);
    await expect(page.getByText(/Preset "P" loaded/)).toHaveCount(0);
  });

  // The pick belongs to the Workspace, not to the Data panel: switching to
  // the Model tab while the column fetch is pending unmounts the panel, and
  // the target must still be written and Fit must work.
  test("a tab switch during the pick does not discard the target (mobile)", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(!isMobileProject(testInfo), "Bottom-tab layout is mobile only");
    test.setTimeout(120_000);
    // Same opening as the mobile happy path: load data on the Data tab
    // (coming back to a remounted Data tab would show it empty).
    writeCsv();
    await request.post(`${API}/workspace/reset`);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Path" }).click();
    await page.getByPlaceholder("/path/to/data.csv").fill(CSV_PATH);
    await page.getByRole("button", { name: "Load" }).click();
    await expect(page.getByText(/100 rows × \d+ columns/)).toBeVisible({
      timeout: 15_000,
    });

    let openGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let held: () => void = () => {};
    const heldSeen = new Promise<void>((resolve) => {
      held = resolve;
    });
    await page.route("**/api/workspace/data/columns?*target=age*", async (route) => {
      held();
      await gate;
      await route.continue();
    });

    const combo = page.getByRole("combobox", { name: /target column/i });
    await expect(combo).toBeEnabled({ timeout: 15_000 });
    await combo.click();
    await page.getByRole("option", { name: "age", exact: true }).click();
    await heldSeen;

    // Leave the Data tab (unmounting its panel) while the fetch is pending.
    await openWorkspaceSectionIfMobile(page, testInfo, "model");
    openGate();

    await expect
      .poll(async () => (await getConfig(request)).data?.target, {
        timeout: 15_000,
      })
      .toBe("age");
    await quiesce(page, request, 800);
    await expect(
      page.getByRole("button", { name: "Fit", exact: true }),
    ).toBeEnabled({ timeout: 15_000 });
  });
});
