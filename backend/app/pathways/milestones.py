"""Milestones: what to do next on a trail, in order, with ids that never move.

A counsellor does not stop at "four years, then a licence". They say what to do this year.
Every trail therefore carries an ordered list of milestones, computed from three things:

- the stages that are left on the trail (a school stage, an admission test, an application,
  a licensing exam, a licence, training);
- the student's life stage;
- their year: the grade in high school, or completed college years.

Two are always there because every counsellor asks for them: *try it first* (shadow or
volunteer, with three questions to ask, built from the job's O*NET tasks when we have them)
and *name a backup* (pointing at the related jobs under "If this doesn't work out").

**Which** milestones a trail gets is decided here. **What they say** is fixed wording in
``data/milestones.v1.json``, with a few entries for specific occupations (nursing, consulting,
law, medicine). Nothing is written by a model. Timing is relative ("the fall of your senior
year", "before applications open"): no calendar dates, scores, fees or school names.

**Ids are stable.** An id is ``kind:key``. The key is either a fixed name ("try-it",
"aid-forms") or the stage's own key from the trail ("lsat", "apply-law-school",
"nursing-program"), never a position in the list. So a tick the student saved stays on the
same milestone when the list is recomputed, when they change where they study or live, and
when a stage ahead of it is finished and drops out.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.pathways.guidance import load, occupation_entry
from app.schemas.pathways import Milestone

KINDS = ("class", "exam", "application", "licence", "experience", "money", "backup")
UNDERGRADUATE = ("undergrad", "two_year")
MAIN_KINDS = ("school", "training", "work")
JOB_SEARCH_KEYS = ("job-search", "first-job")
STAGE_ORDER = 100  # milestones that simply follow the trail's stages start here
NEAR_YEARS = 1     # an application this many years of school or work away, or fewer, is "near"


@dataclass(frozen=True)
class MilestoneContext:
    """Who the milestones are for. Everything but the life stage is optional."""

    life_stage: str = "college"
    college_years_completed: int | None = None
    grade: int | None = None                    # 9 to 12, high school only
    soc: str | None = None
    tasks: tuple[str, ...] = ()                 # the job's O*NET tasks, most important first
    fallbacks: tuple[str, ...] = field(default=())  # titles of the backup jobs


def year_key(life_stage: str, completed: int | None, grade: int | None) -> str:
    """The student's year as the wording file names it ("hs_junior", "college_sophomore")."""
    if life_stage == "high_school":
        if grade in (9, 10):
            return "hs_early"
        return {11: "hs_junior", 12: "hs_senior"}.get(grade, "hs")
    if life_stage == "college":
        if completed is None:
            return "college"
        return ("college_first", "college_sophomore", "college_junior",
                "college_senior")[max(0, min(3, completed))]
    return "graduate" if life_stage == "graduate_or_professional" else "workforce"


def _family(when: str) -> str:
    return when.split("_")[0]


def _pick(timing: object, when: str, near: bool | None) -> str | None:
    """One timing phrase from a string or a by-year map: the exact year, then near or far,
    then the life stage, then the default."""
    if timing is None or isinstance(timing, str):
        return timing
    keys = [when]
    if near is not None:
        keys.append("near" if near else "far")
    keys += [_family(when), "default"]
    return next((timing[key] for key in keys if key in timing), None)


def _short(label: str) -> str:
    return label.split(" (")[0].split(",")[0].split(":")[0].strip()


def _fill(text: str, slots: dict[str, str]) -> str:
    for name, value in slots.items():
        text = text.replace("{" + name + "}", value)
    return text


def _next_main(stages: list[dict], index: int) -> str | None:
    """The kind of the next school, training or work stage after ``index``."""
    return next((stage["kind"] for stage in stages[index + 1:] if stage["kind"] in MAIN_KINDS),
                None)


def _years_before(stages: list[dict], index: int) -> float:
    return sum(float(stage["years"][1]) for stage in stages[:index]
               if stage["kind"] in MAIN_KINDS)


def try_it_questions(tasks: tuple[str, ...] | list[str]) -> list[str]:
    """Three questions to ask someone who does the job, built from its tasks when we have them."""
    wording = load("milestones")["questions"]
    if not tasks:
        return list(wording["without_tasks"])
    first, second, last = wording["with_tasks"]
    questions = [first.replace("{task}", tasks[0])]
    questions.append(second.replace("{task}", tasks[1]) if len(tasks) > 1
                     else wording["without_tasks"][1])
    questions.append(last)
    return questions


@dataclass
class _Item:
    id: str
    order: float
    label: str
    timing: str
    detail: str | None
    near: bool | None = None  # kept so an occupation entry's timing map resolves the same way


class _Builder:
    def __init__(self, stages: list[dict], context: MilestoneContext) -> None:
        self.data = load("milestones")
        self.stages = stages
        self.context = context
        self.when = year_key(context.life_stage, context.college_years_completed, context.grade)
        self.items: dict[str, _Item] = {}
        group = self.data["groups"].get((context.soc or "")[:2], self.data["groups"]["default"])
        self.slots = {"subjects": group["subjects"], "try_it": group["try_it"],
                      "first": context.fallbacks[0] if context.fallbacks else "",
                      "second": context.fallbacks[1] if len(context.fallbacks) > 1 else ""}

    def add(self, milestone_id: str, template: str | None = None, order: float | None = None,
            near: bool | None = None, stage: dict | None = None, timing: str | None = None,
            detail: str | None = None) -> None:
        wording = self.data["templates"][template or milestone_id]
        slots = dict(self.slots, stage=stage["label"] if stage else "")
        text = wording.get("detail") if detail is None else detail
        if stage is not None and stage.get("note") and text:
            text = f"{stage['note']} {text}"
        self.items[milestone_id] = _Item(
            id=milestone_id,
            order=wording.get("order", STAGE_ORDER) if order is None else order,
            label=_fill(wording["label"], slots),
            timing=_pick(wording.get("timing"), self.when, near) or timing or "",
            detail=_fill(text, slots) if text else None, near=near)

    def near(self, index: int) -> bool:
        """True when the stage at ``index`` is the next thing ahead: nothing but exams before
        it, or (after high school) no more than two years of school or work."""
        if all(stage["kind"] == "exam" or stage["years"][1] <= 0 for stage in self.stages[:index]):
            return True
        return (self.context.life_stage != "high_school"
                and _years_before(self.stages, index) <= NEAR_YEARS)

    def position(self, index: int, stage: dict) -> str:
        """Where a stage sits on the trail, in words."""
        wording = self.data["stage_timing"]
        if index == 0:
            return _pick(wording["first"], self.when, None) or ""
        if stage["kind"] == "application" and stage.get("overlaps"):
            # Applied for during the school, work or training stage before it, not after it.
            during = next((s for s in reversed(self.stages[:index]) if s["kind"] in MAIN_KINDS),
                          None)
            if during is not None:
                return wording["during"].replace("{previous}", _short(during["label"]))
        return wording["after"].replace("{previous}", _short(self.stages[index - 1]["label"]))


def build_milestones(stages: list[dict], context: MilestoneContext) -> list[Milestone]:
    """The ordered milestones for a trail whose remaining stages are ``stages``.

    ``stages`` are the trail engine's stage specs (each with ``key``, ``kind``, ``label``,
    ``years`` and, for school, ``cost``). Near-term steps come first, then "name a backup",
    then the later stages in the order they come on the trail.
    """
    builder = _Builder(stages, context)
    add, when = builder.add, builder.when
    high_school = context.life_stage == "high_school"
    college = context.life_stage == "college"
    school = [stage for stage in stages if stage["kind"] == "school" and stage["years"][1] > 0]
    undergraduate = any(stage.get("cost") in UNDERGRADUATE for stage in school)
    tuition = any(stage.get("cost") for stage in school)
    program = next((index for index, stage in enumerate(stages)
                    if stage["kind"] == "application" and _next_main(stages, index) == "school"),
                   None)
    program_near = builder.near(program) if program is not None else None

    # --- classes to take now ---------------------------------------------------------
    in_progress: dict | None = None
    if high_school:
        add("class:school-subjects")
        add("class:college-credit" if undergraduate else "class:career-tech")
    elif college:
        first = next((stage for stage in stages if stage["kind"] in MAIN_KINDS), None)
        if first is not None and first["kind"] == "school" \
                and first.get("cost") in UNDERGRADUATE and first["years"][1] > 0:
            in_progress = first
            add(f"class:{first['key']}", "stage:degree-plan", stage=dict(first, note=None))
    if program is not None and not high_school:
        add("class:program-requirements", near=program_near)

    # --- try it first -----------------------------------------------------------------
    questions = try_it_questions(context.tasks)
    wording = builder.data["templates"]["experience:try-it"]["detail"]
    numbered = "\n".join(f"{number}. {question}" for number, question in enumerate(questions, 1))
    add("experience:try-it",
        detail=f"{wording}\n{builder.data['questions']['intro']}\n{numbered}")

    # --- getting into a program -------------------------------------------------------
    if program is not None:
        add("application:program-list", near=program_near)
        if program_near and not high_school:
            add("application:decide-cycle")
            add("application:recommenders")
    elif college and undergraduate:
        add("application:recruiting")
        if when != "college_senior":
            add("experience:internship")

    # --- money --------------------------------------------------------------------------
    if tuition:
        add("money:aid-forms")
    elif any(stage["kind"] == "training" for stage in stages):
        add("money:training-costs")
    if high_school and school:
        add("application:first-applications")

    # --- a backup -----------------------------------------------------------------------
    backup = ("none", "one", "two")[min(2, len(context.fallbacks))]
    add("backup:name-a-backup",
        detail=builder.data["templates"]["backup:name-a-backup"]["detail"][backup])

    # --- the stages of the trail, in order ----------------------------------------------
    for index, stage in enumerate(stages):
        kind, key = stage["kind"], stage["key"]
        order = STAGE_ORDER + index
        where = builder.position(index, stage)
        if kind == "school":
            if stage is not in_progress and stage["years"][1] > 0:
                add(f"class:{key}", "stage:school", order, stage=stage, timing=where)
        elif kind == "exam":
            following = next((s["kind"] for s in stages[index + 1:] if s["kind"] != "exam"), None)
            if following in ("application", "school"):
                near = builder.near(index)
                add(f"exam:{key}", "stage:admission-exam", None if near else order, near=near,
                    stage=stage, timing=where)
            else:
                add(f"exam:{key}", "stage:exam", order, stage=stage, timing=where)
        elif kind == "application":
            if _next_main(stages, index) == "school":
                near = bool(program_near) if index == program else False
                add(f"application:{key}", "stage:program-application", None if near else order,
                    near=near, stage=stage, timing=where)
                if index == program:
                    add("money:compare-offers", order=None if near else order + 0.5)
            else:
                add(f"application:{key}", "stage:entry-application", order, stage=stage,
                    timing=where)
        elif kind == "licence":
            add(f"licence:{key}", "stage:licence", order, stage=stage, timing=where)
        elif kind == "training":
            add(f"experience:{key}", "stage:training", order, stage=stage, timing=where)
        elif kind == "work":
            if key in JOB_SEARCH_KEYS:
                add(f"application:{key}", "stage:job-search", order, stage=stage, timing=where)
            elif not (stage.get("in_field") and stage["years"][1] <= 0):
                add(f"experience:{key}", "stage:work", order, stage=stage, timing=where)

    _apply_occupation(builder, undergraduate, tuition, program is not None, program_near)
    ordered = sorted(builder.items.values(), key=lambda item: item.order)  # stable on ties
    return [Milestone(id=item.id, label=item.label, timing=item.timing,
                      kind=item.id.split(":", 1)[0], detail=item.detail) for item in ordered]


def _apply_occupation(builder: _Builder, undergraduate: bool, tuition: bool, program: bool,
                      program_near: bool | None) -> None:
    """Reword, or add, milestones for the occupations that have entries of their own."""
    entry = occupation_entry("milestones", builder.context.soc)
    if entry is None:
        return
    flags = {"undergrad": undergraduate, "school": tuition, "program_application": program,
             "near": bool(program_near), "far": program and not program_near}
    for extra in entry["milestones"]:
        existing = builder.items.get(extra["id"])
        if existing is not None:
            existing.label = _fill(extra.get("label", existing.label), builder.slots)
            existing.timing = _pick(extra.get("timing"), builder.when, existing.near) \
                or existing.timing
            existing.detail = extra.get("detail", existing.detail)
            continue
        if "order" not in extra:
            continue  # only rewords a milestone this trail does not have
        when_ok = not extra.get("when") or any(
            builder.when == name or _family(builder.when) == name for name in extra["when"])
        if not when_ok or not all(flags.get(need) for need in extra.get("needs", [])):
            continue
        builder.items[extra["id"]] = _Item(
            id=extra["id"], order=float(extra["order"]), label=extra["label"],
            timing=_pick(extra.get("timing"), builder.when, program_near) or "",
            detail=extra.get("detail"), near=program_near)
