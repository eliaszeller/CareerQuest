import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { approvalIssues, CharacterEntry, emptyProfile, isCharacterProfile, mergeResume } from "./model";
import { validateResumeFile } from "./api";

afterEach(() => vi.unstubAllGlobals());

/** The full builder is an optional extra now ("add more about me"), reached by its own address. */
function start(resume = false) {
  window.history.replaceState(null, "", resume ? "#/resume" : "#/build");
  render(<App />);
}
/** A resume is uploaded in one place: the panel on the quick start. */
function upload(text = "SKILLS\nPython") {
  fireEvent.change(screen.getByLabelText(/choose a resume/i), { target: { files: [new File([text], "resume.txt")] } });
  fireEvent.click(screen.getByRole("checkbox", { name: /process this file/i }));
  fireEvent.click(screen.getByRole("button", { name: "Extract suggestions" }));
}
/** Answers the extraction with `body`, and confirms whatever character is sent for approval. */
function stubResume(body: unknown) {
  const fetcher = vi.fn(async (url: string | URL | Request, options?: RequestInit) => String(url).includes("/approve")
    ? { ok: true, json: async () => ({ ...JSON.parse(String(options?.body)), approval_status: "approved" }) }
    : { ok: true, json: async () => body });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
const noUploadPrompt = () => {
  expect(screen.queryByLabelText(/choose a resume/i)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Extract suggestions" })).not.toBeInTheDocument();
  expect(screen.queryByText(/have a resume|upload your resume/i)).not.toBeInTheDocument();
};
function basics() {
  fireEvent.change(screen.getByLabelText(/what should we call/i), { target: { value: "Sam" } });
  fireEvent.click(screen.getByRole("radio", { name: "High school" }));
}
function add(category: string, name: string) {
  fireEvent.click(screen.getByRole("button", { name: `+ Add ${category}` }));
  fireEvent.change(screen.getByLabelText(new RegExp(`${category} name`, "i")), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
}
const suggestion = (title: string): CharacterEntry => ({ id: crypto.randomUUID(), category: "skills", title, details: "", source: "resume", status: "suggested", evidence: `Skills: ${title}` });

describe("character editor", () => {
  it("requires basics but allows every experience section to be skipped", () => {
    start(); fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/name and choose/i);
    basics(); fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: /more than a resume/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /review my character/i }));
    expect(screen.getByText(/a name and starting point are enough/i)).toBeInTheDocument();
  });

  it("keeps classes, hobbies, projects, and interests across steps and supports undo", () => {
    start(); basics(); fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    add("class", "Biology"); add("project", "School garden");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    add("interest", "Ecology"); add("hobby", "Drawing");
    fireEvent.click(screen.getByRole("button", { name: "Remove Drawing" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: /review my character/i }));
    // Classes and Projects start collapsed; open them to see their entries.
    expect(screen.queryByRole("heading", { name: "Biology" })).not.toBeInTheDocument();
    for (const section of [/Classes/, /Projects/]) {
      const toggle = screen.getByRole("button", { name: section, expanded: false });
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
    }
    for (const title of ["Biology", "School garden", "Ecology", "Drawing"]) expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
  });

  it("protects unsaved entries and does not submit blank titles", () => {
    start(); basics(); fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Add project" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /get started/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Save entry" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("clears a draft only after explicit confirmation", () => {
    start(); basics(); fireEvent.click(screen.getByRole("button", { name: "Clear this draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep my draft" }));
    expect(screen.getByLabelText(/what should we call/i)).toHaveValue("Sam");
    fireEvent.click(screen.getByRole("button", { name: "Clear this draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, clear everything" }));
    expect(screen.getByLabelText(/what should we call/i)).toHaveValue("");
  });

  it("preserves the draft when approval fails and supports retry", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError("network"))
      .mockImplementationOnce(async (_url, options) => ({ ok: true, json: async () => ({ ...JSON.parse(options.body), approval_status: "approved" }) }));
    vi.stubGlobal("fetch", fetcher);
    start(); basics(); fireEvent.click(screen.getByRole("button", { name: /04 Review/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /reviewed my character/ }));
    fireEvent.click(screen.getByRole("button", { name: /confirm my character/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/draft is still here/i);
    fireEvent.click(screen.getByRole("button", { name: /confirm my character/i }));
    expect(await screen.findByRole("heading", { name: "You’re all set, Sam." })).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("never offers an upload in the builder", () => {
    start(); noUploadPrompt();
    basics();
    for (const step of [/02 Your story/, /03 What sparks you/, /04 Review/]) { fireEvent.click(screen.getByRole("button", { name: step })); noUploadPrompt(); }
    // With no resume in, there is nothing to replace either.
    expect(screen.queryByRole("button", { name: "Replace résumé" })).not.toBeInTheDocument();
  });

  it("sends the old resume address to the quick start, the one place a resume is uploaded", async () => {
    start(true);
    expect(await screen.findByRole("heading", { name: "Three quick questions." })).toBeInTheDocument();
    expect(screen.getByLabelText(/choose a resume/i)).toBeInTheDocument();
  });

  it("goes from the upload straight to review, never asks for the resume again, and keeps corrected entries", async () => {
    const imported = { ...emptyProfile(), name: "Imported Name", entries: [suggestion("Python"), suggestion("Excel")] };
    stubResume({ profile: imported, warnings: ["One section could not be read."] });
    start(true);
    await screen.findByRole("heading", { name: "Three quick questions." });
    fireEvent.change(screen.getByLabelText(/what should we call/i), { target: { value: "Sam" } });
    fireEvent.click(screen.getByRole("radio", { name: /^High school/ }));
    upload();
    // Straight to the review of what was pulled out, with what the student already typed kept.
    await screen.findByText(/2 suggestions pulled from your résumé/i);
    expect(screen.getByRole("heading", { name: "Make it yours." })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Sam" }).length).toBeGreaterThan(0);
    expect(screen.getByText("One section could not be read.")).toBeInTheDocument();
    noUploadPrompt();
    expect(screen.getByRole("button", { name: "Replace résumé" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /confirm my character/i })).toBeDisabled();
    // Skills starts collapsed; its heading shows how many suggestions still need review.
    const skillsToggle = screen.getByRole("button", { name: /Skills/, expanded: false });
    expect(skillsToggle).toHaveTextContent("2 to review");
    fireEvent.click(skillsToggle);
    fireEvent.click(screen.getByRole("button", { name: "Edit Python" }));
    fireEvent.change(screen.getByLabelText("Skill name"), { target: { value: "Python basics" } });
    fireEvent.click(screen.getByRole("button", { name: "Save & confirm" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Excel" }));
    expect(screen.getByText(/all entries are confirmed/i)).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Skills" });
    expect(within(section).getByRole("heading", { name: "Python basics" })).toBeInTheDocument();
    // Every step of the builder, and the confirmation after it, stay free of upload prompts.
    for (const step of [/01 Your starting point/, /02 Your story/, /03 What sparks you/, /04 Review/]) { fireEvent.click(screen.getByRole("button", { name: step })); noUploadPrompt(); }
    fireEvent.click(screen.getByRole("checkbox", { name: /reviewed my character/ }));
    fireEvent.click(screen.getByRole("button", { name: /confirm my character/i }));
    expect(await screen.findByRole("heading", { name: "You’re all set, Sam." })).toBeInTheDocument();
    noUploadPrompt();
    expect(screen.queryByText(/pathfinder/i)).not.toBeInTheDocument();
  });

  it("asks for a name and a starting point on the review when the quick start had not got to them", async () => {
    stubResume({ profile: { ...emptyProfile(), name: "Imported Name", entries: [suggestion("Python")] }, warnings: [] });
    start(true);
    await screen.findByRole("heading", { name: "Three quick questions." });
    upload();
    await screen.findByText(/1 suggestion pulled from your résumé/i);
    expect(screen.getByLabelText(/what should we call/i)).toHaveValue("Imported Name");
    fireEvent.click(screen.getByRole("radio", { name: "College" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Python" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /reviewed my character/ }));
    fireEvent.click(screen.getByRole("button", { name: /confirm my character/i }));
    expect(await screen.findByRole("heading", { name: "You’re all set, Imported Name." })).toBeInTheDocument();
  });

  it("offers only a replacement once a resume is in, back on the quick start", async () => {
    stubResume({ profile: { ...emptyProfile(), entries: [suggestion("Python")] }, warnings: [] });
    start(true);
    await screen.findByRole("heading", { name: "Three quick questions." });
    upload();
    await screen.findByText(/1 suggestion pulled from your résumé/i);
    fireEvent.click(screen.getByRole("button", { name: "Replace résumé" }));
    expect(await screen.findByRole("heading", { name: "Replace your resume." })).toBeInTheDocument();
  });

  it("rejects unsupported files before making a request", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); start(true);
    await screen.findByRole("heading", { name: "Three quick questions." });
    fireEvent.change(screen.getByLabelText(/choose a resume/i), { target: { files: [new File(["image"], "image.png")] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/PDF, DOCX, or TXT/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("shows optional career suggestions from the resume on the review", async () => {
    const career_suggestions = {
      categories: [{ category: "HEALTHCARE", label: "Healthcare", confidence: 0.81, model_version: "v1" }, { category: "FITNESS", label: "Fitness", confidence: 0.1, model_version: "v1" }],
      occupations: [{ soc: "29-1141.00", title: "Registered Nurses", score: 0.4, reason: "similar_wording" }],
      note: "Starting points to explore, not a judgment of your fit or ability.",
      source: { name: "O*NET 31.0 Database", version: "31.0", license: "CC BY 4.0", license_url: "https://creativecommons.org/licenses/by/4.0/", attribution: "Includes information from the O*NET 31.0 Database." },
    };
    stubResume({ profile: emptyProfile(), warnings: [], career_suggestions });
    start(true);
    await screen.findByRole("heading", { name: "Three quick questions." });
    upload("Nurse");
    const panel = await screen.findByRole("region", { name: /where your resume points/i });
    expect(within(panel).getByText("Healthcare")).toBeInTheDocument();
    expect(within(panel).getByText(/81% match; also Fitness/)).toBeInTheDocument();
    expect(within(panel).getByText("Registered Nurses")).toBeInTheDocument();
    expect(within(panel).getByText(/O\*NET 31.0 Database/)).toBeInTheDocument();
  });

  it("ignores an extraction that finishes after the user cancels", async () => {
    let resolve!: (value: unknown) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((done) => { resolve = done; })));
    start(true);
    await screen.findByRole("heading", { name: "Three quick questions." });
    upload("SKILLS");
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    resolve({ ok: true, json: async () => ({ profile: { ...emptyProfile(), entries: [suggestion("Stale")] }, warnings: [] }) });
    await waitFor(() => expect(screen.getByRole("button", { name: "Extract suggestions" })).toBeEnabled());
    expect(screen.getByRole("heading", { name: "Three quick questions." })).toBeInTheDocument();
    expect(screen.queryByText(/pulled from your résumé/i)).not.toBeInTheDocument();
  });
});

describe("shared character model", () => {
  it("merges without overwriting confirmed entries or duplicating reimports", () => {
    const original = { ...emptyProfile(), name: "My name", entries: [{ ...suggestion("Python"), status: "confirmed" as const }] };
    const imported = { ...emptyProfile(), name: "Another name", entries: [suggestion("Python"), suggestion("Excel")] };
    const result = mergeResume(original, imported);
    expect(result.added).toBe(1);
    expect(result.profile.entries[0].status).toBe("confirmed");
    expect(result.profile.name).toBe("My name");
    const reimported = mergeResume(result.profile, imported);
    expect(reimported.added).toBe(1);
    expect(reimported.profile.entries.map((entry) => entry.title)).toEqual(["Python", "Excel"]);
  });
  it("replaces stale unconfirmed resume suggestions on reimport", () => {
    const stale = { ...emptyProfile(), entries: [suggestion("Garbled old parse"), { ...suggestion("Manual note"), source: "manual" as const, status: "confirmed" as const }] };
    const imported = { ...emptyProfile(), entries: [suggestion("Clean new parse")] };
    const result = mergeResume(stale, imported);
    expect(result.profile.entries.map((entry) => entry.title)).toEqual(["Manual note", "Clean new parse"]);
  });
  it("requires explicit review and enforces the import capacity", () => {
    expect(approvalIssues({ ...emptyProfile(), name: "Sam", life_stage: "high_school", entries: [suggestion("Excel")] })).toHaveLength(1);
    const full = { ...emptyProfile(), entries: Array.from({ length: 200 }, (_, n) => ({ ...suggestion(`Skill ${n}`), source: "manual" as const, status: "confirmed" as const })) };
    expect(mergeResume(full, { ...emptyProfile(), entries: [suggestion("New")] }).omitted).toBe(1);
    expect(isCharacterProfile({ ...full, entries: [...full.entries, suggestion("Extra")] })).toBe(false);
  });
  it("validates file limits and response shape", () => {
    expect(validateResumeFile(new File([], "empty.txt"))).toMatch(/empty/);
    expect(validateResumeFile(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.txt"))).toMatch(/5 MB/);
    expect(isCharacterProfile(emptyProfile())).toBe(true);
    expect(isCharacterProfile({ ...emptyProfile(), entries: [null] })).toBe(false);
  });
});
