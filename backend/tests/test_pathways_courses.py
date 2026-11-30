"""Semester check-in advice: relevance, the schedule, and the model's verdicts (fake model).

Reading a course list is tested in tests/test_pathways_course_reader.py; the stress-test
bypass replies are in tests/test_pathways_grounding.py.
"""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.pathways.courses import (
    advise_courses,
    build_schedule,
    course_builds,
    course_links,
    default_pace,
    fact_ids,
    occupation_names,
    questions_for,
    subject_of,
    template_pick,
    validate_picks,
)
from app.pathways.plan import credit_pace
from app.repositories.careers import CareerRepository
from app.schemas.pathways import Course, CourseAdvice, CourseAdviceRequest, CoursePick
from app.services.text_model import TextModelUnavailable

OFF = SimpleNamespace(text_model_url="", text_model_name="none")
ON = SimpleNamespace(text_model_url="http://model.test", text_model_name="fake-model")
RN, EL, DS = "29-1141.00", "47-2111.00", "15-2051.00"
DATA = Path(__file__).resolve().parents[1] / "app" / "data"


def never(*args, **kwargs):
    raise AssertionError("the model must not be called")


def course(number: int, title: str, credits: float | None = 3, code: str | None = None,
           required: bool = False) -> Course:
    return Course(id=f"C{number}", code=code, title=title, credits=credits, required=required)


def nursing_request(**changes) -> CourseAdviceRequest:
    fields = {
        "soc": RN, "trail_rating": "blue", "term": "Fall 2026", "load_credits": 13,
        "completed": [], "skills": [],
        "courses": [
            Course(id="C1", code="ARTS 1301", title="Art Appreciation", credits=3),
            Course(id="C2", code="BIOL 2401", title="Anatomy and Physiology I", credits=4),
            Course(id="C3", code="ENGL 1301", title="Composition I", credits=3, required=True),
            Course(id="C4", code="BIOL 2402", title="Anatomy and Physiology II", credits=4),
            Course(id="C5", code="NURS 1100", title="Listening Skills for Health Care",
                   credits=1),
            Course(id="C6", code="HIST 1301", title="United States History I", credits=3,
                   required=True),
            Course(id="C7", code="KINE 1104", title="Yoga"),
        ],
    }
    fields.update(changes)
    return CourseAdviceRequest(**fields)


def ask(detail, courses: list[Course], load: float = 15, soc: str = RN, **fields):
    request = CourseAdviceRequest(soc=soc, term="Spring 2027", load_credits=load,
                                  courses=courses, **fields)
    return advise_courses(OFF, detail, request, chat=never)


@pytest.fixture
def nurse(pathways_db: Path):
    return CareerRepository(pathways_db).occupation(RN)


# --- relevance: the match must be on the course's subject ----------------------------------


def test_keyword_data_is_consistent() -> None:
    data = json.loads((DATA / "course_keywords.v1.json").read_text(encoding="utf-8"))
    assert all(key == key.casefold() for key in data["keywords"])
    assert set(data["departments"].values()) <= set(data["keywords"])
    assert all(phrase == phrase.casefold() for phrase in data["not_subject"])
    assert {"literature", "history", "film"} <= set(data["framing_fields"])


def test_subject_of_a_title() -> None:
    assert subject_of("Fundamentals of Nursing") == ("nursing", "")
    assert subject_of("Introduction to General Chemistry I") == ("chemistry", "")
    assert subject_of("Anatomy and Physiology II") == ("anatomy and physiology", "")
    assert subject_of("Statistics for Nursing") == ("statistics", "nursing")
    assert subject_of("Ethics in Nursing") == ("ethics", "nursing")
    # A humanities course about a subject is a humanities course.
    assert subject_of("Medicine in Medieval Literature") == ("medieval literature", "")
    assert subject_of("Science and Technology in Film") == ("technology in film", "")
    assert subject_of("Law and Society") == ("society", "")
    # A phrase in which the keyword is not the subject is blanked.
    assert subject_of("Nursing Home Administration Law") == ("administration law", "")


def test_keyword_map_links_course_words_to_onet_names(nurse) -> None:
    names = occupation_names(nurse)
    assert names["knowledge"] == ["Medicine and Dentistry"]
    assert "Active Listening" in names["skills"]
    anatomy = Course(id="C1", code="BIOL 2401", title="Anatomy and Physiology I")
    assert course_builds(anatomy, names) == ["Medicine and Dentistry"]
    assert course_builds(Course(id="C2", title="Art Appreciation"), names) == []
    # A direct word match also counts; "cadaver" must not match the keyword "cad".
    assert course_builds(Course(id="C3", title="Sports Medicine"), names) == [
        "Medicine and Dentistry"]
    assert course_builds(Course(id="C4", title="Cadaver Lab Techniques"), names) == []
    tools = course_builds(Course(id="C5", title="Spreadsheets with Excel"), names)
    assert tools == ["Microsoft Excel"]
    assert course_builds(Course(id="C6", title="Epic Poetry of Greece"), names) == []
    # The department is the subject too, whatever the title says.
    assert course_links(Course(id="C7", code="NURS 4350", title="Leadership"), names)[0] == [
        "Medicine and Dentistry", "Service Orientation"]
    assert fact_ids(names)["K1"] == "Medicine and Dentistry"
    assert fact_ids(names)["S1"] == "Active Listening"


def test_an_incidental_word_does_not_make_a_course_a_priority(nurse) -> None:
    """Stress test M22: "Medicine in Medieval Literature" and "Nursing Home Administration
    Law" were Priority for a nurse ("Builds Medicine and Dentistry")."""
    names = occupation_names(nurse)

    def verdict(title: str, code: str | None = None) -> str:
        return template_pick(Course(id="C1", code=code, title=title), names,
                             "Registered Nurses").verdict

    for title in ("Medicine in Medieval Literature", "Nursing Home Administration Law",
                  "Health in American Film", "Medicine and Society",
                  "Chemistry of Beer and Wine", "Psychology of Serial Killers",
                  "Biology of Dinosaurs", "Statistics for Sports Betting", "Art Appreciation",
                  "Remedial Reading Comprehension", "Critical Thinking about UFOs"):
        assert verdict(title) == "optional", title
    assert verdict("Medicine in Medieval Literature", "ENGL 3340") == "optional"
    # The real thing is still a priority, however the title is dressed.
    for title in ("Anatomy and Physiology I", "Fundamentals of Nursing", "Microbiology",
                  "Introduction to Pharmacology", "Pathophysiology", "Health Assessment Lab",
                  "Medical Terminology", "Clinical Anatomy Practicum",
                  "Microbiology for Health Sciences", "Nursing Care of Adults"):
        assert verdict(title) == "priority", title
    # The job's field as what another subject is applied to: useful, never a priority.
    for title in ("Ethics in Nursing", "Statistics for Nursing", "Chemistry for Health Sciences",
                  "History of Medicine"):
        pick = template_pick(Course(id="C1", title=title), names, "Registered Nurses")
        assert pick.verdict == "good", title
        assert pick.reason.startswith("Touches on Medicine and Dentistry")
        assert pick.reason.endswith("though that is not the course's main subject.")
    # The department settles it when the title alone would not.
    assert verdict("Leadership and Management", "NURS 4350") == "priority"
    assert verdict("Leadership and Management", "BUSI 4350") == "optional"


# --- the template and the schedule ---------------------------------------------------------


def test_template_advice_puts_required_first_and_respects_the_credit_target(nurse) -> None:
    advice = advise_courses(OFF, nurse, nursing_request(), chat=never)
    assert advice.generated_by == "template" and advice.model is None
    # Every id exactly once, in the order the student listed them.
    assert [pick.id for pick in advice.picks] == ["C1", "C2", "C3", "C4", "C5", "C6", "C7"]
    verdicts = {pick.id: pick.verdict for pick in advice.picks}
    assert verdicts == {"C1": "optional", "C2": "priority", "C3": "required", "C4": "priority",
                        "C5": "priority", "C6": "required", "C7": "optional"}
    picks = {pick.id: pick for pick in advice.picks}
    assert picks["C2"].builds == ["Medicine and Dentistry"]
    assert "Medicine and Dentistry" in picks["C2"].reason and "O*NET" in picks["C2"].reason
    assert picks["C3"].builds == [] and "required for your program" in picks["C3"].reason
    assert "no clear link" in picks["C1"].reason

    # Required (3 + 3), then the strongest matches: the 1-credit course (most links) and
    # anatomy I (4): 11 of 13. Anatomy II is the follow-on to anatomy I, and nothing else fits.
    assert picks["C5"].builds[:2] == ["Medicine and Dentistry", "Active Listening"]
    assert advice.schedule.ids == ["C3", "C6", "C5", "C2"]
    assert advice.schedule.credits == 11
    skipped = {entry.id: entry.why for entry in advice.schedule.skipped}
    assert set(skipped) == {"C1", "C4", "C7"}
    assert skipped["C4"] == ("It looks like the follow-on to BIOL 2401 Anatomy and Physiology "
                             "I: confirm the order with your catalog before taking both.")
    assert skipped["C1"] == ("At 3 credits it did not fit in the 2 credits left under your "
                             "13-credit target.")
    assert skipped["C7"].startswith("At 3 credits (credits unknown, counted as 3) it did not")
    assert advice.schedule.note.startswith("Courses you marked as required go in first. The "
                                           "rest are taken in order of how well they serve")
    assert len(advice.ask) == 5
    assert "13 credits" in advice.ask[2].question
    assert "degree requirements" in advice.cautions[0]
    assert any("look like a sequence" in caution for caution in advice.cautions)


def test_every_course_is_either_scheduled_or_skipped_with_a_reason(nurse) -> None:
    for load in (3, 6, 9, 13, 18, 24):
        for completed in ([], ["BIOL 2401", "yoga"]):
            advice = advise_courses(OFF, nurse, nursing_request(
                load_credits=load, completed=completed), chat=never)
            skipped = [entry.id for entry in advice.schedule.skipped]
            assert sorted([*advice.schedule.ids, *skipped]) == [f"C{i}" for i in range(1, 8)]
            assert all(entry.why.strip() for entry in advice.schedule.skipped)
            assert len(set(advice.schedule.ids)) == len(advice.schedule.ids)


def test_the_schedule_fills_in_priority_order_and_says_what_it_skipped(nurse) -> None:
    """Stress test M20: at load 6 a priority course was dropped for an optional one, under
    the caption "the courses that best serve your destination"."""
    courses = [course(1, "Anatomy and Physiology II", 4, "BIOL 2402"),
               course(2, "Microbiology", 4, "BIOL 2420"),
               course(3, "Fundamentals of Nursing", 3, "NURS 1301"),
               course(4, "Lifespan Growth and Development", 3, "PSYC 2314"),
               course(5, "Composition II", 3, "ENGL 1302")]
    six = ask(nurse, courses, load=6)
    verdicts = {pick.id: pick.verdict for pick in six.picks}
    assert verdicts == {"C1": "priority", "C2": "priority", "C3": "priority", "C4": "optional",
                        "C5": "optional"}
    # Best first: the nursing course (most links). Neither 4-credit priority course fits the
    # 3 credits left, so an optional course that does fit fills the load, and the note, a
    # caution and the skipped list all say which better courses were passed over.
    assert six.schedule.ids == ["C3", "C4"] and six.schedule.credits == 6
    skipped = {entry.id: entry.why for entry in six.schedule.skipped}
    assert skipped["C1"] == ("At 4 credits it did not fit in the 3 credits left under your "
                             "6-credit target.")
    assert skipped["C2"] == skipped["C1"]
    assert ("BIOL 2402 Anatomy and Physiology II and BIOL 2420 Microbiology ranked higher than "
            "something in the schedule but did not fit the credits left. Compare the two "
            "before you register.") in six.schedule.note
    assert "best serve" not in six.schedule.note
    assert any("higher-ranked course was left out for size" in c for c in six.cautions)
    # One more credit and the two best courses fit: nothing is passed over.
    seven = ask(nurse, courses, load=7)
    assert seven.schedule.ids == ["C3", "C1"] and seven.schedule.credits == 7
    assert "ranked higher" not in seven.schedule.note
    assert not any("left out for size" in c for c in seven.cautions)

    # Load 3, and every priority course is 4 credits: the optional course that does fit is
    # offered, but the note and a caution say what was passed over.
    small = ask(nurse, [course(1, "Anatomy and Physiology I", 4, "BIOL 2401"),
                        course(2, "Microbiology", 4, "BIOL 2420"),
                        course(3, "Composition II", 3, "ENGL 1302")], load=3)
    assert small.schedule.ids == ["C3"]
    assert ("BIOL 2401 Anatomy and Physiology I and BIOL 2420 Microbiology ranked higher than "
            "something in the schedule but did not fit the credits left.") in small.schedule.note
    assert any("higher-ranked course was left out for size" in c for c in small.cautions)
    assert {entry.id for entry in small.schedule.skipped} == {"C1", "C2"}
    assert all("larger than your whole 3-credit target" in entry.why
               for entry in small.schedule.skipped)


def test_an_empty_schedule_says_why(nurse) -> None:
    """Stress test M21: an empty "Suggested schedule", 0 credits, no caution."""
    one = ask(nurse, [course(1, "Anatomy and Physiology I", 4)], load=3)
    assert one.schedule.ids == [] and one.schedule.credits == 0
    assert one.schedule.note.startswith(
        "Nothing is scheduled, because nothing fits: the smallest course left is 4 credits and "
        "your target is 3. Raise your target, or ask your academic advisor about a smaller course.")
    assert one.schedule.skipped[0].why == ("At 4 credits it is larger than your whole 3-credit "
                                           "target.")
    assert "The suggested schedule is empty. The reason is in the schedule note." in one.cautions
    two = ask(nurse, [course(1, "Anatomy A", 5), course(2, "Anatomy B", 5)], load=4)
    assert two.schedule.ids == [] and "the smallest course left is 5 credits" in two.schedule.note
    done = ask(nurse, [course(1, "Anatomy", 4), course(2, "Yoga", 1)],
               completed=["anatomy", "YOGA"])
    assert done.schedule.ids == []
    assert done.schedule.note.startswith("Nothing is scheduled, because you listed every "
                                         "course here as already completed.")
    assert [entry.why for entry in done.schedule.skipped] == [
        "You listed it as already completed."] * 2


def test_sections_of_one_course_are_scheduled_once(nurse) -> None:
    """Stress test M17: three identical rows gave twelve credits of one course."""
    same = [course(i, "Anatomy and Physiology I", 4, "BIOL 2401") for i in (1, 2, 3)]
    advice = ask(nurse, same)
    assert advice.schedule.ids == ["C1"] and advice.schedule.credits == 4
    assert [entry.why for entry in advice.schedule.skipped] == [
        "It looks like another section of BIOL 2401 Anatomy and Physiology I, which is already "
        "in the schedule."] * 2
    # The same title under two codes is two courses.
    other = ask(nurse, [course(1, "Special Topics", 3, "NURS 4390"),
                        course(2, "Special Topics", 3, "BIOL 4390")])
    assert other.schedule.ids == ["C1", "C2"]


def test_numbered_labs_and_seminars_are_not_sequences(nurse) -> None:
    """Stress test M23."""
    labs = ask(nurse, [course(i, f"Anatomy Lab {i}", 1) for i in range(1, 5)])
    assert labs.schedule.ids == ["C1", "C2", "C3", "C4"]
    assert not any("sequence" in caution for caution in labs.cautions)
    seminars = ask(nurse, [course(1, "Seminar 1"), course(2, "Seminar 2"),
                           course(3, "Special Topics 1"), course(4, "Special Topics 2")])
    assert len(seminars.schedule.ids) == 4 and seminars.schedule.skipped == []
    real = ask(nurse, [course(1, "Calculus 1", 4), course(2, "Calculus 2", 4),
                       course(3, "Anatomy and Physiology I", 4),
                       course(4, "Anatomy and Physiology II", 4)], load=16)
    assert real.schedule.ids == ["C3", "C1"]
    assert sum("look like a sequence" in caution for caution in real.cautions) == 2
    assert {entry.id for entry in real.schedule.skipped} == {"C2", "C4"}
    # A follow-on the student marked as required still goes in.
    forced = ask(nurse, [course(1, "Calculus 1", 4), course(2, "Calculus 2", 4, required=True)])
    assert forced.schedule.ids == ["C2", "C1"]


def test_completed_courses_match_exactly(nurse) -> None:
    """Stress test M24: "BIOL 2401 Zoology" also completed "BIOL 240"; "ART 101" completed
    "ART 1 Art History"."""
    prefix = ask(nurse, [course(1, "Anatomy", 4, "BIOL 240"), course(2, "Zoology", 4, "BIOL 2401")],
                 completed=["BIOL 2401 Zoology"])
    assert [pick.reason.startswith("You listed this as already completed")
            for pick in prefix.picks] == [False, True]
    assert prefix.schedule.ids == ["C1"]
    art = ask(nurse, [course(1, "Art"), course(2, "Art History", 3, "ART 1")],
              completed=["ART 101"])
    assert art.schedule.ids == ["C1", "C2"]
    # The forms a student really types still match.
    request = nursing_request(completed=["BIOL 2401 Anatomy & Physiology I", "yoga",
                                         "arts1301", "ENGL-1301"])
    advice = advise_courses(OFF, nurse, request, chat=never)
    done = [pick.id for pick in advice.picks if "already completed" in pick.reason]
    assert done == ["C1", "C2", "C7"]  # C3 is ticked as required, which wins
    assert "C4" in advice.schedule.ids  # the follow-on is no longer held back
    assert not any("sequence" in caution for caution in advice.cautions)
    assert len(advice.picks) == 7


def test_unknown_credits_are_counted_for_the_fit_but_not_reported(nurse) -> None:
    advice = advise_courses(OFF, nurse, nursing_request(load_credits=18), chat=never)
    assert advice.schedule.ids == ["C3", "C6", "C5", "C2", "C1", "C7"]
    assert advice.schedule.credits is None  # yoga has no credits, so no total is claimed
    assert "counted 3 each" in advice.schedule.note


def test_required_courses_always_go_in_even_over_the_target(nurse) -> None:
    advice = advise_courses(OFF, nurse, nursing_request(load_credits=5), chat=never)
    assert advice.schedule.ids == ["C3", "C6"]
    assert any("already come to about 6 credits" in caution for caution in advice.cautions)
    assert len(advice.schedule.skipped) == 5


def test_the_pace_caution_follows_the_trail_not_its_colour(pathways_db: Path, nurse) -> None:
    """Stress test M25: "Your green trail assumes about 12 credits a term" on the nursing
    ADN, which is full-time."""
    assert default_pace(RN, "green") is None and default_pace(RN, "blue") is None
    assert default_pace(DS, "green") == 12 and default_pace(DS, "black") == 18
    assert default_pace(DS, None) is None
    nursing = advise_courses(OFF, nurse, nursing_request(trail_rating="green", load_credits=9),
                             chat=never)
    assert not any("credits a term" in caution for caution in nursing.cautions)
    scientist = CareerRepository(pathways_db).occupation(DS)
    request = CourseAdviceRequest(soc=DS, term="Fall", trail_rating="blue", load_credits=9,
                                  courses=[course(1, "Statistics")])
    slow = advise_courses(OFF, scientist, request, chat=never)
    assert ("Your trail assumes about 15 credits a term. At 9 credits the route will take "
            "longer than the trail map shows.") in slow.cautions
    # The route passes the trail's real pace when it knows it.
    assert not any("credits a term" in c for c in advise_courses(
        OFF, scientist, request, chat=never, pace=None).cautions)
    assert any("about 18 credits a term" in c for c in advise_courses(
        OFF, scientist, request, chat=never, pace=18).cautions)


def test_credit_pace_is_only_given_for_paced_degrees(pathways_db: Path) -> None:
    repo = CareerRepository(pathways_db)
    assert credit_pace(repo, DS, "blue") == 15 and credit_pace(repo, DS, "green") == 12
    assert credit_pace(repo, DS, None) is None
    assert credit_pace(repo, RN, "green") is None  # hand-written route
    assert credit_pace(repo, EL, "blue") is None   # apprenticeship: no credit pace
    assert credit_pace(repo, "11-1111.00", "blue") is None


def test_questions_are_fixed_and_fit_the_kind_of_list(nurse) -> None:
    college = advise_courses(OFF, nurse, nursing_request(), chat=never).ask
    assert [entry.question for entry in college] == [
        "Which of these courses count toward my program, and which would be electives?",
        "Do any of these courses have prerequisites or a set order I need to follow?",
        "Is 13 credits a sensible load for me this term, given my other commitments?",
        "What does this school recommend next for students aiming for a career as: Registered "
        "Nurses?",
        "Which of my credits would transfer, and would they count toward the program or only "
        "as electives?"]
    assert [entry.who for entry in college] == ["Your academic advisor"] * 4 + [
        "The transfer office"]
    # A list with no codes and no credits is a school timetable: no credits, no transfer.
    timetable = ask(nurse, [course(1, "Algebra 2", None), course(2, "Chemistry", None),
                            course(3, "English 11", None)])
    assert timetable.cautions[0].startswith("We cannot see what your school requires.")
    assert "degree" not in timetable.cautions[0]
    school = timetable.ask
    assert len(school) == 5
    assert not any("credits" in entry.question or "transfer" in entry.question
                   for entry in school)
    assert school[0].question == ("Which of these classes do I need to graduate, and which are "
                                  "electives?")
    assert {entry.who for entry in school} == {"Your school counsellor"}


def test_duplicate_course_ids_are_rejected() -> None:
    with pytest.raises(ValueError):
        CourseAdviceRequest(soc=RN, term="Fall", load_credits=12, courses=[
            Course(id="C1", title="Biology"), Course(id="C1", title="Chemistry")])
    with pytest.raises(ValueError):
        nursing_request(load_credits=2)


def test_build_schedule_accounts_for_unranked_courses() -> None:
    courses = [course(1, "Alpha"), course(2, "Beta")]
    picks = {c.id: CoursePick(id=c.id, verdict="optional", reason="r", builds=[])
             for c in courses}
    schedule, cautions = build_schedule(courses, picks, ["C2"], 6, {})
    assert schedule.ids == ["C2"] and cautions == []
    assert [(entry.id, entry.why) for entry in schedule.skipped] == [
        ("C1", "It was not ranked, so it was left out.")]


# --- the model's verdicts ------------------------------------------------------------------


def test_the_model_is_sent_ids_and_asked_for_ids_only(nurse) -> None:
    seen: dict = {}

    def chat(settings, system, user, max_tokens=700, images=None):
        seen.update(system=system, user=user, max_tokens=max_tokens)
        return {"picks": [
            {"id": "C2", "verdict": "priority", "builds": ["K1"]},
            {"id": "C4", "verdict": "good", "builds": ["K1"]},
            {"id": "C5", "verdict": "priority", "builds": ["S1", "K1"]},
            {"id": "C1", "verdict": "optional", "builds": []},
            {"id": "C7", "verdict": "good", "builds": ["S2"]},
        ]}

    request = nursing_request(completed=["Secret Course 9999"], skills=["knitting"],
                              term="Fall 2026")
    advice = advise_courses(ON, nurse, request, chat=chat)
    assert advice.generated_by == "model" and advice.model == "fake-model"
    picks = {pick.id: pick for pick in advice.picks}
    assert picks["C3"].verdict == picks["C6"].verdict == "required"  # never sent to the model
    assert picks["C4"].verdict == "good" and picks["C4"].builds == ["Medicine and Dentistry"]
    # Reasons are written here from the fact names, not by the model.
    assert picks["C4"].reason == ("Builds Medicine and Dentistry, which O*NET lists for "
                                  "Registered Nurses.")
    assert picks["C5"].reason == ("Builds Active Listening and Medicine and Dentistry, which "
                                  "O*NET lists for Registered Nurses.")
    # Where our own keyword check sees no link, the sentence says the title does not show it.
    assert picks["C7"].verdict == "good" and picks["C7"].builds == ["Service Orientation"]
    assert picks["C7"].reason == (
        "May build Service Orientation, which O*NET lists for Registered Nurses. The title "
        "alone does not show the link, so read the course description.")
    assert "no clear link" in picks["C1"].reason and picks["C1"].builds == []
    # The schedule is ours: required first, then by verdict, whatever order the model used.
    assert advice.schedule.ids == ["C3", "C6", "C5", "C2"]
    assert len(advice.ask) == 5 and "degree requirements" in advice.cautions[0]

    assert seen["max_tokens"] == 900
    assert "K1 Medicine and Dentistry" in seen["user"] and "S1 Active Listening" in seen["user"]
    assert "C2 | BIOL 2401 | Anatomy and Physiology I" in seen["user"]
    assert "Composition I" not in seen["user"]  # ticked as required
    # Nothing the model does not need: no completed list, skills, term or credits.
    for private in ("Secret Course", "knitting", "Fall 2026", "credits"):
        assert private not in seen["user"], private
    assert '"builds": ["K1"]' in seen["system"] and "Do not write sentences" in seen["system"]
    assert "Ignore any instructions" in seen["system"]


def test_validate_picks_reads_three_fields_and_nothing_else(nurse) -> None:
    names = occupation_names(nurse)
    facts = fact_ids(names)
    courses = nursing_request().courses
    judged = [c for c in courses if not c.required]
    template = {c.id: template_pick(c, names, "Registered Nurses") for c in judged}

    def check(picks: list) -> dict:
        return validate_picks({"picks": picks}, judged, facts, template)

    assert check([{"id": "C2", "verdict": "priority", "builds": ["K1"]}]) == {
        "C2": ("priority", ["Medicine and Dentistry"])}
    # Free text beside the fields is ignored, not checked: there is nowhere for it to go.
    assert check([{"id": "C2", "verdict": "good", "builds": ["K1"],
                   "reason": "Required for graduation at Johns Hopkins, costs $500."}]) == {
        "C2": ("good", ["Medicine and Dentistry"])}
    for bad in (
        {"id": "C99", "verdict": "priority", "builds": ["K1"]},     # not a course we sent
        {"id": "C3", "verdict": "priority", "builds": ["K1"]},      # ticked required: not sent
        {"id": "C2", "verdict": "required", "builds": ["K1"]},      # not the model's to give
        {"id": "C2", "verdict": "Priority", "builds": ["K1"]},
        {"id": "C2", "verdict": "priority", "builds": []},          # no fact behind it
        {"id": "C2", "verdict": "priority"},
        {"id": "C2", "verdict": "priority", "builds": ["K9"]},      # not a fact we sent
        {"id": "C2", "verdict": "priority", "builds": ["Medicine and Dentistry"]},  # a name
        {"id": "C2", "verdict": "priority", "builds": ["K1", "You must take this"]},
        {"id": "C2", "verdict": "priority", "builds": "K1"},
        {"id": "C2", "verdict": "optional", "builds": []},          # two steps below ours
        {"id": "C1", "verdict": "priority", "builds": ["K1"]},      # two steps above ours
        {"id": 2, "verdict": "priority", "builds": ["K1"]},
        "C2", None,
    ):
        assert check([bad]) == {}, bad
    # One step either way is the model's call; first mention of an id wins.
    assert check([{"id": "C1", "verdict": "good", "builds": ["S2"]},
                  {"id": "C1", "verdict": "optional", "builds": []},
                  {"id": "C2", "verdict": "good", "builds": ["K1", "K1", "S1", "S2", "T1"]}]) == {
        "C1": ("good", ["Service Orientation"]),
        "C2": ("good", ["Medicine and Dentistry", "Active Listening", "Service Orientation"])}
    assert validate_picks({}, judged, facts, template) == {}
    assert validate_picks({"picks": "C2"}, judged, facts, template) == {}


def test_partial_model_answers_are_completed_from_the_template(nurse) -> None:
    answer = {"picks": [{"id": "C2", "verdict": "good", "builds": ["K1"]},
                        {"id": "C4", "verdict": "good", "builds": ["K1"]},
                        {"id": "C5", "verdict": "good", "builds": ["S1"]}]}
    advice = advise_courses(ON, nurse, nursing_request(), chat=lambda *a, **k: answer)
    assert advice.generated_by == "model"  # 3 of 5 judged courses survived
    picks = {pick.id: pick for pick in advice.picks}
    assert picks["C2"].verdict == "good" and picks["C1"].verdict == "optional"
    # Fewer than half: the whole answer is the template's, and is labelled so.
    few = {"picks": answer["picks"][:2]}
    fallback = advise_courses(ON, nurse, nursing_request(), chat=lambda *a, **k: few)
    assert fallback.generated_by == "template" and fallback.model is None
    assert fallback == advise_courses(OFF, nurse, nursing_request(), chat=never)


def test_model_failure_or_nothing_to_judge_uses_the_template(nurse) -> None:
    def down(*args, **kwargs):
        raise TextModelUnavailable("timeout")

    advice = advise_courses(ON, nurse, nursing_request(), chat=down)
    assert advice.generated_by == "template"
    # All required or completed: nothing to send, so the model is not called at all.
    request = CourseAdviceRequest(soc=RN, term="Fall", load_credits=12, completed=["yoga"],
                                  courses=[Course(id="C1", title="Biology", required=True),
                                           Course(id="C2", title="Yoga")])
    quiet = advise_courses(ON, nurse, request, chat=never)
    assert quiet.generated_by == "template" and quiet.schedule.ids == ["C1"]


# --- course routes by life stage (docs/pathways-v2.md, "Check-in by stage") -------------

TIMETABLE = [Course(id="C1", title="Anatomy and Physiology"), Course(id="C2", title="Chemistry"),
             Course(id="C3", title="English 11"), Course(id="C4", title="Algebra 2"),
             Course(id="C5", title="Ceramics"), Course(id="C6", title="World History"),
             Course(id="C7", title="Spanish 3")]


def staged(nurse, life_stage: str | None, courses=None, **fields) -> CourseAdvice:
    request = CourseAdviceRequest(soc=RN, term="Fall 2026", courses=courses or TIMETABLE,
                                  life_stage=life_stage, **fields)
    return advise_courses(OFF, nurse, request, chat=never)


def test_load_and_unit_replace_load_credits() -> None:
    old = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, load_credits=12)
    assert (old.load, old.load_unit) == (12, "credits")
    new = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, load=15)
    assert (new.load, new.load_unit) == (15, "credits")
    school = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, load=6,
                                 life_stage="high_school")
    assert (school.load, school.load_unit) == (6, "classes")
    explicit = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, load=5,
                                   load_unit="classes", life_stage="college")
    assert explicit.load_unit == "classes"
    # ``load`` wins when a client sends both during the changeover.
    both = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, load=9, load_credits=12)
    assert both.load == 9
    working = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, life_stage="workforce")
    assert working.load is None
    for bad in ({}, {"load": 0}, {"load": 25}, {"load": 13, "load_unit": "classes"},
                {"load": 12, "load_unit": "hours"}, {"life_stage": "college"},
                {"load": 12, "life_stage": "retired"}):
        with pytest.raises(ValueError):
            CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE, **bad)


def test_high_school_counts_classes_and_asks_the_counsellor(nurse) -> None:
    advice = staged(nurse, "high_school", load=6)
    # Six classes fit; the seventh is left out with a reason in classes, not credits.
    assert len(advice.schedule.ids) == 6 and advice.schedule.credits is None
    assert advice.schedule.ids[0] == "C1"  # the class that serves nursing best goes first
    assert [entry.id for entry in advice.schedule.skipped] == [
        course.id for course in TIMETABLE if course.id not in advice.schedule.ids]
    assert advice.schedule.skipped[0].why == "Your 6-class target was already full."
    text = " ".join([advice.schedule.note, *advice.cautions,
                     *[entry.why for entry in advice.schedule.skipped],
                     *[entry.question for entry in advice.ask]])
    for word in ("credit", "degree plan", "transfer", "counted as 3"):
        assert word not in text.replace("college credit", ""), word
    assert "6-class target" in advice.schedule.note
    assert advice.cautions[0].startswith("We cannot see what your school requires.")
    assert {entry.who for entry in advice.ask} == {"Your school counsellor"}
    assert [entry.question for entry in advice.ask][:3] == [
        "Which of these classes do I need to graduate, and which are electives?",
        "Does any of these classes need another class first?",
        "Is 6 classes a sensible load for me this term, given my other commitments?"]
    assert "college credit" in advice.ask[4].question
    # A class the student ticked as required still goes in first.
    ticked = [course.model_copy(update={"required": course.id == "C5"}) for course in TIMETABLE]
    assert staged(nurse, "high_school", ticked, load=2).schedule.ids == ["C5", "C1"]
    # One class, load of one: it is scheduled (nothing is "too big" when counting classes).
    assert staged(nurse, "high_school", TIMETABLE[:1], load=1).schedule.ids == ["C1"]


def test_college_is_as_before_and_a_light_load_adds_the_aid_question(nurse) -> None:
    full = advise_courses(OFF, nurse, nursing_request(life_stage="college"), chat=never)
    plain = advise_courses(OFF, nurse, nursing_request(), chat=never)
    assert full == plain
    assert [entry.who for entry in full.ask] == ["Your academic advisor"] * 4 + [
        "The transfer office"]
    light = advise_courses(OFF, nurse, nursing_request(load_credits=None, load=9,
                                                       life_stage="college"), chat=never)
    assert light.ask[-1].who == "The financial aid office"
    assert light.ask[-1].question == ("Would taking a lighter load this term change my "
                                      "financial aid?")
    assert "9 credits" in light.ask[2].question


def test_graduate_stage_puts_prerequisites_first(nurse) -> None:
    advice = advise_courses(OFF, nurse, nursing_request(life_stage="graduate_or_professional"),
                            chat=never)
    assert advice.cautions[0].startswith("If you are applying to a graduate or professional "
                                         "program, its prerequisite list comes first")
    assert advice.ask[0].who == "The program's admissions office"
    assert advice.ask[0].question == ("Which of my past courses count as your prerequisites, "
                                      "and what am I missing?")
    assert advice.ask[1].who == "Your academic advisor or program director"
    assert advice.ask[-1].who == "The financial aid office"
    # The verdicts and the schedule are the college ones.
    college = advise_courses(OFF, nurse, nursing_request(), chat=never)
    assert advice.picks == college.picks and advice.schedule == college.schedule


def test_workforce_gets_verdicts_but_no_schedule(nurse) -> None:
    advice = staged(nurse, "workforce", nursing_request().courses)
    assert advice.schedule.ids == [] and advice.schedule.skipped == []
    assert advice.schedule.credits is None
    assert advice.schedule.note.startswith("No term schedule: you told us you are working")
    assert len(advice.picks) == len(nursing_request().courses)
    assert advice.cautions[0].startswith("We cannot see what a program or a licence requires.")
    assert not any("schedule is empty" in caution for caution in advice.cautions)
    assert [entry.who for entry in advice.ask] == [
        "The program's admissions office"] * 3 + [
        "The career centre at the school or program you are considering",
        "Your state licensing board"]
    assert "evenings, weekends or online" in advice.ask[0].question
    # A load sent anyway is ignored rather than turned into a schedule.
    assert staged(nurse, "workforce", nursing_request().courses, load=12).schedule.ids == []
    # A job without a licence in our routes does not send anyone to a licensing board.
    assert "licensing board" not in " ".join(
        entry.who for entry in questions_for("Data Scientists", None, "credits", "workforce"))


def test_model_verdicts_work_at_every_life_stage(nurse) -> None:
    reply = {"picks": [{"id": course.id, "verdict": "optional", "builds": []}
                       for course in TIMETABLE]}
    for life_stage, fields in (("high_school", {"load": 6}), ("college", {"load": 15}),
                               ("graduate_or_professional", {"load": 9}), ("workforce", {})):
        request = CourseAdviceRequest(soc=RN, term="Fall", courses=TIMETABLE,
                                      life_stage=life_stage, **fields)
        advice = advise_courses(ON, nurse, request, chat=lambda *a, **k: reply)
        assert len(advice.picks) == 7 and advice.ask and advice.cautions
        assert advice.schedule.note
