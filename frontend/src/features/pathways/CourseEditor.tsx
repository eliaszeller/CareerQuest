import type { Course, LoadUnit } from "./contract";
import { MAX_COURSES, nextCourseId } from "./model";

type Props = {
  courses: Course[];
  onChange: (courses: Course[]) => void;
  /** "classes" for a high-school list: no course codes and no credits to fill in. */
  unit: LoadUnit;
};

/** The student's own list: every row can be corrected, removed or marked as required. */
export function CourseEditor({ courses, onChange, unit }: Props) {
  const simple = unit === "classes";
  const noun = simple ? "class" : "course";
  const requiredLabel = simple ? "My school requires it" : "Required for my program";
  const update = (id: string, patch: Partial<Course>) => onChange(courses.map((course) => course.id === id ? { ...course, ...patch } : course));
  const credits = (value: string): number | null => {
    if (value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.min(12, Math.max(0, parsed)) : null;
  };
  return <div className={simple ? "pw-courses pw-courses-simple" : "pw-courses"}>
    {courses.length > 0 && <div className="pw-course-head" aria-hidden="true"><span>Required</span>{!simple && <span>Code</span>}<span>{simple ? "Class" : "Title"}</span>{!simple && <span>Credits</span>}<span /></div>}
    <ul>
      {courses.map((course, index) => {
        const label = course.title.trim() || `${noun} ${index + 1}`;
        return <li key={course.id} className={course.required ? "pw-course required" : "pw-course"}>
          <label className="pw-course-required">
            <input type="checkbox" checked={course.required} onChange={(event) => update(course.id, { required: event.target.checked })}
              aria-label={`${requiredLabel}: ${label}`} />
            <span aria-hidden="true">{requiredLabel}</span>
          </label>
          {!simple && <input className="pw-course-code" value={course.code ?? ""} maxLength={20} placeholder="Code" aria-label={`Code for ${label}`}
            onChange={(event) => update(course.id, { code: event.target.value })} />}
          <input className="pw-course-title" value={course.title} maxLength={119} placeholder={simple ? "Class name" : "Course title"} aria-label={`Title for ${noun} ${index + 1}`}
            onChange={(event) => update(course.id, { title: event.target.value })} />
          {!simple && <input className="pw-course-credits" type="number" min={0} max={12} step={0.5} inputMode="decimal" placeholder="–" aria-label={`Credits for ${label}`}
            value={typeof course.credits === "number" ? course.credits : ""} onChange={(event) => update(course.id, { credits: credits(event.target.value) })} />}
          <button type="button" className="pw-course-remove" aria-label={`Remove ${label}`} onClick={() => onChange(courses.filter((item) => item.id !== course.id))}>Remove</button>
        </li>;
      })}
    </ul>
    <button type="button" className="text-button pw-course-add" disabled={courses.length >= MAX_COURSES}
      onClick={() => onChange([...courses, { id: nextCourseId(courses), code: null, title: "", credits: null, details: null, required: false }])}>+ Add a {noun}</button>
  </div>;
}
