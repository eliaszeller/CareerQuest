import { describe, expect, it } from "vitest";
import type { SurveyResult } from "./contract";
import { bestLikedField, MAX_LIKED, splitFields, toggleLiked, type NarrowGroup } from "./narrow";

const FIELDS = ["Technology", "Healthcare", "Business", "Arts", "Law", "Trades", "Science"] as const;
const result = (hasDirection: boolean): SurveyResult => ({
  version: "careerquest-survey-1.2", answered_count: 30, not_sure_count: 8, has_direction: hasDirection, note: "",
  careers: FIELDS.map((category, index) => ({ category, score: 90 - index * 10, answered_items: 3, reasons: [] })),
  learning: [], location: [], work_style: [],
});
const groups: NarrowGroup[] = [
  { field: "Technology", careers: [{ soc: "t1", title: "T one" }, { soc: "t2", title: "T two" }] },
  { field: "Healthcare", careers: [{ soc: "h1", title: "H one" }, { soc: "h2", title: "H two" }] },
  { field: "Business", careers: [{ soc: "b1", title: "B one" }] },
];

describe("narrowing the survey's fields", () => {
  it("recommends the top three fields and keeps the rest back", () => {
    const { top, rest } = splitFields(result(true));
    expect(top.map((career) => career.category)).toEqual(["Technology", "Healthcare", "Business"]);
    expect(rest).toHaveLength(4);
  });

  it("recommends nothing when the survey found no clear direction", () => {
    const { top, rest } = splitFields(result(false));
    expect(top).toEqual([]);
    expect(rest).toHaveLength(FIELDS.length);
  });

  it("likes up to three careers and unlikes on a second tap", () => {
    expect(toggleLiked([], "t1")).toEqual(["t1"]);
    expect(toggleLiked(["t1", "h1"], "t1")).toEqual(["h1"]);
    const full = ["t1", "h1", "b1"];
    expect(full).toHaveLength(MAX_LIKED);
    expect(toggleLiked(full, "h2")).toEqual(full);
  });

  it("opens the field with the most likes, the higher-ranked one on a tie", () => {
    expect(bestLikedField(groups, ["h1", "h2", "t1"])).toBe("Healthcare");
    expect(bestLikedField(groups, ["b1", "h1"])).toBe("Healthcare");
    expect(bestLikedField(groups, [])).toBe("Technology");
    expect(bestLikedField([], ["t1"])).toBeNull();
  });
});
