import "./careers.css";

/** Shown wherever hand-written guidance appears. The same sentence the server sends as guidance_note. */
export const GUIDANCE_NOTE = "General guidance written by the CareerQuest team, not an official source.";

const SOURCES = [
  {
    name: "O*NET 31.0 Database",
    by: "U.S. Department of Labor, Employment and Training Administration (USDOL/ETA)",
    url: "https://www.onetcenter.org/database.html",
    license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    use: "Occupations, alternate job titles, required and transferable skills, knowledge, software, job zones and related careers.",
    credit: "This page includes information from the O*NET 31.0 Database by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the CC BY 4.0 license. O*NET® is a trademark of USDOL/ETA. CareerQuest has modified all or some of this information. USDOL/ETA has not approved, endorsed, or tested these modifications.",
  },
  {
    name: "BLS Employment Projections and Occupational Employment and Wage Statistics",
    by: "U.S. Bureau of Labor Statistics (BLS)",
    url: "https://www.bls.gov/emp/tables.htm",
    license: "Public domain", licenseUrl: "https://www.bls.gov/bls/linksite.htm",
    use: "National pay percentiles, projected growth, yearly openings, and the typical education, experience and training needed to enter each occupation.",
    credit: "Pay, outlook and entry-education figures come from the U.S. Bureau of Labor Statistics: Employment Projections Table 1.2 and the national Occupational Employment and Wage Statistics file. BLS data is in the public domain. BLS does not publish wages above a cap, so the highest figures are shown as “at least”.",
  },
  {
    name: "Trends in College Pricing and Student Aid 2025",
    by: "College Board",
    url: "https://research.collegeboard.org/trends/college-pricing",
    license: "Cited figures", licenseUrl: "",
    use: "Published 2025–26 yearly tuition and fees by type of college, and room and board, used to price each trail.",
    credit: "College cost figures are cited from College Board, Trends in College Pricing and Student Aid 2025. They are average published (sticker) prices before financial aid, not what any one student pays. Graduate, professional and certificate costs have no single published average and are shown as estimated ranges.",
  },
  {
    name: "LinkedIn Job Postings (2023 - 2024)",
    by: "arshkon, on Kaggle",
    url: "https://www.kaggle.com/datasets/arshkon/linkedin-job-postings",
    license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    use: "Posted salary ranges, the tools employers name most, and example postings. Titles were mapped to O*NET occupations.",
    credit: "Job posting statistics derived from “LinkedIn Job Postings (2023 - 2024)” by arshkon on Kaggle, used under CC BY-SA 4.0. CareerQuest mapped titles to O*NET occupations and summarized salaries and skills; derived data is shared under the same license.",
  },
  {
    name: "Text-based Resume Filtering Tool",
    by: "Nivetha Thangaraj, Hasan Zafar and Arian Riyahivafa, on Kaggle",
    url: "https://www.kaggle.com/code/hasanz9/text-based-resume-filtering-tool",
    license: "Apache 2.0", licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
    use: "The TF-IDF resume matching approach, adapted for the resume category model and occupation matching.",
    credit: "Resume matching adapted from “Text-based Resume Filtering Tool” by Nivetha Thangaraj, Hasan Zafar and Arian Riyahivafa, under the Apache License 2.0.",
  },
  {
    name: "Resume Dataset (2,484 resumes, 24 categories)",
    by: "Public Kaggle dataset used by the notebook above",
    url: "https://www.kaggle.com/code/hasanz9/text-based-resume-filtering-tool",
    license: "License not stated", licenseUrl: "",
    use: "Training the resume category model for this class project. The data and trained model are not redistributed.",
    credit: "Resume categories learned from the public Kaggle Resume Dataset, credited to its Kaggle publisher.",
  },
];

export function Sources({ onBack }: { onBack: () => void }) {
  return <main id="main" className="cq-sources">
    <button className="back-button" type="button" onClick={onBack}>← Back</button>
    <h1>Data sources and credits</h1>
    <p>CareerQuest grounds its career facts in the public data below. Explanations and answers are built from those facts only, either by a language model or by a standard template, and each one says which. Each point links to the facts it uses. When the class model server is used, the app tells you what is sent before the first request. Your resume text is never stored.</p>
    {SOURCES.map((source) => <section key={source.name} aria-labelledby={`src-${source.name}`}>
      <h2 id={`src-${source.name}`}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></h2>
      <p className="cq-sources-meta">{source.by} · {source.licenseUrl ? <a href={source.licenseUrl} target="_blank" rel="noreferrer">{source.license}</a> : source.license}</p>
      <p><strong>Used for:</strong> {source.use}</p>
      <blockquote>{source.credit}</blockquote>
    </section>)}
    <section aria-labelledby="src-guidance">
      <h2 id="src-guidance">Majors, milestones and who to ask</h2>
      <p className="cq-sources-meta">Written by the CareerQuest team · not an official source</p>
      <p><strong>Used for:</strong> The majors that commonly lead to a job, the milestones in My plan, and the “who to ask” list that sends a question to the right office.</p>
      <blockquote>{GUIDANCE_NOTE} It comes from widely published practice and has no scores, fees, school names or calendar dates in it, because those belong to schools, testing bodies and state boards. Treat it as a checklist to take to your school counsellor, academic advisor or the program itself, and confirm every step with them.</blockquote>
    </section>
    <p className="cq-market-note">Educational guidance, not a guarantee of career outcomes. Pay figures describe national wages or posted salaries, not offers.</p>
  </main>;
}
