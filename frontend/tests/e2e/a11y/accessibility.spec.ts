import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { dismissOnboarding } from "../helpers/onboarding";

/**
 * Known a11y violations still excluded.
 *
 * All four original Issue #90 rules are now resolved:
 * - color-contrast: --sidebar-primary darkened from 60% -> 50% lightness
 * - label: FormField now wires <Label htmlFor> to its child via useId()
 * - button-name: every shadcn Select trigger has an explicit aria-label
 * - aria-valid-attr-value: TabsContent nodes added so Radix's auto
 *   aria-controls references have real DOM targets
 *
 * Keep this list empty. Any new axe violation should be fixed at the
 * source, not suppressed here.
 */
const KNOWN_ISSUES: string[] = [];

function createScanner(page: Page) {
  return new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .disableRules(KNOWN_ISSUES);
}

function wasBadgeContrastEvaluated(
  results: Awaited<ReturnType<AxeBuilder["analyze"]>>,
  badge: Locator,
) {
  const selectors = [...results.passes, ...results.violations]
    .filter(({ id }) => id === "color-contrast")
    .flatMap(({ nodes }) => nodes)
    .flatMap(({ target }) =>
      target.length === 1 && typeof target[0] === "string" ? [target[0]] : [],
    );

  return badge.evaluate(
    (element, selectors) =>
      selectors.some(
        (selector) => element.ownerDocument.querySelector(selector) === element,
      ),
    selectors,
  );
}

const JOB_ID = "e2e-a11y-job-1";
type Status = "running" | "failed";

function summary(status: Status) {
  return {
    job_id: JOB_ID,
    job_type: "fit",
    status,
    backend_name: "lizyml",
    model_name: "LGBMClassifier",
    created_at: "2026-01-01T00:00:00Z",
    completed_at: status === "running" ? null : "2026-01-01T00:01:00Z",
    error: status === "failed" ? "Out of memory" : null,
    primary_score: null,
    parent_job_id: null,
  };
}

function detail(status: Status) {
  return {
    ...summary(status),
    config: { model: { name: "LGBMClassifier" } },
    fit_result: null,
    tune_result: null,
    warnings: [],
  };
}

async function stubJob(page: Page, status: Status) {
  await page.route("**/api/jobs/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.fallback();
    if (url.pathname.replace(/\/$/, "") === "/api/jobs") {
      return route.fulfill({ json: [summary(status)] });
    }
    if (url.pathname === `/api/jobs/${JOB_ID}`) {
      return route.fulfill({ json: detail(status) });
    }
    return route.fallback();
  });
}

test.describe("Accessibility scan @a11y", () => {
  test.beforeEach(async ({ page }) => {
    await dismissOnboarding(page);
  });

  test("Workspace page has no critical a11y violations", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const results = await createScanner(page).analyze();

    const critical = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );

    if (critical.length > 0) {
      console.log(
        "Workspace a11y violations:",
        JSON.stringify(
          critical.map((v) => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            nodes: v.nodes.length,
          })),
          null,
          2,
        ),
      );
    }

    expect(
      critical,
      `Found ${critical.length} critical/serious a11y violations on Workspace page`,
    ).toHaveLength(0);
  });

  test("Jobs page has no critical a11y violations", async ({ page }) => {
    await page.goto("/jobs");
    await page.waitForLoadState("networkidle");

    const results = await createScanner(page).analyze();

    const critical = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );

    if (critical.length > 0) {
      console.log(
        "Jobs a11y violations:",
        JSON.stringify(
          critical.map((v) => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            nodes: v.nodes.length,
          })),
          null,
          2,
        ),
      );
    }

    expect(
      critical,
      `Found ${critical.length} critical/serious a11y violations on Jobs page`,
    ).toHaveLength(0);
  });

  for (const theme of ["light", "dark"] as const) {
    for (const status of ["running", "failed"] as const) {
      const view = `Job detail (${status} job)`;
      test(`${view} has no a11y violations (${theme})`, async ({ page }) => {
        await page.addInitScript(
          (theme) => localStorage.setItem("theme", theme),
          theme,
        );
        await stubJob(page, status);
        if (status === "running") {
          await page.routeWebSocket(`**/ws/jobs/${JOB_ID}/progress`, () => {
            // Leave the mocked socket open without emitting progress messages.
          });
        }

        await page.goto("/jobs");
        await expect(
          page.getByRole("heading", { name: /^Fit\s*#1\b/ }),
        ).toBeVisible({
          timeout: 15_000,
        });
        const failedBadge = page
          .getByText("\u2717 Failed", { exact: true })
          .and(page.locator('[data-slot="badge"][data-variant="destructive"]'));
        if (status === "running") {
          await expect(page.getByRole("progressbar")).toBeVisible();
        } else {
          await expect(failedBadge).toBeVisible();
        }
        await expect(page.locator("html.dark")).toHaveCount(
          theme === "dark" ? 1 : 0,
        );

        const results = await createScanner(page).analyze();
        if (status === "failed") {
          const scans = [{ name: "first scan", results }];
          let badgeContrastEvaluated = await wasBadgeContrastEvaluated(
            results,
            failedBadge,
          );
          if (!badgeContrastEvaluated) {
            await failedBadge.scrollIntoViewIfNeeded();
            const retryResults = await createScanner(page).analyze();
            scans.push({ name: "retry scan", results: retryResults });
            badgeContrastEvaluated = await wasBadgeContrastEvaluated(
              retryResults,
              failedBadge,
            );
          }

          for (const { name, results: scanResults } of scans) {
            const { violations } = scanResults;
            if (violations.length > 0) {
              console.log(
                `${view} a11y violations (${theme}, ${name}):`,
                JSON.stringify(
                  violations.map((v) => ({
                    id: v.id,
                    impact: v.impact,
                    description: v.description,
                    nodes: v.nodes.length,
                  })),
                  null,
                  2,
                ),
              );
            }
            expect
              .soft(
                violations,
                `Found ${violations.length} a11y violations on ${view} (${theme}, ${name})`,
              )
              .toHaveLength(0);
          }

          expect(
            badgeContrastEvaluated,
            `${view} (${theme}): Failed badge contrast was not evaluated`,
          ).toBe(true);
          return;
        }

        if (results.violations.length > 0) {
          console.log(
            `${view} a11y violations (${theme}):`,
            JSON.stringify(
              results.violations.map((v) => ({
                id: v.id,
                impact: v.impact,
                description: v.description,
                nodes: v.nodes.length,
              })),
              null,
              2,
            ),
          );
        }

        expect(
          results.violations,
          `Found ${results.violations.length} a11y violations on ${view} (${theme})`,
        ).toHaveLength(0);
      });
    }
  }

  test("Inference page has no critical a11y violations", async ({ page }) => {
    await page.goto("/inference");
    await page.waitForLoadState("networkidle");

    const results = await createScanner(page).analyze();

    const critical = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );

    if (critical.length > 0) {
      console.log(
        "Inference a11y violations:",
        JSON.stringify(
          critical.map((v) => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            nodes: v.nodes.length,
          })),
          null,
          2,
        ),
      );
    }

    expect(
      critical,
      `Found ${critical.length} critical/serious a11y violations on Inference page`,
    ).toHaveLength(0);
  });
});
