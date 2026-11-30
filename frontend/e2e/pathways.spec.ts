import { expect, Page, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockPathways, quickCharacter } from "./pathways-mocks";

async function accessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.route(/https:\/\/(fonts\.googleapis|fonts\.gstatic)/, (route) => route.abort());
  await mockPathways(page);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
});

test("destination, trail map, check-in, advisor sheet, and coming back", async ({ page }, info) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await quickCharacter(page, "Maya");
  await expect(page.getByRole("checkbox", { name: /Remember me on this device/ })).not.toBeChecked();
  await page.getByRole("button", { name: /Use this character/ }).click();

  await expect(page.getByRole("heading", { name: "Choose your destination." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Registered Nurses" })).toBeVisible();
  await expect(page.getByText("at least $239K")).toBeVisible();
  await expect(page.getByText(/general list until you add/)).toBeVisible();
  await page.getByRole("button", { name: "I know the job" }).click();
  const searched = page.waitForRequest((request) => request.url().endsWith("/pathways/destinations") && request.postDataJSON().query === "nurse");
  await page.getByLabel("Search for a job").fill("nurse");
  expect((await searched).postDataJSON()).toMatchObject({ query: "nurse", skills: [], limit: 12 });
  await expect(page.getByText(/general list until you add/)).toHaveCount(0);
  await accessible(page);
  await page.screenshot({ path: info.outputPath("destination.png"), fullPage: true });
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();

  await expect(page.getByRole("heading", { name: "Trails to the summit." })).toBeVisible();
  await expect(page.getByText("Green isn’t worse. It’s a gentler pace.")).toBeVisible();
  const blue = page.getByRole("article", { name: "Four-year nursing degree (BSN)" });
  await expect(blue.getByText("Blue square")).toBeVisible();
  await expect(blue.getByText("$47,800")).toBeVisible();
  await page.getByRole("radio", { name: /Private/ }).check();
  await expect(blue.getByText("$180,000")).toBeVisible();
  await page.getByRole("radio", { name: /In-state public/ }).check();
  await expect(page.getByRole("article", { name: "Accelerated BSN" }).getByText(/Typical route for jobs at this education level/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose a trail to continue" })).toBeDisabled();
  await page.getByRole("button", { name: "Choose the blue trail" }).click();
  await page.getByRole("button", { name: "Ask the advisor" }).click();
  await expect(page.getByText("Blue is the standard full-time route.")).toBeVisible();
  await expect(page.getByText(/Standard summary built from the data/)).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("trail-map.png"), fullPage: true });
  await page.getByRole("button", { name: /Continue to semester check-in/ }).click();

  await expect(page.getByRole("heading", { name: "What to take next." })).toBeVisible();
  await page.getByLabel("Term", { exact: true }).fill("Spring 2027");
  await page.getByLabel("Paste the classes you can choose from").fill("BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits\nHIST 210 World History 3 credits");
  await page.getByRole("button", { name: "Read my list" }).click();
  await expect(page.getByLabel("Title for course 3")).toHaveValue("World History");
  await page.getByRole("checkbox", { name: "Required for my program: College Writing II" }).check();
  const advised = page.waitForRequest("**/api/v1/pathways/courses/advise");
  await page.getByRole("button", { name: "Get advice", exact: true }).click();
  const sent = (await advised).postDataJSON();
  expect(sent).toMatchObject({ soc: "29-1141.00", trail_rating: "blue", term: "Spring 2027", load_credits: 15, completed: [], skills: [] });
  expect(sent.courses[1]).toMatchObject({ id: "C2", required: true });
  await expect(page.getByRole("heading", { name: "Advice for Spring 2027" })).toBeVisible();
  await expect(page.getByText("7 credits")).toBeVisible();
  await expect(page.getByText("Saved to your plan on this device.")).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("check-in.png"), fullPage: true });

  await page.getByRole("button", { name: /Make my advisor sheet/ }).click();
  await expect(page.getByRole("heading", { name: "Take this to your advisor." })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "ENGL 102 College Writing II" })).toBeVisible();
  await expect(page.getByText("Which of these does the nursing program require before I can apply?")).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("advisor-sheet.png"), fullPage: true });

  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("careerquest.plan.v1") ?? "null"));
  expect(stored).toMatchObject({ version: 1, soc: "29-1141.00", title: "Registered Nurses", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0 });
  expect(stored.profile).toBeUndefined();
  expect(stored.checkins).toHaveLength(1);
  expect(stored.checkins[0]).toMatchObject({ term: "Spring 2027", load_credits: 15, schedule: ["ENGL 102 College Writing II", "BIOL 201 Human Anatomy"] });

  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await page.getByRole("button", { name: /Start this semester’s check-in/ }).click();
  await expect(page.getByRole("heading", { name: "Past check-ins" })).toBeVisible();
  await page.getByLabel("Term", { exact: true }).fill("Fall 2027");
  await expect(page.getByRole("heading", { name: "Since your last check-in" })).toBeVisible();
  await page.getByRole("button", { name: "CareerQuest home" }).click();
  await page.getByRole("button", { name: "Clear my saved plan" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem("careerquest.plan.v1"))).toBeNull();
  expect(errors).toEqual([]);
});

test("remember me keeps the character with the plan", async ({ page }) => {
  await quickCharacter(page, "Maya");
  await page.getByRole("checkbox", { name: /Remember me on this device/ }).check();
  await page.getByRole("button", { name: /Use this character/ }).click();
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();
  await page.getByRole("button", { name: "Choose the green trail" }).click();
  await page.getByRole("button", { name: /Continue to semester check-in/ }).click();
  await expect(page.getByRole("heading", { name: "What to take next." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome back, Maya." })).toBeVisible();
  await page.getByRole("button", { name: "See my trail map" }).click();
  await expect(page.getByRole("button", { name: "✓ Chosen trail" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Associate degree first, then bridge" }).getByRole("button", { name: "✓ Chosen trail" })).toBeVisible();
});

test("a failed image read points back to pasting", async ({ page }) => {
  await quickCharacter(page, "Maya");
  await page.getByRole("button", { name: /Use this character/ }).click();
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();
  await page.getByRole("button", { name: "Choose the blue trail" }).click();
  await page.getByRole("button", { name: /Continue to semester check-in/ }).click();
  await page.locator("#pw-image").setInputFiles({ name: "schedule.png", mimeType: "image/png", buffer: Buffer.from("not really a png") });
  await expect(page.getByRole("alert")).toContainText("Paste the list as text instead");
});
