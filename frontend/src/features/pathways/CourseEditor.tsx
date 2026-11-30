import type { Course } from "./contract";
import { nextCourseId } from "./model";

type Props = { courses: Course[]; onChange: (courses: Course[]) => void; disabled?: boolean };

/** The student's own course list: every row can be corrected, removed or marked as required. */
export function CourseEditor({ courses, onChange, disabled = false }: Props) {
  const update = (id: string, patch: Partial<Course>) => onChange(courses.map((course) => course.id === id ? { ...course, ...patch } : course));
  const credits = (value: string): number | null => {
    if (value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.min(12, Math.max(0, parsed)) : null;
  };
  return <div className="pw-courses">
    {courses.length > 0 && <div className="pw-course-head" aria-hidden="true"><span>Required</span><span>Code</span><span>Title</span><span>Credits</span><span /></div>}
    <ul>
      {courses.map((course, index) => {
        const label = course.title.trim() || `course ${index + 1}`;
        return <li key={course.id} className={course.required ? "pw-course required" : "pw-course"}>
          <label className="pw-course-required">
            <input type="checkbox" checked={course.required} disabled={disabled} onChange={(event) => update(course.id, { required: event.target.checked })}
              aria-label={`Required for my program: ${label}`} />
            <span aria-hidden="true">Required for my program</span>
          </label>
          <input className="pw-course-code" value={course.code ?? ""} disabled={disabled} maxLength={20} placeholder="Code" aria-label={`Code for ${label}`}
            onChange={(event) => update(course.id, { code: event.target.value })} />
          <input className="pw-course-title" value={course.title} disabled={disabled} maxLength={119} placeholder="Course title" aria-label={`Title for course ${index + 1}`}
            onChange={(event) => update(course.id, { title: event.target.value })} />
          <input className="pw-course-credits" type="number" min={0} max={12} step={0.5} inputMode="decimal" disabled={disabled} placeholder="–" aria-label={`Credits for ${label}`}
            value={typeof course.credits === "number" ? course.credits : ""} onChange={(event) => update(course.id, { credits: credits(event.target.value) })} />
          <button type="button" className="pw-course-remove" disabled={disabled} aria-label={`Remove ${label}`} onClick={() => onChange(courses.filter((item) => item.id !== course.id))}>Remove</button>
        </li>;
      })}
    </ul>
    <button type="button" className="text-button pw-course-add" disabled={disabled || courses.length >= 40}
      onClick={() => onChange([...courses, { id: nextCourseId(courses), code: null, title: "", credits: null, details: null, required: false }])}>+ Add a course</button>
  </div>;
}
