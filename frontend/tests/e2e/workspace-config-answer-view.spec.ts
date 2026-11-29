import {
  type APIRequestContext,
  expect,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import * as fs from "node:fs";
import { API } from "./helpers/api";
import { isMobileProject } from "./helpers/mobile";
import { installFetchRecorder } from "./helpers/request-budget";
import { pollJobUntilTerminal, seedUiWorkspace } from "./helpers/workspace-ui";

/**
 * P-0124 (#799 root 1) + P-0122 (#734): the cache holds the write's answer,
 * the stored view, so every write is counted here until quiescence.
 *
 * (a) A numeric field (`training.seed`) cleared while the first PUT is held
 *     open is not dropped by the equality guard, in both orders; two PUTs at
 *     most (accepted cost 1: at most one extra, same-result PUT).
 * (b) The Re-tune switch sends exactly one PUT and shows what GET holds.
 * (c) After a Tune override, Apply to Fit sends one PUT and the Tune tab
 *     still shows the override.
 * (d) An old preset with `tuning: {}` and a preset saved from the new view
 *     (no `tuning`) each send exactly one PUT per load (accepted cost 2).
 */

const CSV_PATH = "/tmp/e2e_config_answer_view.csv";
const CONFIG_URL = "/api/workspace/config";
// The Number of trials preset buttons on the Tune tab (N_TRIALS_PRESETS).
const TRIAL_PRESETS = [10, 50, 100, 200, 500];

function createBinaryCsv(): void {
  const rows = ["id,age,target"];
  for (let i = 0; i < 100; i += 1) {
    rows.push(`${i},${20 + (i % 50)},${i % 2}`);
  }
  fs.writeFileSync(CSV_PATH, rows.join("\n"));
}

async function getConfig(
  request: APIRequestContext,
): Promise<Record<string, any>> {
  const res = await request.get(`${API}/workspace/config`);
  expect(res.status()).toBe(200);
  return (await res.json()) as Record<string, any>;
}

// PUT /config requests per page: how many started, and the status of each
// one that finished (-1 when it failed without a response). Quiescence waits
// for every started PUT to finish, and out a same-result PUT, which never
// moves GET.
interface PutCounter {
  started: number;
  statuses: number[];
}
const putCounters = new WeakMap<Page, PutCounter>();

function isConfigPut(req: { method: () => string; url: () => string }) {
  return req.method() === "PUT" && req.url().endsWith(CONFIG_URL);
}

function putCounter(page: Page): PutCounter {
  let counter = putCounters.get(page);
  if (counter === undefined) {
    const created: PutCounter = { started: 0, statuses: [] };
    page.on("request", (req) => {
      if (isConfigPut(req)) created.started += 1;
    });
    page.on("requestfinished", async (req) => {
      if (!isConfigPut(req)) return;
      const res = await req.response();
      created.statuses.push(res === null ? -1 : res.status());
    });
    page.on("requestfailed", (req) => {
      if (isConfigPut(req)) created.statuses.push(-1);
    });
    putCounters.set(page, created);
    counter = created;
  }
  return counter;
}

/**
 * Wait until every started PUT /config has finished, and GET /config and
 * the PUT count are unchanged across a window (at least 1.5 s in all).
 */
async function quiesce(
  page: Page,
  request: APIRequestContext,
  ms = 1000,
): Promise<void> {
  const puts = putCounter(page);
  const start = Date.now();
  let last = "";
  let stableSince = Date.now();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const cur = `${puts.started}|${puts.statuses.length}|${JSON.stringify(await getConfig(request))}`;
    const drained = puts.started === puts.statuses.length;
    if (cur !== last || !drained) {
      last = cur;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= ms && Date.now() - start >= 1500) {
      return;
    }
    await page.waitForTimeout(80);
  }
  throw new Error("PUT /config writes or GET /config never settled");
}

/** Mark the PUT /config writes so far; the result lists those after it. */
function markPuts(page: Page): () => { started: number; statuses: number[] } {
  const puts = putCounter(page);
  const startedAt = puts.started;
  const finishedAt = puts.statuses.length;
  return () => ({
    started: puts.started - startedAt,
    statuses: puts.statuses.slice(finishedAt),
  });
}

/** Every PUT since the mark finished with 200; returns how many there were. */
function expectPutsSucceeded(since: ReturnType<typeof markPuts>): number {
  const { started, statuses } = since();
  expect(statuses).toHaveLength(started);
  expect(statuses.every((s) => s === 200), JSON.stringify(statuses)).toBe(true);
  return started;
}

/** Hold the first PUT /config response until `release()` is called. */
async function holdFirstPut(page: Page) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started: () => void = () => {};
  const firstStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  let held = false;
  const handler = async (route: Route) => {
    if (route.request().method() !== "PUT" || held) {
      await route.continue();
      return;
    }
    held = true;
    started();
    await gate;
    await route.continue();
  };
  await page.route(`**${CONFIG_URL}`, handler);
  return {
    firstStarted,
    release: () => release(),
    dispose: () => page.unroute(`**${CONFIG_URL}`, handler),
  };
}

/**
 * Forward the first PUT /config whose body matches `match` to the server,
 * so the server saves it, and hold only its response until `release()`.
 * Other requests pass untouched.
 */
async function holdPutResponse(
  page: Page,
  match: (body: Record<string, any>) => boolean,
) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let saved: () => void = () => {};
  const savedOnServer = new Promise<void>((resolve) => {
    saved = resolve;
  });
  let held = false;
  const handler = async (route: Route) => {
    const req = route.request();
    let body: Record<string, any> | null = null;
    try {
      body = req.postDataJSON() as Record<string, any>;
    } catch {
      body = null;
    }
    if (req.method() !== "PUT" || held || body === null || !match(body)) {
      await route.continue();
      return;
    }
    held = true;
    const response = await route.fetch();
    saved();
    await gate;
    await route.fulfill({ response });
  };
  await page.route(`**${CONFIG_URL}`, handler);
  return {
    savedOnServer,
    release: () => release(),
    dispose: () => page.unroute(`**${CONFIG_URL}`, handler),
  };
}

async function savePresetAs(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Save Preset" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await expect(page.getByText(`Preset "${name}" saved`).first()).toBeVisible();
}

async function loadPreset(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Load preset" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  await expect(page.getByText(`Preset "${name}" loaded`).first()).toBeVisible();
}

async function importConfig(page: Page, config: Record<string, unknown>) {
  await page
    .locator('input[type="file"][accept=".yaml,.yml,.json"]')
    .setInputFiles({
      name: "import.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(config)),
    });
  await expect(page.getByText("Config imported").first()).toBeVisible();
}

async function snapshotTrials(request: APIRequestContext): Promise<unknown> {
  const res = await request.get(`${API}/workspace/config/tuning-snapshot`);
  expect(res.status()).toBe(200);
  return (await res.json()).tuning_effective.n_trials;
}

/**
 * Set a custom Number of trials on the Tune tab, then (unless told to
 * stay) go back to the Fit tab. Preset loads and Undo run from the Fit tab:
 * on the Tune tab a preset without `model.params.inner_valid` draws the
 * Tune tab's own inner-split auto-correction (two more PUTs per load,
 * measured the same on develop), which these tests do not count.
 */
async function overrideTrials(
  page: Page,
  request: APIRequestContext,
  n: number,
  { stayOnTune = false }: { stayOnTune?: boolean } = {},
): Promise<void> {
  await page.getByRole("tab", { name: "Tune", exact: true }).click();
  if (TRIAL_PRESETS.includes(n)) {
    // One click, one edit.
    await page.getByRole("button", { name: String(n), exact: true }).click();
  } else {
    // "Custom" itself commits the first preset (10) before the typed value,
    // so this path makes two edits (two history entries).
    await page
      .getByRole("button", { name: "Custom", exact: true })
      .first()
      .click();
    const custom = page.getByPlaceholder("Value").first();
    await custom.fill(String(n));
    await custom.blur();
  }
  await quiesce(page, request);
  expect((await getConfig(request)).tuning?.optuna?.params?.n_trials).toBe(n);
  if (!stayOnTune) {
    await page.getByRole("tab", { name: "Fit", exact: true }).click();
    await quiesce(page, request);
  }
}

test.describe("Config write answer is the stored view (P-0124, P-0122)", () => {
  test.beforeAll(() => {
    createBinaryCsv();
  });

  test.afterAll(() => {
    if (fs.existsSync(CSV_PATH)) fs.unlinkSync(CSV_PATH);
  });

  test.beforeEach(async ({ request }, testInfo) => {
    if (isMobileProject(testInfo)) {
      test.skip(true, "Desktop layout: the Fit, Tune and preset controls share one panel");
    }
    await request.post(`${API}/workspace/reset`);
  });

  async function seed(page: Page, request: APIRequestContext, testInfo: any) {
    await seedUiWorkspace(page, testInfo, { csvPath: CSV_PATH });
    await quiesce(page, request);
  }

  // ------------------------------------------------------------------ (a)
  test("(a-i) a value entered on a seed-less config and cleared mid-PUT is saved cleared", async ({
    page,
    request,
  }, testInfo) => {
    await seed(page, request, testInfo);
    const seedBox = page.getByRole("textbox", { name: "Seed", exact: true });
    await expect(seedBox).toBeEnabled({ timeout: 10_000 });
    // Make the config seed-less through the UI first.
    await seedBox.fill("");
    await seedBox.blur();
    await quiesce(page, request);
    expect((await getConfig(request)).training?.seed).toBeUndefined();

    const recorder = installFetchRecorder(page);
    const since = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
    const measured = markPuts(page);
    // The PUT carrying seed 7 reaches the server; only its answer is held.
    const hold = await holdPutResponse(
      page,
      (body) => body.training?.seed === 7,
    );
    await seedBox.fill("7");
    await hold.savedOnServer;
    // The server stored 7 while the answer is still held, so the clear
    // below is made against a cache that has not seen the answer yet.
    expect((await getConfig(request)).training?.seed).toBe(7);
    await seedBox.fill("");
    hold.release();
    await quiesce(page, request);
    await hold.dispose();

    // The held PUT and the clear after it have finished, each with 200,
    // and the clear removed the stored 7 within the two-PUT budget.
    const writes = expectPutsSucceeded(measured);
    expect(writes).toBe(2);
    expect(since().length).toBe(2);
    const firstBody = since()[0].bodyJson as Record<string, any> | null;
    expect(firstBody?.training?.seed).toBe(7);
    expect((await getConfig(request)).training?.seed).toBeUndefined();
  });

  test("(a-ii) clearing a set seed then blurring mid-PUT, or after it settled, saves it cleared", async ({
    page,
    request,
  }, testInfo) => {
    await seed(page, request, testInfo);
    const seedBox = page.getByRole("textbox", { name: "Seed", exact: true });
    await expect(seedBox).toBeEnabled({ timeout: 10_000 });
    expect((await getConfig(request)).training?.seed).toBe(1120);

    const recorder = installFetchRecorder(page);
    // Blur while the clear's PUT is held open.
    let since = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
    let measured = markPuts(page);
    const hold = await holdFirstPut(page);
    await seedBox.fill("");
    await hold.firstStarted;
    await seedBox.blur();
    hold.release();
    await quiesce(page, request);
    await hold.dispose();
    let writes = expectPutsSucceeded(measured);
    expect(writes).toBeGreaterThanOrEqual(1);
    expect((await getConfig(request)).training?.seed).toBeUndefined();
    expect(since().length).toBeLessThanOrEqual(2);
    expect(writes).toBe(since().length);

    // Same, but the blur comes after the clear's PUT settled.
    await seedBox.fill("5");
    await seedBox.blur();
    await quiesce(page, request);
    expect((await getConfig(request)).training?.seed).toBe(5);
    since = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
    measured = markPuts(page);
    await seedBox.fill("");
    await quiesce(page, request);
    await seedBox.blur();
    await quiesce(page, request);
    writes = expectPutsSucceeded(measured);
    expect(writes).toBeGreaterThanOrEqual(1);
    expect((await getConfig(request)).training?.seed).toBeUndefined();
    expect(since().length).toBeLessThanOrEqual(2);
    expect(writes).toBe(since().length);
  });

  // ------------------------------------------------------------------ (b)
  test("(b) the Re-tune switch sends one PUT and shows what GET holds", async ({
    page,
    request,
  }, testInfo) => {
    await seed(page, request, testInfo);
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    const toggle = page.getByRole("switch", {
      name: "Enable Re-tune (multi-round)",
    });
    await expect(toggle).toBeEnabled({ timeout: 15_000 });
    await quiesce(page, request);

    const recorder = installFetchRecorder(page);
    const since = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
    await toggle.click();
    await quiesce(page, request);

    expect(since().length).toBe(1);
    const view = await getConfig(request);
    expect(view.tuning?.re_tune?.n_rounds).toBe(3);
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    // Open the accordion only if the toggle did not already expand it.
    const trigger = page.getByRole("button", {
      name: "Re-tune (multi-round)",
      exact: true,
    });
    if ((await trigger.getAttribute("aria-expanded")) !== "true") {
      await trigger.click();
    }
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#retune-n-rounds")).toHaveValue(
      String(view.tuning.re_tune.n_rounds),
    );
  });

  // ------------------------------------------------------------------ (c)
  test("(c) Apply to Fit after a Tune override sends one PUT and keeps the override on the Tune tab", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    await seed(page, request, testInfo);
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    const tuneButton = page.getByRole("button", { name: "Tune", exact: true });
    await expect(tuneButton).toBeEnabled({ timeout: 15_000 });

    // Override: a custom Number of trials (3).
    await page.getByRole("button", { name: "Custom", exact: true }).first().click();
    const custom = page.getByPlaceholder("Value").first();
    await custom.fill("3");
    await custom.blur();
    await quiesce(page, request);
    expect((await getConfig(request)).tuning?.optuna?.params?.n_trials).toBe(3);

    const tuneResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
    );
    await tuneButton.click();
    const { job_id: jobId } = await (await tuneResponse).json();
    const job = await pollJobUntilTerminal(request, jobId as string);
    expect(job.status).toBe("completed");

    const applyButton = page.getByRole("button", { name: "Apply to Fit" });
    await expect(applyButton).toBeVisible({ timeout: 15_000 });
    const recorder = installFetchRecorder(page);
    const since = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
    await applyButton.click();
    await expect(page.getByRole("tab", { name: "Fit" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    await quiesce(page, request);

    expect(since().length).toBe(1);
    const applyBody = since()[0].bodyJson ?? {};
    expect("tuning" in applyBody).toBe(false);
    expect((await getConfig(request)).tuning?.optuna?.params?.n_trials).toBe(3);
    // The Tune tab shows the override straight from the cached answer.
    await expect(page.getByPlaceholder("Value").first()).toHaveValue("3");
  });

  // ------------------------------------------------------------------ (d)
  test("(d) an old tuning:{} preset and a new-view preset each send one PUT per load", async ({
    page,
    request,
  }, testInfo) => {
    await seed(page, request, testInfo);
    expect("tuning" in (await getConfig(request))).toBe(false);

    async function savePreset(name: string) {
      await page.getByRole("button", { name: "Save Preset" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Name").fill(name);
      await dialog.getByRole("button", { name: /^save$/i }).click();
      await expect(page.getByText(`Preset "${name}" saved`)).toBeVisible();
    }

    // New-view preset: the cached answer, which has no tuning key.
    await savePreset("new-view");

    // Old preset: a raw `tuning: {}` imported, so GET (and the cache after
    // the import's refetch) holds it, then saved.
    const old = { ...(await getConfig(request)), tuning: {} };
    await page
      .locator('input[type="file"][accept=".yaml,.yml,.json"]')
      .setInputFiles({
        name: "old.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(old)),
      });
    await expect(page.getByText("Config imported")).toBeVisible();
    await quiesce(page, request);
    expect((await getConfig(request)).tuning).toEqual({});
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const raw = localStorage.getItem("lizystudio-config-presets");
          return raw === null ? 0 : (JSON.parse(raw) as unknown[]).length;
        }),
      )
      .toBe(1);
    await savePreset("old-empty-tuning");
    const stored = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("lizystudio-config-presets") ?? "[]") as {
          name: string;
          config: Record<string, unknown>;
        }[],
    );
    expect(stored.find((p) => p.name === "old-empty-tuning")?.config.tuning).toEqual({});
    expect("tuning" in (stored.find((p) => p.name === "new-view")?.config ?? {})).toBe(false);

    const recorder = installFetchRecorder(page);
    async function loadAndCount(name: string): Promise<void> {
      const since = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
      const measured = markPuts(page);
      await loadPreset(page, name);
      await quiesce(page, request);
      expect(
        since().length,
        `load of ${name}: ${JSON.stringify(
          since().map((p) => ({
            tuning: p.bodyJson?.tuning,
            training: p.bodyJson?.training,
            model: p.bodyJson?.model,
          })),
        )}`,
      ).toBe(1);
      expect(expectPutsSucceeded(measured)).toBe(1);
      expect("tuning" in (await getConfig(request))).toBe(false);
    }

    // Accepted cost 2 (HISTORY P-0124 change 3): the same preset loaded
    // twice in a row, from the Fit tab with nothing changed in between,
    // sends one same-result PUT per load.
    for (const name of [
      "old-empty-tuning",
      "old-empty-tuning",
      "new-view",
      "new-view",
    ]) {
      await loadAndCount(name);
    }

    // The reset survives a load: a Tune-tab override made before each load
    // is cleared by it (GET and snapshot).
    for (const name of ["old-empty-tuning", "new-view"]) {
      // A preset button: one click, one edit (the Custom path commits the
      // first preset before the typed value and raced here, 1 run in 4).
      await overrideTrials(page, request, 100);
      await loadAndCount(name);
      expect(await snapshotTrials(request)).toBe(50);
    }
  });

  // -------------------------------------------------------- (d) reset
  test("(d-reset) load, edit, undo, save preset, edit, reload: the Tune reset survives both", async ({
    page,
    request,
  }, testInfo) => {
    await seed(page, request, testInfo);
    // An old preset holding `tuning: {}` (import + Save Preset).
    await importConfig(page, { ...(await getConfig(request)), tuning: {} });
    await quiesce(page, request);
    await savePresetAs(page, "old-empty-tuning");

    await loadPreset(page, "old-empty-tuning");
    await quiesce(page, request);
    // One edit (a preset button), so one Undo returns to the load's entry.
    await overrideTrials(page, request, 100);

    // Undo returns to the load's history entry: the override is gone.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Config undone").first()).toBeVisible();
    await quiesce(page, request);
    expect((await getConfig(request)).tuning?.optuna?.params?.n_trials).toBeUndefined();
    expect(await snapshotTrials(request)).toBe(50);

    // Save the state right after the undo, edit, and load it again.
    await savePresetAs(page, "after-undo");
    await overrideTrials(page, request, 100);
    await loadPreset(page, "after-undo");
    await quiesce(page, request);
    expect((await getConfig(request)).tuning?.optuna?.params?.n_trials).toBeUndefined();
    expect(await snapshotTrials(request)).toBe(50);
  });

  // ------------------------------------------------- (d) Re-tune OFF
  test("(d-retune) loading a tuning-less preset turns Re-tune off and the next Tune runs one round", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    await seed(page, request, testInfo);
    expect("tuning" in (await getConfig(request))).toBe(false);
    await savePresetAs(page, "plain");

    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    const toggle = page.getByRole("switch", {
      name: "Enable Re-tune (multi-round)",
    });
    await toggle.click();
    await quiesce(page, request);
    expect((await getConfig(request)).tuning?.re_tune?.n_rounds).toBe(3);

    await page.getByRole("tab", { name: "Fit", exact: true }).click();
    await loadPreset(page, "plain");
    await quiesce(page, request);
    expect((await getConfig(request)).tuning?.re_tune).toBeUndefined();
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    const tuneResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Tune", exact: true }).click();
    const { job_id: jobId } = await (await tuneResponse).json();
    const job = await pollJobUntilTerminal(request, jobId as string, {
      timeoutMs: 150_000,
    });
    expect(job.status).toBe("completed");
    const jobTuning = (job.config as { tuning: Record<string, unknown> }).tuning;
    expect(jobTuning.re_tune).toBeUndefined();
    const rounds = (job.tune_result as { rounds: unknown[] | null }).rounds;
    expect(rounds === null || rounds.length === 1).toBe(true);
  });

  // ------------------------------------------- (e) Apply to Fit Re-tune
  test("(e) after Apply to Fit the cached config keeps Re-tune; the next edits carry it and the next Tune runs its rounds", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    await seed(page, request, testInfo);
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    await overrideTrials(page, request, 2, { stayOnTune: true });
    await page
      .getByRole("switch", { name: "Enable Re-tune (multi-round)" })
      .click();
    await quiesce(page, request);
    const reTune = (await getConfig(request)).tuning?.re_tune;
    expect(reTune?.n_rounds).toBe(3);

    const tuneResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Tune", exact: true }).click();
    const { job_id: jobId } = await (await tuneResponse).json();
    const tuned = await pollJobUntilTerminal(request, jobId as string);
    expect(tuned.status).toBe("completed");
    // A best parameter that Apply to Fit changes in the Fit config.
    const bestParams = (tuned.tune_result as { best_params: Record<string, unknown> })
      .best_params;
    const before = ((await getConfig(request)).model?.params ?? {}) as Record<
      string,
      unknown
    >;
    const changedKey = Object.keys(bestParams).find(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(bestParams[k]),
    );
    expect(changedKey, JSON.stringify({ bestParams, before })).toBeDefined();
    const key = changedKey as string;

    const applyButton = page.getByRole("button", { name: "Apply to Fit" });
    await expect(applyButton).toBeVisible({ timeout: 15_000 });
    const recorder = installFetchRecorder(page);
    const configGets = recorder.snapshot({
      method: "GET",
      urlPattern: CONFIG_URL,
    });
    const puts = recorder.snapshot({ method: "PUT", urlPattern: CONFIG_URL });
    await applyButton.click();
    await expect(page.getByRole("tab", { name: "Fit" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await quiesce(page, request);
    expect(puts()).toHaveLength(1);
    expect("tuning" in (puts()[0].bodyJson ?? {})).toBe(false);
    const applyParams = (puts()[0].bodyJson as Record<string, any>).model?.params;
    expect(JSON.stringify(applyParams?.[key])).toBe(
      JSON.stringify(bestParams[key]),
    );

    // A Fit-tab edit right after: its body is built from the live cache,
    // with no GET /config refetch in between, so it shows what the cache
    // holds — the best parameter Apply to Fit wrote and the Re-tune its
    // answer carried.
    const seedBox = page.getByRole("textbox", { name: "Seed", exact: true });
    await seedBox.fill("9");
    await seedBox.blur();
    await quiesce(page, request);
    expect(
      configGets().filter((r) => !r.url.includes("/config/")).length,
    ).toBe(0);
    expect(puts()).toHaveLength(2);
    const fitEdit = puts()[1].bodyJson as Record<string, any> | null;
    expect(JSON.stringify(fitEdit?.model?.params?.[key])).toBe(
      JSON.stringify(bestParams[key]),
    );
    expect(fitEdit?.tuning?.re_tune).toEqual(reTune);
    expect((await getConfig(request)).tuning?.re_tune).toEqual(reTune);

    // The next Tune-tab edit carries it too, and the next Tune runs 3 rounds.
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    await expect(
      page.getByRole("switch", { name: "Enable Re-tune (multi-round)" }),
    ).toHaveAttribute("aria-checked", "true");
    await overrideTrials(page, request, 3, { stayOnTune: true });
    const tuneEdit = puts().at(-1)?.bodyJson as Record<string, any>;
    expect(tuneEdit.tuning?.optuna?.params?.n_trials).toBe(3);
    expect(tuneEdit.tuning?.re_tune).toEqual(reTune);
    const second = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Tune", exact: true }).click();
    const { job_id: secondId } = await (await second).json();
    const done = await pollJobUntilTerminal(request, secondId as string);
    expect(done.status).toBe("completed");
    expect((done.tune_result as { rounds: unknown[] }).rounds).toHaveLength(3);
  });
});
