// Generated from Pydantic. Do not edit.
export type CareerSignal = {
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
  version: "careerquest-survey-1.2";
  answered_count: number;
  not_sure_count: number;
  has_direction: boolean;
  note: string;
  careers: Array<CareerSignal>;
  learning: Array<Preference>;
  location: Array<Preference>;
  work_style: Array<Preference>;
};
