import { expect, Page, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockPathways, quickStart } from "./pathways-mocks";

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

/** From the destination screen to the check-in, on the given trail. */
async function toCheckin(page: Page, color = "blue") {
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();
  await page.getByRole("button", { name: `Choose the ${color} trail` }).click();
  await page.getByRole("button", { name: /Continue to this term’s check-in/ }).click();
  await page.getByRole("button", { name: /Cross the start line/ }).click();
  await expect(page.getByRole("heading", { name: "What to take next." })).toBeVisible();
}

test("quick start, destination, trail map, check-in, My plan, the chat, and coming back", async ({ page }, info) => {
  test.setTimeout(120000); // Multiple full-page audits and reloads in this complete journey.
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  // Nothing in the app may fall back on a browser dialog (no "leave site?" prompt, no window.confirm).
  page.on("dialog", (dialog) => { errors.push(`dialog: ${dialog.message()}`); void dialog.accept(); });
  await quickStart(page, "Maya");
  await expect(page).toHaveURL(/#\/destination$/);
  await expect(page.getByRole("heading", { name: "Choose your destination." })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Registered Nurses" })).toBeVisible();
  await expect(page.getByText("at least $239K")).toBeVisible();
  // Optional inputs wait under one closed "Refine": the default view is search, fields and results.
  await expect(page.getByLabel(/Pay I’m aiming for/)).toHaveCount(0);
  await page.getByRole("button", { name: /Refine/ }).click();
  await expect(page.getByRole("checkbox", { name: /Remember me on this device/ })).not.toBeChecked();
  const searched = page.waitForRequest((request) => request.url().endsWith("/pathways/destinations") && request.postDataJSON().query === "nurse");
  await page.getByLabel("Search for a job").fill("nurse");
  expect((await searched).postDataJSON()).toMatchObject({ query: "nurse", profile_text: "biology\nhelping people", limit: 12 });
  // Shortlist two careers and compare them side by side.
  await page.getByRole("button", { name: "Compare Registered Nurses" }).click();
  await page.getByRole("button", { name: "Compare General Internal Medicine Physicians" }).click();
  await expect(page.getByRole("table").getByRole("rowheader", { name: "Tuition and fees" })).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("destination.png"), fullPage: true });
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();

  await expect(page.getByRole("heading", { name: "Trails to the summit." })).toBeFocused();
  await expect(page).toHaveURL(/#\/trails$/);
  await expect(page.getByText("Green isn’t worse. It’s a gentler pace.")).toBeVisible();
  await expect(page.getByText("in-state public, living on campus, 1 year of college done")).toBeVisible();
  const blue = page.getByRole("article", { name: "Four-year nursing degree (BSN)" });
  await expect(blue.getByText("Blue square")).toBeVisible();
  await expect(blue.getByText("$47,800")).toBeVisible();
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("radio", { name: /Private/ }).check();
  await expect(blue.getByText("$180,000")).toBeVisible();
  await page.getByRole("radio", { name: /In-state public/ }).check();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Choose a trail to continue" })).toBeDisabled();
  await page.getByRole("button", { name: "Choose the blue trail" }).click();
  await page.getByRole("button", { name: "Balanced", exact: true }).click();
  await page.getByRole("button", { name: "Ask the advisor" }).click();
  await expect(page.getByText("Blue is the standard full-time route.")).toBeVisible();
  await page.getByRole("button", { name: /About this job/ }).click();
  await expect(page.getByRole("heading", { name: "Majors that commonly lead here" })).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("trail-map.png"), fullPage: true });
  await page.getByRole("button", { name: /Continue to this term’s check-in/ }).click();
  await page.getByRole("button", { name: /Cross the start line/ }).click();

  await expect(page.getByRole("heading", { name: "What to take next." })).toBeFocused();
  await expect(page).toHaveURL(/#\/checkin$/);
  await page.getByRole("textbox", { name: "Credits completed", exact: true }).fill("32");
  await expect(page.getByText("26% of this trail’s 120 credits done: 32 finished, 88 to go.")).toBeVisible();
  await page.getByLabel("Term", { exact: true }).fill("Spring 2027");
  await page.getByLabel("Paste the classes you can choose from").fill("BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits\nHIST 210 World History 3 credits");
  await page.getByRole("button", { name: "Read my list" }).click();
  await expect(page.getByLabel("Title for course 3")).toHaveValue("World History");
  await page.getByRole("checkbox", { name: "Required for my program: College Writing II" }).check();
  // A reload keeps the check-in exactly as it was.
  await page.reload();
  await expect(page.getByLabel("Title for course 3")).toHaveValue("World History");
  await expect(page.getByRole("checkbox", { name: "Required for my program: College Writing II" })).toBeChecked();
  const advised = page.waitForRequest("**/api/v1/pathways/courses/advise");
  await page.getByRole("button", { name: "Get advice", exact: true }).click();
  const sent = (await advised).postDataJSON();
  expect(sent).toMatchObject({ soc: NURSE, trail_rating: "blue", term: "Spring 2027", load: 15, load_unit: "credits", life_stage: "college", completed: [], skills: [] });
  expect(sent.courses[1]).toMatchObject({ id: "C2", required: true });
  await expect(page.getByRole("heading", { name: "Advice for Spring 2027" })).toBeVisible();
  await expect(page.getByText("Saved to your plan on this device.")).toBeVisible();
  // "Who to ask" starts folded.
  await page.locator("summary").filter({ has: page.getByRole("heading", { name: "Who to ask", exact: true }) }).click();
  await expect(page.getByText("Which of these does the nursing program require before I can apply?")).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("check-in.png"), fullPage: true });

  await page.getByRole("button", { name: /Go to my plan/ }).click();
  await expect(page.getByRole("heading", { name: "Maya’s plan." })).toBeFocused();
  await expect(page).toHaveURL(/#\/plan$/);
  await expect(page.getByRole("heading", { name: "Before your next check-in: three things" })).toBeVisible();
  // Secondary sections start folded: open "This term" to see the schedule.
  await page.locator("summary").filter({ has: page.getByRole("heading", { name: "This term", exact: true }) }).click();
  await expect(page.getByText("ENGL 102 College Writing II")).toBeVisible();
  await page.getByRole("button", { name: /^Turn over Step 1 of 7:/ }).click();
  await page.getByRole("checkbox", { name: "Finish the nursing prerequisites", exact: true }).first().press("Space");
  await expect(page.getByText("1 of 7 done")).toBeVisible();
  // The climb: the same tick shows on the mountain, each marker is a button, and Sherpa John has a tip.
  const climb = page.getByRole("region", { name: "The climb" });
  await expect(climb.getByText("1 of 7 steps done")).toBeVisible();
  await expect(climb.getByRole("heading", { name: /^Next up:/ })).toBeVisible();
  await climb.getByRole("button", { name: "See the whole mountain" }).click();
  await climb.getByRole("button", { name: /^Camp, School:/ }).first().click();
  await expect(climb.getByText("Camp · School")).toBeVisible();
  // Other trails are not drawn on the mountain: switching trails is on the trail map.
  await expect(climb.getByRole("button", { name: /Another trail/ })).toHaveCount(0);
  await climb.getByRole("button", { name: "Back to what’s next" }).click();
  await climb.getByRole("button", { name: "Back to my spot" }).click();
  await climb.getByRole("button", { name: "Ask Sherpa John for a tip" }).click();
  const tip = page.getByRole("region", { name: "Sherpa John’s tip" });
  await expect(tip.getByRole("button", { name: "Another tip" })).toBeVisible();
  await expect(page.getByText(/general guidance written by the CareerQuest team/)).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: info.outputPath("my-plan.png"), fullPage: true });

  // "Ask about my plan": six ready-made questions; no box for typed questions while the model is off.
  await page.getByRole("button", { name: "Ask about my plan" }).click();
  const drawer = page.getByRole("dialog", { name: "Ask about my plan" });
  await drawer.getByRole("button", { name: "What will I really pay?" }).click();
  await expect(drawer.getByText("The prices on your trail are sticker prices, before grants and scholarships.")).toBeVisible();
  await expect(drawer.getByText(/The financial aid office:/)).toBeVisible();
  await expect(drawer.getByText(/No language model was used/)).toBeVisible();
  await expect(drawer.getByRole("textbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);

  const stored = await savedPlans(page);
  expect(stored).toMatchObject({ version: 2, active: NURSE });
  expect(stored.profile).toBeUndefined();
  expect(stored.plans[NURSE]).toMatchObject({ soc: NURSE, trail_id: "blue", study: "public_in_state", living: "campus", life_stage: "college", college_years_completed: 1, credits_completed: 32, milestones_done: ["class-prereqs"] });
  expect(stored.plans[NURSE].checkins[0]).toMatchObject({ term: "Spring 2027", load_credits: 15, schedule: ["BIOL 201 Human Anatomy", "ENGL 102 College Writing II"] });

  // A returning student who opens the site lands on My plan, with the tick still there.
  await page.goto("about:blank");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Maya’s plan." })).toBeVisible();
  await expect(page.getByText("1 of 7 done")).toBeVisible();
  await page.getByRole("button", { name: "CareerQuest home" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await page.getByRole("button", { name: "Clear my saved plan" }).click();
  const confirm = page.getByRole("group", { name: "Confirm removing this plan" });
  await expect(confirm).toContainText("its 1 check-in (Spring 2027)");
  await confirm.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toHaveCount(0);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PLANS_KEY)).toBeNull();
  expect(errors).toEqual([]);
});

test("remember me keeps the character with the plan", async ({ page }) => {
  await quickStart(page, "Maya");
  await page.getByRole("button", { name: /Refine/ }).click();
  await page.getByRole("checkbox", { name: /Remember me on this device/ }).check();
  await toCheckin(page, "green");
  expect((await savedPlans(page)).profile).toMatchObject({ name: "Maya", approval_status: "approved" });
  // A new tab has no work in progress of its own: the character comes back from the saved plan.
  const later = await page.context().newPage();
  await mockPathways(later);
  await later.goto("/");
  await expect(later.getByRole("heading", { name: "Maya’s plan." })).toBeVisible();
  await later.close();
});

test("a failed image read points back to pasting", async ({ page }) => {
  await quickStart(page, "Maya");
  await toCheckin(page);
  await page.locator("#pw-image").setInputFiles({ name: "schedule.png", mimeType: "image/png", buffer: Buffer.from("not really a png") });
  await expect(page.getByRole("alert")).toContainText("Paste the list as text instead");
});

test("a link to a later step goes to the quick start, and a missing career is a normal error", async ({ page }) => {
  await page.goto("/#/checkin");
  await expect(page.getByRole("heading", { name: "Three quick questions." })).toBeVisible();
  await expect(page.getByText("Three quick questions first. They’re where every plan starts.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#\/start$/);
  await accessible(page);

  await page.goto("/#/no-such-screen");
  await expect(page.getByRole("heading", { name: /Pick a destination/ })).toBeVisible();
  await expect(page.getByText("That page doesn’t exist, so we’ve brought you to the start.", { exact: true })).toBeVisible();

  // A saved plan whose career has gone from the data: My plan does not open.
  await page.evaluate(([key, soc]) => window.localStorage.setItem(key, JSON.stringify({ version: 2, active: soc, plans: { [soc]: {
    saved_at: "2026-09-01T12:00:00.000Z", soc, title: "Lamplighters", trail_id: "blue", study: "public_in_state", living: "campus", life_stage: "college", college_years_completed: 0,
    milestones_done: [], shortlist: [], checkins: [],
  } } })), [PLANS_KEY, "99-9999.00"]);
  await page.route("**/api/v1/pathways/trails", (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "No O*NET occupation has that code." }) }));
  await page.goto("about:blank");
  await page.goto("/#/plan");
  await expect(page.getByRole("heading", { name: "We can’t find this career in the career data." })).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Pick another destination" }).click();
  await expect(page.getByRole("heading", { name: "Choose your destination." })).toBeVisible();
});

test("a reply of the wrong shape and an unreachable server are ordinary errors with a way back", async ({ page }) => {

  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await quickStart(page, "Maya");
  await page.getByRole("button", { name: "Choose Registered Nurses" }).click();
  await page.getByRole("button", { name: /See the trails to Registered Nurses/ }).click();
  await page.getByRole("button", { name: "Choose the blue trail" }).click();
  await page.getByRole("button", { name: "Fastest", exact: true }).click();

  let advisorReply: "empty" | "offline" | "real" = "empty";
  await page.route("**/api/v1/pathways/advisor", (route) => advisorReply === "empty" ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
    : advisorReply === "offline" ? route.abort("connectionrefused") : route.fallback());
  await page.getByRole("button", { name: "Ask the advisor" }).click();
  await expect(page.getByRole("alert")).toContainText("Something went wrong while comparing the trails.");
  advisorReply = "offline";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toContainText("We can’t reach the CareerQuest server.");
  advisorReply = "real";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Blue is the standard full-time route.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});
