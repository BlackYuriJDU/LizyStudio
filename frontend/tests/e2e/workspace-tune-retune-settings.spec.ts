import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import { isMobileProject } from "./helpers/mobile";
import { pollJobUntilTerminal, seedUiWorkspace } from "./helpers/workspace-ui";

/**
 * Issue #734 regression spec — the Tune tab's Re-tune settings reach the job.
 *
 * Before the fix, ``PUT /workspace/config`` and ``POST /workspace/tune``
 * (with the Tune button's body) dropped ``tuning.re_tune``, so a Tune
 * started from the Tune tab always ran one round. This spec drives the
 * Tune tab's normal path: switch Re-tune on (3 rounds by default), click
 * Tune, and check the job's config and its rounds. Switching Re-tune off
 * then removes ``re_tune`` from the next job.
 */

const CSV_PATH = "/tmp/e2e_tune_retune_settings.csv";
const N_ROUNDS = 3;
// The unpause test's per-round budget: long enough for the browser to
// reach the Pause control before the last round starts.
const TRIALS_PER_ROUND = 25;

function createBinaryCsv(): void {
  const rows = ["id,age,target"];
  for (let i = 0; i < 100; i += 1) {
    rows.push(`${i},${20 + (i % 50)},${i % 2}`);
  }
  fs.writeFileSync(CSV_PATH, rows.join("\n"));
}

test.describe("Tune tab Re-tune settings reach the job (Issue #734)", () => {
  test.beforeAll(() => {
    createBinaryCsv();
  });

  test.afterAll(() => {
    if (fs.existsSync(CSV_PATH)) fs.unlinkSync(CSV_PATH);
  });

  test("a Tune started after enabling Re-tune runs the configured rounds", async ({
    page,
    request,
  }, testInfo) => {
    // A loaded runner can take well over 90 s for the 30 trials.
    test.setTimeout(360_000);
    if (isMobileProject(testInfo)) {
      test.skip(true, "Mobile layout collapses the Tune tab into a bottom-tab");
    }
    await request.post("/api/workspace/reset");
    await seedUiWorkspace(page, testInfo, { csvPath: CSV_PATH });

    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    const tuneButton = page.getByRole("button", { name: "Tune", exact: true });
    await expect(tuneButton).toBeEnabled({ timeout: 15_000 });

    // Keep the run short: 10 trials in total.
    await page.getByRole("button", { name: "10", exact: true }).click();
    await page
      .getByRole("switch", { name: "Enable Re-tune (multi-round)" })
      .click();
    await expect
      .poll(
        async () => {
          const cfg = await (await request.get("/api/workspace/config")).json();
          return cfg.tuning?.re_tune?.n_rounds ?? null;
        },
        { timeout: 10_000 },
      )
      .toBe(N_ROUNDS);

    // P-0124: a Fit-tab edit in between replays the cached answer, which
    // carries the stored re_tune, so Re-tune stays on.
    await page.getByRole("tab", { name: "Fit", exact: true }).click();
    const seedBox = page.getByRole("textbox", { name: "Seed", exact: true });
    await seedBox.fill("9");
    await seedBox.blur();
    await expect
      .poll(
        async () => {
          const cfg = await (await request.get("/api/workspace/config")).json();
          return [cfg.training?.seed, cfg.tuning?.re_tune?.n_rounds ?? null];
        },
        { timeout: 10_000 },
      )
      .toEqual([9, N_ROUNDS]);
    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    await expect(
      page.getByRole("switch", { name: "Enable Re-tune (multi-round)" }),
    ).toHaveAttribute("aria-checked", "true");

    const tuneResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
      { timeout: 30_000 },
    );
    await tuneButton.click();
    const response = await tuneResponse;
    expect(response.status(), await response.text()).toBe(200);
    const { job_id: jobId } = await response.json();

    const job = await pollJobUntilTerminal(request, jobId as string, {
      timeoutMs: 240_000,
    });
    expect(job.status).toBe("completed");
    const config = job.config as { tuning: { re_tune?: { n_rounds: number } } };
    expect(config.tuning.re_tune?.n_rounds).toBe(N_ROUNDS);
    const rounds = (job.tune_result as { rounds: unknown[] | null }).rounds;
    expect(rounds).toHaveLength(N_ROUNDS);

    // Switching Re-tune off clears it from the stored config. The form is
    // locked while the job runs; wait until the UI saw it finish.
    await expect(tuneButton).toBeEnabled({ timeout: 30_000 });
    await page
      .getByRole("switch", { name: "Enable Re-tune (multi-round)" })
      .click();
    await expect
      .poll(
        async () => {
          const cfg = await (await request.get("/api/workspace/config")).json();
          return cfg.tuning?.re_tune ?? null;
        },
        { timeout: 10_000 },
      )
      .toBeNull();
  });

  // P-0122 acceptance 3 (Decision Q4, e2e half; the lineage at the pause is
  // pinned by the integration test in test_unpause_study_continuation.py).
  // The Tune starts from the Tune tab; the pause and the resume use the
  // browser controls of the job's detail on the Jobs page (JobDetail), the
  // only place the UI offers them. A pause takes effect when the running
  // round closes, so the per-round budget leaves time to click it before
  // the last round.
  test("a Tune-tab Re-tune job paused and unpaused finishes all its rounds", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(420_000);
    if (isMobileProject(testInfo)) {
      test.skip(true, "Mobile layout collapses the Tune tab into a bottom-tab");
    }
    await request.post("/api/workspace/reset");
    await seedUiWorkspace(page, testInfo, { csvPath: CSV_PATH });

    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    const tuneButton = page.getByRole("button", { name: "Tune", exact: true });
    await expect(tuneButton).toBeEnabled({ timeout: 15_000 });
    // TRIALS_PER_ROUND trials per round, 3 rounds.
    await page
      .getByRole("button", { name: "Custom", exact: true })
      .first()
      .click();
    const custom = page.getByPlaceholder("Value").first();
    await custom.fill(String(TRIALS_PER_ROUND));
    await custom.blur();
    await page
      .getByRole("switch", { name: "Enable Re-tune (multi-round)" })
      .click();
    await expect
      .poll(
        async () => {
          const cfg = await (await request.get("/api/workspace/config")).json();
          return [
            cfg.tuning?.optuna?.params?.n_trials ?? null,
            cfg.tuning?.re_tune?.n_rounds ?? null,
          ];
        },
        { timeout: 10_000 },
      )
      .toEqual([TRIALS_PER_ROUND, N_ROUNDS]);

    const tuneResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
      { timeout: 30_000 },
    );
    await tuneButton.click();
    const response = await tuneResponse;
    expect(response.status(), await response.text()).toBe(200);
    const { job_id: jobId } = await response.json();

    // Open this Tune's detail: the only running job under the Run filter.
    await page.getByRole("link", { name: "Jobs" }).click();
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await page
      .getByRole("button", { name: /#\d+\s*tun/ })
      .first()
      .click({ timeout: 15_000 });
    const pauseResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/jobs/${jobId}/pause`) &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Pause tuning at next trial" })
      .click({ timeout: 15_000 });
    expect((await pauseResponse).status()).toBe(200);
    await expect
      .poll(
        async () =>
          (await (await request.get(`/api/jobs/${jobId}`)).json()).status,
        { timeout: 60_000, intervals: [250, 500, 1000] },
      )
      .toBe("paused");

    const unpauseResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/jobs/${jobId}/unpause`) &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Resume paused tuning" })
      .click({ timeout: 30_000 });
    expect((await unpauseResponse).status()).toBe(200);
    const job = await pollJobUntilTerminal(request, jobId as string, {
      timeoutMs: 240_000,
    });
    expect(job.status).toBe("completed");
    const config = job.config as { tuning: { re_tune?: { n_rounds: number } } };
    expect(config.tuning.re_tune?.n_rounds).toBe(N_ROUNDS);
    const result = job.tune_result as {
      rounds: unknown[] | null;
      trials: unknown[];
    };
    expect(result.rounds).toHaveLength(N_ROUNDS);
    expect(result.trials).toHaveLength(TRIALS_PER_ROUND * N_ROUNDS);
  });

  // Owner ruling #734 comment 7250766811 (plan A): the config write keeps
  // an invalid re_tune member, an otherwise admissible Tune is admitted and
  // returns a job id, and the worker fails it with its field-specific
  // message (Decision Q3). This pins the accepted behaviour.
  test("a Re-tune boundary threshold of 0 is stored, the Tune starts, and the job fails with the worker's message", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    if (isMobileProject(testInfo)) {
      test.skip(true, "Mobile layout collapses the Tune tab into a bottom-tab");
    }
    await request.post("/api/workspace/reset");
    await seedUiWorkspace(page, testInfo, { csvPath: CSV_PATH });

    await page.getByRole("tab", { name: "Tune", exact: true }).click();
    const tuneButton = page.getByRole("button", { name: "Tune", exact: true });
    await expect(tuneButton).toBeEnabled({ timeout: 15_000 });
    await page.getByRole("button", { name: "10", exact: true }).click();
    await page
      .getByRole("switch", { name: "Enable Re-tune (multi-round)" })
      .click();
    const trigger = page.getByRole("button", {
      name: "Re-tune (multi-round)",
      exact: true,
    });
    if ((await trigger.getAttribute("aria-expanded")) !== "true") {
      await trigger.click();
    }
    await page.locator("#retune-boundary-threshold").fill("0");
    await expect
      .poll(
        async () => {
          const cfg = await (await request.get("/api/workspace/config")).json();
          return cfg.tuning?.re_tune?.boundary_threshold ?? null;
        },
        { timeout: 10_000 },
      )
      .toBe(0);

    const tuneResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/workspace/tune") &&
        res.request().method() === "POST",
      { timeout: 30_000 },
    );
    await expect(tuneButton).toBeEnabled();
    await tuneButton.click();
    const response = await tuneResponse;
    expect(response.status(), await response.text()).toBe(200);
    const { job_id: jobId } = await response.json();
    expect(jobId).toBeTruthy();

    const job = await pollJobUntilTerminal(request, jobId as string);
    expect(job.status).toBe("failed");
    expect(String(job.error)).toContain(
      "re_tune.boundary_threshold must be in (0.0, 0.5)",
    );
    // The Results panel (a toast also carries the message).
    const panels = page.getByTestId("workspace-panels");
    await expect(panels.getByText("Failed", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      panels.getByText(/re_tune\.boundary_threshold must be in \(0\.0, 0\.5\)/),
    ).toBeVisible();
  });
});
