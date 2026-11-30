import { describe, expect, it } from "vitest";
import { buildProfileText } from "../pathways/model";
import { approvalIssues, emptyProfile, isCharacterProfile, type CharacterProfile } from "./model";
import { emptyQuickDraft, interestsText, quickStartIssues, quickStartProfile, quickStartProgress, readCredits, splitInterests, type QuickDraft } from "./quickStartModel";

const draft = (over: Partial<QuickDraft> = {}): QuickDraft => ({ ...emptyQuickDraft(), name: " Sam ", stage: "high_school", grade: 11, interests: "biology, helping people; fixing bikes\nBiology", ...over });
let counter = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

describe("the quick start's three answers", () => {
  it("splits the free text into interests, in the student's own words", () => {
    expect(splitInterests("biology, helping people; fixing bikes\nBiology")).toEqual(["biology", "helping people", "fixing bikes"]);
    expect(splitInterests("  I like  taking things apart  ")).toEqual(["I like taking things apart"]);
    expect(splitInterests("")).toEqual([]);
    expect(splitInterests(" , ;\n")).toEqual([]);
    expect(splitInterests(Array.from({ length: 30 }, (_, index) => `thing ${index}`).join(","))).toHaveLength(12);
  });

  it("builds a character the approval call accepts: name, stage, and the interests as confirmed entries", () => {
    const profile = quickStartProfile(emptyProfile(), draft(), nextId);
    expect(profile).toMatchObject({ schema_version: "2.0", name: "Sam", life_stage: "high_school", goal: "", approval_status: "draft" });
    expect(profile.entries.map((entry) => entry.title)).toEqual(["biology", "helping people", "fixing bikes"]);
    for (const entry of profile.entries) expect(entry).toMatchObject({ category: "interests", source: "manual", status: "confirmed", details: "", evidence: null });
    expect(new Set(profile.entries.map((entry) => entry.id)).size).toBe(3);
    // The same checks the server runs before it approves a character.
    expect(isCharacterProfile(profile)).toBe(true);
    expect(approvalIssues(profile)).toEqual([]);
    expect(isCharacterProfile({ ...profile, approval_status: "approved" })).toBe(true);
  });

  it("puts the interests into the profile text that ranks careers", () => {
    const profile = quickStartProfile(emptyProfile(), draft(), nextId);
    expect(buildProfileText(profile)).toBe("biology\nhelping people\nfixing bikes");
    expect(buildProfileText(quickStartProfile(emptyProfile(), draft({ interests: "" }), nextId))).toBe("");
  });

  it("is still a valid character with nothing typed for interests, and with far too much", () => {
    expect(quickStartProfile(emptyProfile(), draft({ interests: "   " }), nextId).entries).toEqual([]);
    const long = "x".repeat(400);
    const profile = quickStartProfile(emptyProfile(), draft({ name: "n".repeat(200), interests: long }), nextId);
    expect(profile.name).toHaveLength(80);
    expect(profile.entries[0].title).toHaveLength(160);
    expect(profile.entries[0].details).toBe(long);
    expect(isCharacterProfile(profile)).toBe(true);
  });

  it("keeps what the full builder added, and replaces only interests typed by hand", () => {
    const built: CharacterProfile = { ...emptyProfile(), name: "Sam", life_stage: "college", goal: "Help people.", approval_status: "approved", entries: [
      { id: "a", category: "experience", title: "Hospital volunteer", details: "", source: "manual", status: "confirmed", evidence: null },
      { id: "b", category: "interests", title: "old interest", details: "", source: "manual", status: "confirmed", evidence: null },
      { id: "c", category: "interests", title: "Public health", details: "", source: "resume", status: "confirmed", evidence: "Interests: public health" },
    ] };
    const again = quickStartProfile(built, draft({ stage: "college", collegeYear: 1, interests: "chemistry" }), nextId);
    expect(again.entries.map((entry) => entry.title)).toEqual(["Hospital volunteer", "Public health", "chemistry"]);
    expect(again).toMatchObject({ id: built.id, goal: "Help people.", life_stage: "college", approval_status: "draft" });
    expect(interestsText(built)).toBe("old interest");
  });

  it("says what is still missing, one plain sentence each", () => {
    expect(quickStartIssues(draft())).toEqual([]);
    expect(quickStartIssues(emptyQuickDraft())).toEqual(["Add a name. A first name or a nickname is enough.", "Choose where you are right now."]);
    expect(quickStartIssues(draft({ grade: null }))).toEqual(["Choose your grade."]);
    expect(quickStartIssues(draft({ stage: "college", grade: null }))).toEqual(["Choose your year in college."]);
    expect(quickStartIssues(draft({ stage: "college", collegeYear: 2, credits: "lots" }))).toEqual(["Credits completed should be a number from 0 to 240, or leave it blank."]);
    expect(quickStartIssues(draft({ stage: "workforce", grade: null }))).toEqual([]);
    expect(quickStartIssues(draft({ stage: "graduate_or_professional", grade: null }))).toEqual([]);
  });

  it("reads credits only when they are a sensible number", () => {
    expect([readCredits("45"), readCredits(" 45 "), readCredits("0"), readCredits("240"), readCredits("45.5")]).toEqual([45, 45, 0, 240, 46]);
    expect([readCredits(""), readCredits("lots"), readCredits("-3"), readCredits("241"), readCredits("1e2")]).toEqual([null, null, null, null, null]);
  });

  it("hands on the grade, or the years and credits, that the trails are priced from", () => {
    expect(quickStartProgress(draft())).toEqual({ grade: 11, years: 0, credits: null });
    expect(quickStartProgress(draft({ stage: "college", grade: null, collegeYear: 1 }))).toEqual({ grade: null, years: 1, credits: null });
    // Credits win over the year picked: they are the single source.
    expect(quickStartProgress(draft({ stage: "college", grade: null, collegeYear: 1, credits: "92" }))).toEqual({ grade: null, years: 3, credits: 92 });
    expect(quickStartProgress(draft({ stage: "workforce" }))).toEqual({ grade: null, years: null, credits: null });
    expect(quickStartProgress(draft({ stage: "graduate_or_professional" }))).toEqual({ grade: null, years: null, credits: null });
  });
});
