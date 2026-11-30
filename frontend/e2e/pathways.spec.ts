import { expect, Page, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockPathways, quickCharacter } from "./pathways-mocks";

async function accessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

const PLANS_KEY = "careerquest.plans.v2";
const NURSE = "29-1141.00";
const savedPlans = (page: Page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null"), PLANS_KEY);

test.beforeEach(async ({ page }) => {
  await page.route(/https:\/\/(fonts\.googleapis|fonts\.gstatic)/, (route) => route.abort());
  await mockPathways(page);
  await page.goto("/");
});

test("destination, trail map, check-in, advisor sheet, and coming back", async ({ page }, info) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  // Nothing in the app may fall back on a browser dialog (no "leave site?" prompt, no window.confirm).
  page.on("dialog", (dialog) => { errors.push(`dialog: ${dialog.message()}`); void dialog.accept(); });
  await quickCharacter(page, "Maya");
  await expect(page).toHaveURL(/#\/character$/);
  await expect(page.getByRole("checkbox", { name: /Remember me on this device/ })).not.toBeChecked();
  await page.getByRole("button", { name: /Use this character/ }).click();

  await expect(page.getByRole("heading", { name: "Choose your destination." })).toBeFocused();
  await expect(page).toHaveURL(/#\/destination$/);
  await expect(page.getByRole("heading", { name: "Registered Nurses" })).toBeVisible();
  await expect(page.getByRole("group", { name: /What matters most/ }).getByRole("button", { pressed: true })).toHaveCount(0);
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

  await expect(page.getByRole("heading", { name: "Trails to the summit." })).toBeFocused();
  await expect(page).toHaveURL(/#\/trails$/);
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
  // No leaning is chosen for the student, so the advisor cannot be asked until they pick one.
  await expect(page.getByRole("button", { name: "Ask the advisor" })).toBeDisabled();
  await page.getByRole("button", { name: "Balanced", exact: true }).click();
  const asked = page.waitForRequest("**/api/v1/pathways/advisor");
  await page.getByRole("button", { name: "Ask the advisor" }).click();
  expect((await asked).postDataJSON()).toMatchObject({ preference: "balanced", priorities: [] });
  await expect(page.getByText("Blue is the standard full-time route.")).toBeVisible();
  await expect(page.getByText(/Standard summary built from the data/)).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("trail-map.png"), fullPage: true });
  await page.getByRole("button", { name: /Continue to semester check-in/ }).click();

  await expect(page.getByRole("heading", { name: "What to take next." })).toBeFocused();
  await expect(page).toHaveURL(/#\/checkin$/);
  await page.getByLabel("Term", { exact: true }).fill("Spring 2027");
  await page.getByLabel("Paste the classes you can choose from").fill("BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits\nHIST 210 World History 3 credits");
  await page.getByRole("button", { name: "Read my list" }).click();
  await expect(page.getByLabel("Title for course 3")).toHaveValue("World History");
  await page.getByRole("checkbox", { name: "Required for my program: College Writing II" }).check();

  // A reload keeps the check-in exactly as it was, and Back and Forward move between steps.
  await page.reload();
  await expect(page.getByRole("heading", { name: "What to take next." })).toBeVisible();
  await expect(page.getByLabel("Title for course 3")).toHaveValue("World History");
  await expect(page.getByRole("checkbox", { name: "Required for my program: College Writing II" })).toBeChecked();
  await expect(page.getByLabel("Paste the classes you can choose from")).toHaveValue(/HIST 210 World History/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Trails to the summit." })).toBeVisible();
  await expect(page.getByRole("article", { name: "Four-year nursing degree (BSN)" }).getByRole("button", { name: "✓ Chosen trail" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "What to take next." })).toBeVisible();
  await expect(page.getByLabel("Title for course 3")).toHaveValue("World History");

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

  const stored = await savedPlans(page);
  expect(stored).toMatchObject({ version: 2, active: NURSE });
  expect(stored.profile).toBeUndefined();
  expect(stored.plans[NURSE]).toMatchObject({ soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0 });
  expect(stored.plans[NURSE].checkins).toHaveLength(1);
  expect(stored.plans[NURSE].checkins[0]).toMatchObject({ term: "Spring 2027", load_credits: 15, schedule: ["ENGL 102 College Writing II", "BIOL 201 Human Anatomy"] });
  expect(await page.evaluate(() => window.localStorage.getItem("careerquest.plan.v1"))).toBeNull();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Take this to your advisor." })).toBeVisible();
  await expect(page).toHaveURL(/#\/sheet$/);
  await expect(page.getByRole("rowheader", { name: "ENGL 102 College Writing II" })).toBeVisible();
  await page.getByRole("button", { name: "CareerQuest home" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await page.getByRole("button", { name: /Start this semester’s check-in/ }).click();
  await expect(page.getByRole("heading", { name: "Past check-ins" })).toBeVisible();
  await page.getByLabel("Term", { exact: true }).fill("Fall 2027");
  await expect(page.getByRole("heading", { name: "Since your last check-in" })).toBeVisible();
  await page.getByRole("button", { name: "CareerQuest home" }).click();
  await page.getByRole("button", { name: "Clear my saved plan" }).click();
  const confirm = page.getByRole("group", { name: "Confirm removing this plan" });
  await expect(confirm).toContainText("Remove your Registered Nurses plan from this device?");
  await expect(confirm).toContainText("its 1 check-in (Spring 2027)");
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await accessible(page);
  await confirm.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toHaveCount(0);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PLANS_KEY)).toBeNull();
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
  expect((await savedPlans(page)).profile).toMatchObject({ name: "Maya", approval_status: "approved" });
  // A new tab has no work in progress of its own: the character comes back from the saved plan.
  const later = await page.context().newPage();
  await mockPathways(later);
  await later.goto("/");
  await expect(later.getByRole("heading", { name: "Welcome back, Maya." })).toBeVisible();
  await later.getByRole("button", { name: "See my trail map" }).click();
  await expect(later.getByRole("article", { name: "Associate degree first, then bridge" }).getByRole("button", { name: "✓ Chosen trail" })).toBeVisible();
  await later.close();
  await page.reload();
  await expect(page.getByRole("heading", { name: "What to take next." })).toBeVisible();
  await page.getByRole("button", { name: "CareerQuest home" }).click();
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

test("a link to a later step goes to the earliest step still to do, and a missing career is a normal error", async ({ page }) => {
  await page.goto("/#/checkin");
  await expect(page.getByRole("heading", { name: "How would you like to build your character?" })).toBeVisible();
  await expect(page.getByText("Build your character first. It’s where every plan starts.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#\/start$/);
  await accessible(page);

  await page.goto("/#/no-such-screen");
  await expect(page.getByRole("heading", { name: /Build your character/ })).toBeVisible();
  await expect(page.getByText("That page doesn’t exist, so we’ve brought you to the start.", { exact: true })).toBeVisible();

  // A saved plan whose career has gone from the data: the check-in does not open.
  await page.evaluate(([key, soc]) => window.localStorage.setItem(key, JSON.stringify({ version: 2, active: soc, plans: { [soc]: {
    saved_at: "2026-09-01T12:00:00.000Z", soc, title: "Lamplighters", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0, checkins: [],
  } } })), [PLANS_KEY, "99-9999.00"]);
  await page.route("**/api/v1/pathways/trails", (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "No O*NET occupation has that code." }) }));
  // Opened fresh, as from a bookmark: the link leads to the saved plan.
  await page.goto("about:blank");
  await page.goto("/#/checkin");
  await expect(page.getByRole("heading", { name: "We can’t find this career in the career data." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What to take next." })).toHaveCount(0);
  await accessible(page);
  await page.getByRole("button", { name: "Pick another destination" }).click();
  await expect(page.getByRole("heading", { name: "Choose your destination." })).toBeVisible();
});

test("a reply of the wrong shape and an unreachable server are ordinary errors with a way back", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await quickCharacter(page, "Maya");
  await page.getByRole("button", { name: /Use this character/ }).click();
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();
  await page.getByRole("button", { name: "Choose the blue trail" }).click();
  await page.getByRole("button", { name: "Fastest", exact: true }).click();

  let advisorReply: "empty" | "offline" | "real" = "empty";
  await page.route("**/api/v1/pathways/advisor", (route) => advisorReply === "empty" ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
    : advisorReply === "offline" ? route.abort("connectionrefused") : route.fallback());
  await page.getByRole("button", { name: "Ask the advisor" }).click();
  await expect(page.getByRole("alert")).toContainText("Something went wrong while comparing the trails.");
  await expect(page.getByRole("article", { name: "Four-year nursing degree (BSN)" })).toBeVisible();
  advisorReply = "offline";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toContainText("We can’t reach the CareerQuest server.");
  await accessible(page);
  advisorReply = "real";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Blue is the standard full-time route.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});
