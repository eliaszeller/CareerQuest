// Generated from Pydantic. Do not edit.
export type CareerSignal = {
  // HAND-ADDED (Part 2): "Technology" | "Engineering" | "Science" | "Arts", from docs/pathways-v2.md.
  // Regenerate with scripts/export_survey_contract.py once the backend's survey gains them.
  category: "Healthcare" | "Business" | "Education" | "Military" | "Law" | "Trades" | "Political" | "Technology" | "Engineering" | "Science" | "Arts";
  score: number | null;
  answered_items: number;
  reasons: Array<string>;
};

export type Preference = {
  question_id: string;
  text: string;
  response: number | null;
};

export type SurveyResult = {
  version: "careerquest-survey-1.0";
  answered_count: number;
  not_sure_count: number;
  has_direction: boolean;
  careers: Array<CareerSignal>;
  learning: Array<Preference>;
  location: Array<Preference>;
};
