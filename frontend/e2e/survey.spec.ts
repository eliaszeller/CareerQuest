import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import catalog from "../src/features/survey/catalog.json" with { type: "json" };

const SECTIONS = catalog.sections.length;
const QUESTIONS = catalog.questions.length;

test("survey preserves responses, shows every direction, and supports review", async ({ page }, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Career survey", exact: true }).click();
  await expect(page.getByRole("img", { name: /John Business/ })).toBeVisible();
  await page.getByRole("button", { name: "Next section" }).click();
  await expect(page.getByRole("alert")).toContainText("Choose a response");
  for (let section = 0; section < SECTIONS; section++) {
    // Every statement gets Neutral; an either/or question has no Neutral, so it gets its first option.
    const groups = page.locator("fieldset.survey-question");
    for (let q = 0; q < await groups.count(); q++) {
      const neutral = groups.nth(q).getByRole("radio", { name: "Neutral", exact: true });
      await (await neutral.count() ? neutral : groups.nth(q).getByRole("radio").first()).check();
    }
    if (section === 0) {
      await page.getByRole("button", { name: "Back to where I was" }).click();
      await page.getByRole("button", { name: "Career survey", exact: true }).click();
      await expect(page.getByRole("radio", { name: "Neutral", exact: true }).first()).toBeChecked();
      expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
      await page.screenshot({ path: info.outputPath("survey-questions.png"), fullPage: true });
    }
    await page.getByRole("button", { name: section === SECTIONS - 1 ? "See my directions" : "Next section" }).click();
  }
  await expect(page.getByRole("heading", { name: "Your next directions." })).toBeVisible();
  await expect(page.getByRole("heading", { name: /no clear direction yet/ })).toBeVisible();
  // Seven fields today; eleven once the backend adds Technology, Engineering, Science and Arts.
  expect(await page.locator(".survey-career").count()).toBeGreaterThanOrEqual(7);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("survey-results.png"), fullPage: true });
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download my survey" }).click();
  expect((await downloadEvent).suggestedFilename()).toBe("careerquest-survey.json");
  await page.getByRole("button", { name: "Review my answers" }).click();
  await expect(page.getByRole("radio", { name: "Neutral", exact: true }).first()).toBeChecked();
  for (let section = 0; section < SECTIONS; section++) {
    await page.locator("fieldset").first().getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: section === SECTIONS - 1 ? "See my directions" : "Next section" }).click();
  }
  await expect(page.getByText(`${QUESTIONS - SECTIONS} rated · ${SECTIONS} marked not sure`)).toBeVisible();
  // The work-style answers come back in the words of the option chosen, not as a type.
  await page.getByText("How you like to work, learn and live").click();
  await expect(page.getByRole("heading", { name: "How you like to work" })).toBeVisible();
  await page.getByRole("button", { name: "Explore Education" }).click();
  await expect(page.getByText("Exploring Education.", { exact: true })).toBeVisible();
  // A newcomer answers the three quick questions, then lands on the field they picked.
  await expect(page.getByRole("heading", { name: "Three quick questions." })).toBeVisible();
  await page.getByLabel(/What should we call you/).fill("Taylor");
  await page.getByRole("radio", { name: /^High school/ }).check();
  await page.getByRole("button", { name: "Grade 11", exact: true }).click();
  await page.getByRole("button", { name: /Show me careers/ }).click();
  await expect(page.getByRole("heading", { name: "Choose your destination." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Education", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Education careers" })).toBeVisible();
});
