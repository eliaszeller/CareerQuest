const agreement = ["Strongly disagree", "Disagree", "Neither agree nor disagree", "Agree", "Strongly agree"] as const;

type Question = { id: string; section: string; prompt: string; options: readonly string[] };
const rated = (id: string, section: string, prompt: string): Question => ({ id, section, prompt, options: agreement });

export const questions: Question[] = [
  rated("listen", "Interpersonal skills", "I can listen carefully and explain someone else's point of view in my own words."),
  rated("explain", "Interpersonal skills", "I can adapt my explanation when someone is having trouble understanding it."),
  rated("mediate", "Interpersonal skills", "I can help people find common ground when they disagree."),
  rated("reflect", "Intrapersonal skills", "I notice when my assumptions are influencing a decision."),
  rated("persist", "Intrapersonal skills", "I can keep working toward a goal even when progress is slow."),
  rated("adapt", "Intrapersonal skills", "I adjust my approach when I get feedback or encounter a setback."),
  rated("data", "Technical skills", "I can use a table, chart, or spreadsheet to answer a practical question."),
  rated("tools", "Technical skills", "I can use tools, equipment, or software to diagnose and fix a problem."),
  rated("procedure", "Technical skills", "I can follow a detailed procedure and check that each step was done correctly."),
  { id: "energy", section: "Personality", prompt: "After a demanding day, which usually helps you recharge?", options: ["Spending time with other people", "Spending time on my own"] },
  { id: "discussion", section: "Personality", prompt: "When you have a new idea, what do you usually do first?", options: ["Think it through privately", "Talk it through with someone"] },
  { id: "information", section: "Personality", prompt: "When you first tackle an unfamiliar problem, what draws your attention?", options: ["Concrete facts and examples", "Patterns and possibilities"] },
  { id: "examples", section: "Personality", prompt: "What makes a new topic more engaging?", options: ["Connecting it to a bigger idea", "Seeing how it works in a real situation"] },
  { id: "decision", section: "Personality", prompt: "When two reasonable choices conflict, what tends to carry more weight for you?", options: ["Applying consistent criteria", "Considering what matters most to the people affected"] },
  { id: "feedback", section: "Personality", prompt: "When giving difficult feedback, where do you tend to start?", options: ["How the other person may experience it", "What the evidence says needs to change"] },
  { id: "plan", section: "Personality", prompt: "How do you prefer to start a project?", options: ["Set milestones and decide the order of work", "Keep the plan open and decide as I go"] },
  { id: "deadline", section: "Personality", prompt: "When a deadline is still far away, which feels more natural?", options: ["Explore alternatives until I need to decide", "Make decisions early and work toward them"] },
  { id: "startLearning", section: "Learning preferences", prompt: "How would you most like to start learning a new skill?", options: ["Read an explanation or study a diagram", "Talk through an example with someone", "Try a small task myself", "No preference"] },
  { id: "practice", section: "Learning preferences", prompt: "How would you choose to practice something new?", options: ["Work through a written case study", "Practice with a partner or mentor", "Use a tool, demonstration, or simulation", "No preference"] },
  { id: "review", section: "Learning preferences", prompt: "What would help you review something you just learned?", options: ["Write a short summary or draw a diagram", "Explain it aloud and discuss questions", "Repeat the task and check the result", "No preference"] },
  { id: "community", section: "Location preferences", prompt: "What type of community would you prefer to work in?", options: ["Urban", "Suburban", "Small town or rural", "No preference"] },
  { id: "workplace", section: "Location preferences", prompt: "Where would you prefer to spend most of your workweek?", options: ["At a work site or in the field", "A mix of on-site and remote", "Mostly remote", "No preference"] },
  { id: "mobility", section: "Location preferences", prompt: "How far would you consider moving for a career opportunity?", options: ["Stay within commuting distance", "Move within my region", "Move farther away", "No preference"] },
  rated("Healthcare", "Career interests", "I would enjoy helping people improve their health or navigate care."),
  rated("Business", "Career interests", "I would enjoy improving how an organization operates or serves customers."),
  rated("Education", "Career interests", "I would enjoy designing lessons, coaching learners, or helping others build skills."),
  rated("Military", "Career interests", "I would consider military service involving structured teamwork and mission support."),
  rated("Law", "Career interests", "I would enjoy interpreting rules, evaluating evidence, or helping resolve disputes."),
  rated("Trades", "Career interests", "I would enjoy building, installing, maintaining, or repairing physical systems."),
  rated("Political", "Career interests", "I would enjoy working on public policy, civic engagement, or community advocacy."),
];

type Group = "Analysts" | "Diplomats" | "Sentinels" | "Explorers";

const personalityNames: Record<string, string> = {
  INTJ: "Architect", INTP: "Logician", ENTJ: "Commander", ENTP: "Debater",
  INFJ: "Advocate", INFP: "Mediator", ENFJ: "Protagonist", ENFP: "Campaigner",
  ISTJ: "Logistician", ISFJ: "Defender", ESTJ: "Executive", ESFJ: "Consul",
  ISTP: "Virtuoso", ISFP: "Adventurer", ESTP: "Entrepreneur", ESFP: "Entertainer",
};

type Category = {
  name: string;
  skills: [string, string, string];
  groups: Group[];
  learning: number[];
  workplace: number[];
  roles: string[];
};

const categories: Category[] = [
  { name: "Healthcare", skills: ["listen", "adapt", "procedure"], groups: ["Diplomats", "Sentinels"], learning: [1, 2], workplace: [0, 1], roles: ["Registered Nurse", "Physical Therapist Assistant", "Healthcare Administrator"] },
  { name: "Business", skills: ["explain", "adapt", "data"], groups: ["Analysts", "Explorers"], learning: [0, 1, 2], workplace: [0, 1, 2], roles: ["Operations Coordinator", "Business Analyst", "Customer Success Specialist"] },
  { name: "Education", skills: ["explain", "reflect", "tools"], groups: ["Diplomats", "Sentinels"], learning: [0, 1], workplace: [0, 1, 2], roles: ["Teacher", "Instructional Designer", "Training Specialist"] },
  { name: "Military", skills: ["listen", "persist", "procedure"], groups: ["Sentinels", "Explorers"], learning: [1, 2], workplace: [0], roles: ["Logistics Specialist", "Communications Specialist", "Equipment Maintenance Technician"] },
  { name: "Law", skills: ["mediate", "persist", "procedure"], groups: ["Analysts", "Sentinels"], learning: [0, 1], workplace: [0, 1, 2], roles: ["Paralegal", "Legal Research Assistant", "Compliance Specialist"] },
  { name: "Trades", skills: ["explain", "persist", "tools"], groups: ["Sentinels", "Explorers"], learning: [2], workplace: [0], roles: ["Electrician", "HVAC Technician", "Industrial Maintenance Technician"] },
  { name: "Political", skills: ["mediate", "reflect", "data"], groups: ["Diplomats", "Analysts"], learning: [0, 1], workplace: [0, 1, 2], roles: ["Policy Analyst", "Constituent Services Representative", "Community Organizer"] },
];

export type CareerMatch = Pick<Category, "name" | "roles"> & { score: number };

export type Answers = Record<string, number>;

export function predictCareer(answers: Answers) {
  if (!questions.every(({ id, options }) => Number.isInteger(answers[id]) && answers[id] >= 0 && answers[id] < options.length)) {
    return null;
  }

  const axes = [
    ["energy", "discussion", "EI"],
    ["information", "examples", "SN"],
    ["decision", "feedback", "TF"],
    ["plan", "deadline", "JP"],
  ];
  const preferences = axes.map(([first, reversed, letters]) => {
    const votes = answers[first] + (1 - answers[reversed]);
    return votes === 1 ? letters.split("") : [letters[votes / 2]];
  });

  const possibleTypes = preferences.reduce(
    (types, letters) => types.flatMap((type) => letters.map((letter) => type + letter)),
    [""],
  );
  const groupFor = (type: string): Group => {
    if (type[1] === "N") return type[2] === "T" ? "Analysts" : "Diplomats";
    return type[3] === "J" ? "Sentinels" : "Explorers";
  };
  const groups = possibleTypes.map(groupFor);
  const learning = [answers.startLearning, answers.practice, answers.review];
  const workplace = answers.workplace;
  const mobility = answers.mobility;
  const community = questions.find(({ id }) => id === "community")!.options[answers.community];

  const matches = categories.map((category): CareerMatch => {
    const interest = answers[category.name] / 4;
    const skills = category.skills.reduce((total, id) => total + answers[id], 0) / 12;
    const personalityFit = groups.filter((group) => category.groups.includes(group)).length / groups.length;
    const learningFit = learning.reduce((total, choice) => total + (choice === 3 ? 0.5 : Number(category.learning.includes(choice))), 0) / learning.length;
    const workplaceFit = workplace === 3 ? 0.5 : Number(category.workplace.includes(workplace));
    const relocationFit = category.name === "Military" ? [0, 0.5, 1, 0.5][mobility] : 0.5;
    // Community preference guides the local search because every field has roles in multiple settings.
    const score = Math.round(50 * interest + 30 * skills + 5 * personalityFit + 5 * learningFit + 7 * workplaceFit + 3 * relocationFit);
    return { name: category.name, roles: category.roles, score };
  }).sort((a, b) => b.score - a.score);

  const type = possibleTypes.length === 1 ? possibleTypes[0] : null;
  const location = questions.filter(({ section, id }) => section === "Location preferences" && id !== "community")
    .map(({ options, id }) => options[answers[id]]);
  return {
    matches,
    type: type ? `${personalityNames[type]} (${type})` : null,
    groups: [...new Set(groups)],
    preferences: preferences.map((letters) => letters.length === 1 ? letters[0] : "×").join(""),
    location: [community, ...location].filter((label) => label !== "No preference"),
  };
}
