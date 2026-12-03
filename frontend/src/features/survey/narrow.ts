// "Narrow it down": after the survey names three fields, the student taps the example careers
// that sound interesting. This file holds the choosing rules, apart from the screen.
import type { SurveyResult } from "./contract";

/** How many fields the results recommend. The rest wait under a disclosure. */
export const TOP_FIELDS = 3;
/** How many careers can be liked: the destination screen compares up to three side by side. */
export const MAX_LIKED = 3;

export type FieldName = SurveyResult["careers"][number]["category"];
export type NarrowGroup = { field: FieldName; careers: Array<{ soc: string; title: string }> };

/** The recommended fields, strongest first, and the others. With no clear direction nothing is recommended. */
export function splitFields(result: SurveyResult): { top: SurveyResult["careers"]; rest: SurveyResult["careers"] } {
  if (!result.has_direction) return { top: [], rest: result.careers };
  return { top: result.careers.slice(0, TOP_FIELDS), rest: result.careers.slice(TOP_FIELDS) };
}

/** Like or unlike a career. A fourth like is ignored: three is what fits side by side. */
export function toggleLiked(liked: readonly string[], soc: string): string[] {
  if (liked.includes(soc)) return liked.filter((item) => item !== soc);
  return liked.length >= MAX_LIKED ? [...liked] : [...liked, soc];
}

/**
 * The field with the most liked careers. A tie goes to the field the survey ranked higher, and
 * with nothing liked it is the survey's first field. Null only when there are no groups.
 */
export function bestLikedField(groups: readonly NarrowGroup[], liked: readonly string[]): FieldName | null {
  let best: FieldName | null = null;
  let most = -1;
  for (const group of groups) {
    const count = group.careers.filter((career) => liked.includes(career.soc)).length;
    if (count > most) { best = group.field; most = count; }
  }
  return best;
}
