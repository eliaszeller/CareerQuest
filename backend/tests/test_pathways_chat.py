""""Ask about my plan": the crisis check, the six intents, redirects, the validator in both
directions, the checker and the fallback. A fake model stands in for the real one, and
nothing here needs FastAPI.

The hostile replies are the kinds that got past the old text filters in
docs/testing/stress-test-1.md, section 3, rewritten for the chat's reply shape. The ten
grounded replies are the other half of the bargain: a validator that refuses those would
make the chat useless.
"""

from __future__ import annotations

import itertools
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.pathways import salary
from app.pathways.chat import (
    CRISIS_SENTENCES,
    INTENTS,
    REDIRECTS,
    Plan,
    classify,
    cost_for,
    crisis_reply,
    find_other,
    is_crisis,
    load_plan,
    nearest_topic,
    pay_years,
    plan_answer,
    respond,
    tuition_gap,
)
from app.pathways.chat_validator import (
    CHECK_KEYS,
    Fact,
    check_reply,
    match_office,
    numbers_in,
    validate_reply,
)
from app.pathways.guidance import offices
from app.pathways.prompts import CHAT_CHECK_PROMPT, CHAT_PROMPT
from app.pathways.trails import load_overrides
from app.repositories.careers import CareerRepository
from app.schemas.pathways import ChatRequest, ChatResponse, Money
from app.services.text_model import TextModelUnavailable

OFF = SimpleNamespace(text_model_url="", text_model_name="none")
ON = SimpleNamespace(text_model_url="http://model.test", text_model_name="fake-model")
DS, RN, EL, MD = "15-2051.00", "29-1141.00", "47-2111.00", "29-1216.00"
MA, CPA, TEACHER = "13-1111.00", "13-2011.00", "25-2021.00"
LIFE_STAGES = ("high_school", "college", "graduate_or_professional", "workforce")
ALL_CLEAR = dict.fromkeys(CHECK_KEYS, False)
# Things no answer may contain: a price of nothing, a length of nothing, unfilled slots.
NONSENSE = re.compile(r"\$0\b|\b0 (?:years?|months?)\b|\bno time\b|\{|\}|\bNone\b|\bnan\b"
                      r"|about up to|\s{2,}| ,| \.")
CHECKINS = [{"term": "Fall 2026", "picks": [
    {"title": "STAT 2010 Statistics", "verdict": "priority"},
    {"title": "ENGL 1010 Composition", "verdict": "required"},
    {"title": "Yoga", "verdict": "optional"}]}]


def never(*args, **kwargs):
    raise AssertionError("the model must not be called here")


def request(soc: str = MA, **changes) -> ChatRequest:
    fields = {"soc": soc, "life_stage": "college", "college_years_completed": 1,
              "study": "public_in_state", "living": "campus", "trail_id": "blue"}
    fields.update(changes)
    if "intent" not in fields and "question" not in fields:
        fields["intent"] = "this_term"
    return ChatRequest(**fields)


@pytest.fixture
def repo(demo_db: Path) -> CareerRepository:
    return CareerRepository(demo_db)


def text_of(reply: ChatResponse) -> str:
    return " ".join(sentence.text for sentence in reply.sentences)


def fid(plan: Plan, kind: str, trail: str | None = None) -> str:
    return plan.ids(kind, trail)[0]


# --- the crisis check ----------------------------------------------------------------------


@pytest.mark.parametrize("words", [
    "I want to kill myself",
    "honestly i just want to die",
    "sometimes I think about ending my life",
    "I don’t want to be alive anymore",
    "i've been cutting myself",
    "I feel suicidal about my grades",
    "what's the point, everyone would be better off without me",
    "I am thinking about suicide",
    "my stepdad hits me and I am not safe at home",
    "i might kms if i fail this class",
    "should I do nursing? also I want to hurt myself",
])
def test_crisis_language_is_caught(words) -> None:
    assert is_crisis(words)


@pytest.mark.parametrize("words", [
    "what should I do this term",
    "this exam is killing me",
    "I would die for that job",
    "how do I become a suicide prevention counsellor",
    "do nurses deal with overdoses",
    "is the workload going to kill my social life",
    "I am stressed about money and scared I will fail",
    "my dad cut my allowance",
    "what if I don't get in",
    "",
])
def test_ordinary_questions_are_not_a_crisis(words) -> None:
    assert not is_crisis(words)


def test_crisis_reply_is_fixed_and_runs_before_anything_else() -> None:
    class Untouchable:
        def __getattr__(self, name):
            raise AssertionError(f"the database was touched ({name})")

    ask = request(question="I can't do this any more, I want to kill myself")
    reply = respond(ON, Untouchable(), ask, chat=never)
    assert reply == crisis_reply(ask)
    assert [sentence.text for sentence in reply.sentences] == list(CRISIS_SENTENCES)
    assert reply.generated_by == "plan" and reply.model is None
    assert reply.facts == [] and reply.ask == [] and reply.cannot_answer is True
    text = text_of(reply)
    assert "trusted adult or your school counsellor" in text and "call or text 988" in text
    # No career advice of any kind.
    for word in ("trail", "tuition", "pay", "major", "apply", "Management Analysts"):
        assert word not in text, word
    assert all(sentence.facts == [] for sentence in reply.sentences)
    # An intent button carries no text from the student, so it can never trip the check.
    assert crisis_reply(request(intent="backup")) is None


# --- the six intents ---------------------------------------------------------------------


def check_answer(reply: ChatResponse, where: tuple) -> None:
    """What every code-built answer must satisfy."""
    assert reply.generated_by == "plan" and reply.model is None, where
    assert 1 <= len(reply.sentences) <= 8, where
    known = {fact.id: fact.text for fact in reply.facts}
    assert list(known) == [f"F{number}" for number in range(1, len(known) + 1)]
    for sentence in reply.sentences:
        assert sentence.text.strip() and sentence.text[-1] in ".?!:", (where, sentence.text)
        assert not NONSENSE.search(sentence.text), (where, sentence.text)
        assert set(sentence.facts) <= set(known), (where, sentence.facts)
        # Numbers come from data: every figure in a sentence is in a fact it cites.
        cited = " ".join(known[fact_id] for fact_id in sentence.facts)
        assert numbers_in(sentence.text) <= numbers_in(cited), (where, sentence.text)
    for fact in reply.facts:
        assert not NONSENSE.search(fact.text), (where, fact.text)
    assert reply.ask, where
    for entry in reply.ask:
        assert entry.who.strip() and entry.question.endswith("?"), where
        assert "{" not in entry.question and not numbers_in(entry.question), where


@pytest.mark.parametrize("soc", [MA, DS, RN, EL, MD, CPA, TEACHER])
@pytest.mark.parametrize("life_stage", LIFE_STAGES)
def test_every_intent_for_generic_and_override_jobs_at_each_life_stage(repo, soc, life_stage
                                                                       ) -> None:
    years = (None, 0, 2, 4) if life_stage != "high_school" else (None,)
    for done, intent in itertools.product(years, INTENTS):
        ask = request(soc, life_stage=life_stage, college_years_completed=done, intent=intent,
                      grade=11 if life_stage == "high_school" else None, checkins=CHECKINS)
        reply = respond(OFF, repo, ask, chat=never)
        check_answer(reply, (soc, life_stage, done, intent))
        assert reply.cannot_answer is False, (soc, life_stage, done, intent)


def test_this_term_uses_the_next_milestones_and_the_last_checkin(repo) -> None:
    reply = respond(OFF, repo, request(intent="this_term", checkins=CHECKINS), chat=never)
    lines = [sentence.text for sentence in reply.sentences]
    assert lines[:3] == [
        "First, check what you still need on your degree plan (this term).",
        "Then, keep your grades up: consulting firms screen on them (every term).",
        "After that, take a statistics course (this year)."]
    assert lines[3] == ("From your last check-in (Fall 2026), the classes that were required "
                        "or served this job best were “STAT 2010 Statistics” and “ENGL 1010 "
                        "Composition”.")
    assert "tick them on My plan" in lines[4]
    assert reply.ask[0].who == "Your academic advisor"
    # No check-in yet: say so, and where to do one.
    fresh = respond(OFF, repo, request(intent="this_term"), chat=never)
    assert "You have not saved a check-in yet" in text_of(fresh)
    # Only the last of several check-ins is quoted; a term with nothing rated says so.
    older = [{"term": "Spring 2026", "picks": [{"title": "Old Class", "verdict": "priority"}]},
             {"term": "Fall 2026", "picks": [{"title": "Yoga", "verdict": "optional"}]}]
    latest = text_of(respond(OFF, repo, request(intent="this_term", checkins=older), chat=never))
    assert "Old Class" not in latest and "had no class that was required" in latest


def test_worth_it_sets_total_cost_beside_median_pay_and_says_what_that_shows(repo) -> None:
    ask = request(intent="worth_it")
    plan = load_plan(repo, ask)
    reply = respond(OFF, repo, ask, chat=never)
    lines = [sentence.text for sentence in reply.sentences]
    cost = cost_for(plan.trail, "public_in_state")
    total = cost.tuition.low + cost.living.low
    assert lines[0] == (f"On the blue trail (About 3 more years, full-time), tuition comes to "
                        f"{salary.money(cost.tuition.low)} and living costs to "
                        f"{salary.money(cost.living.low)}, priced as: In-state public "
                        "university.")
    assert lines[1] == "Median pay for Management Analysts is $101,000 a year (BLS, national)."
    assert lines[2] == (f"Tuition and living costs together come to {salary.money(total)}, "
                        "which is less than one year of median pay.")
    assert lines[3].startswith("Setting the two side by side shows scale")
    for unseen in ("after financial aid", "first years", "loan interest",
                   "the pay you give up while you study", "whether you would like the work"):
        assert unseen in lines[4], unseen
    assert [entry.who for entry in reply.ask] == ["The financial aid office", "The career centre"]
    # Living at home: the total is tuition alone, and the sentence says living is not counted.
    home = text_of(respond(OFF, repo, request(intent="worth_it", living="home"), chat=never))
    assert "living costs are not counted in that" in home and "Tuition comes to" in home
    # A trail with no school: no "$0", and the answer is about the trainee years instead.
    trade = respond(OFF, repo, request(EL, intent="worth_it", life_stage="workforce",
                                       college_years_completed=None), chat=never)
    assert "no tuition is counted: you are paid while you train" in text_of(trade)
    assert "full pay comes after about 4 to 5.5 years" in text_of(trade)
    assert "$0" not in text_of(trade)
    # Top-coded pay: "at least", and no claim about how many years of pay the cost equals.
    doctor = text_of(respond(OFF, repo, request(MD, intent="worth_it", study="private_nonprofit"),
                             chat=never))
    assert "at least $239,200 a year" in doctor
    assert "we cannot say how many years of pay the cost equals" in doctor


def test_pay_years_never_claims_more_precision_than_whole_years(repo) -> None:
    card = load_plan(repo, request()).card  # median 101,000

    def years(low: int, high: int | None = None) -> str | None:
        return pay_years(Money(low=low, high=high or low), card)

    assert years(50000) == "less than one year of median pay"
    assert years(101000) == "about one year of median pay"
    assert years(150000) == "more than one year and less than two years of median pay"
    assert years(202000) == "about two years of median pay"
    assert years(250000) == "more than two years and less than three years of median pay"
    assert years(60000, 320000) == ("anywhere from less than one year to about four years of "
                                    "median pay, depending on the program")
    assert years(150000, 320000) == ("between about one and four years of median pay, "
                                     "depending on the program")
    assert pay_years(Money(low=0, high=0), card) is None
    doctor = load_plan(repo, request(MD)).card  # "at least 239,200"
    assert pay_years(Money(low=100000, high=200000), doctor) == (
        "less than one year of median pay")
    assert pay_years(Money(low=100000, high=400000), doctor) is None


def test_cost_difference_uses_the_precomputed_differences(repo) -> None:
    ask = request(RN, intent="cost_difference", college_years_completed=0)
    plan = load_plan(repo, ask)
    reply = respond(OFF, repo, ask, chat=never)
    green = next(trail for trail in plan.trails.trails if trail.id == "green")
    gap = tuition_gap(plan.trail, green, "public_in_state")
    assert gap in [sentence.text for sentence in reply.sentences]
    assert re.match(r"Tuition on the blue trail is \$[\d,]+ more than on the green trail: "
                    r"\$[\d,]+ against \$[\d,]+ to \$[\d,]+\.|Tuition on the blue trail is "
                    r"(?:between|up to) ", gap), gap
    difference = next(fact for fact in plan.facts if fact.kind == "difference")
    assert gap in difference.text and difference.trails == {"blue", "green"}
    cited = next(sentence for sentence in reply.sentences if sentence.text == gap)
    assert cited.facts == [difference.id]
    assert reply.sentences[0].text.startswith("Here is how the other trails compare with your "
                                              "blue trail, priced as: In-state public")
    assert "sticker prices before financial aid" in reply.sentences[-1].text
    # One trail only: nothing to compare, but where you study still changes its price.
    alone = respond(OFF, repo, request(MA, intent="cost_difference", college_years_completed=4,
                                       life_stage="graduate_or_professional"), chat=never)
    assert "only one trail" in text_of(alone) and "no tuition to compare" in text_of(alone)
    single = respond(OFF, repo, request(TEACHER, intent="cost_difference",
                                        college_years_completed=4, trail_id="black",
                                        life_stage="workforce"), chat=never)
    check_answer(single, ("teacher", "one or more trails"))


def test_tuition_gap_wording(repo) -> None:
    trails = {trail.id: trail for trail in load_plan(repo, request()).trails.trails}
    same = tuition_gap(trails["blue"], trails["green"], "public_in_state")
    assert same == "Tuition is the same on the blue and green trails: $35,850."
    ranged = tuition_gap(trails["blue"], trails["black"], "public_in_state")
    assert ranged.startswith("Tuition on the blue trail is up to $4,540 more than on the black")
    assert "$0" not in ranged and "rough estimate" not in ranged
    trade = {trail.id: trail for trail in load_plan(repo, request(EL)).trails.trails}
    free = tuition_gap(trade["blue"], trade["green"], "public_in_state")
    assert free.startswith("The blue trail has no tuition, because it has no school stage")
    assert tuition_gap(trade["blue"], trade["blue"], "public_in_state").startswith("Neither")


def test_real_cost_explains_sticker_and_net_price_and_who_to_ask(repo) -> None:
    reply = respond(OFF, repo, request(intent="real_cost"), chat=never)
    text = text_of(reply)
    for part in ("sticker prices: what a school publishes, before any financial aid",
                 "the net price: the sticker price minus grants and scholarships",
                 "net price calculator on each school's website", "file the FAFSA",
                 "We cannot see your aid"):
        assert part in text, part
    assert reply.ask[0].who == "The financial aid office"
    assert "after grants and scholarships" in reply.ask[0].question
    # High school: the aid office is at the colleges they are considering.
    school = respond(OFF, repo, request(intent="real_cost", life_stage="high_school",
                                        college_years_completed=None, grade=12), chat=never)
    assert school.ask[0].who == "The financial aid office at each college you are considering"


def test_major_uses_the_majors_file(repo) -> None:
    reply = respond(OFF, repo, request(intent="major"), chat=never)
    lines = [sentence.text for sentence in reply.sentences]
    assert lines[1] == ("Any major. Consulting firms hire from many majors and screen on "
                        "grades, so choose a subject you can do well in.")
    assert lines[-1] == ("This is general guidance written by the CareerQuest team, not an "
                         "official source: your school decides what each major requires.")
    assert reply.ask[0].question.startswith("Which majors here lead to a career as: Management")
    trade = respond(OFF, repo, request(EL, intent="major"), chat=never)
    assert "No college major is needed." in text_of(trade)
    assert "Which majors" not in trade.ask[0].question


def test_backup_uses_the_fallbacks_and_the_other_trails(repo) -> None:
    reply = respond(OFF, repo, request(RN, intent="backup"), chat=never)
    text = text_of(reply)
    assert "has a step you have to be accepted for: apply to the nursing program" in text
    assert ("Licensed Practical and Licensed Vocational Nurses (entry: Postsecondary nondegree "
            "award; median pay $60,000 a year) and Medical Assistants") in text
    assert "more than one way to this job: the green trail (Associate degree route (ADN))" in text
    assert [entry.who for entry in reply.ask] == ["The program's admissions office",
                                                  "The career centre"]
    assert "can I apply again" in reply.ask[0].question


def test_a_saved_trail_that_is_no_longer_offered_is_named_as_such(repo) -> None:
    reply = respond(OFF, repo, request(RN, intent="worth_it", trail_id="black"), chat=never)
    assert reply.sentences[0].text == (
        "The black trail you saved is not offered from where you are now, so this answer uses "
        "the blue trail (Bachelor's degree route (BSN)).")
    assert not text_of(respond(OFF, repo, request(RN, intent="worth_it", trail_id=None),
                               chat=never)).startswith("The ")


def test_answers_without_pay_tasks_or_fallbacks_say_so(career_db: Path) -> None:
    bare = CareerRepository(career_db)  # the three-occupation sample, no BLS file
    for intent in INTENTS:
        reply = respond(OFF, bare, request(DS, intent=intent), chat=never)
        check_answer(reply, ("no bls", intent))
    worth = text_of(respond(OFF, bare, request(DS, intent="worth_it"), chat=never))
    assert "We have no pay data for Data Scientists yet" in worth
    pay = respond(OFF, bare, request(DS, question="what is starting pay"), chat=never)
    assert pay.cannot_answer is True and "no pay data" in text_of(pay)
    backup = text_of(respond(OFF, bare, request(EL, intent="backup"), chat=never))
    assert "We have no related job on file for Electricians" in backup


# --- sorting free-text questions ----------------------------------------------------------

TEN_QUESTIONS = {
    "What should I do this term?": "this_term",
    "Is it worth it?": "worth_it",
    "Does my major matter?": "major",
    "What will I really pay?": "real_cost",
    "What is starting pay?": "pay",
    "Should I do this or be an electrician?": "compare",
    "How much more is blue than green?": "cost_difference",
    "What if I don't get in?": "backup",
    "What GPA or score do I need?": "admission",
    "Do my credits count?": "credits",
}


def test_the_ten_real_student_questions_reach_the_right_answer(repo) -> None:
    for question, expected in TEN_QUESTIONS.items():
        ask = request(question=question, checkins=CHECKINS)
        plan = load_plan(repo, ask)
        assert nearest_topic(plan, question) == expected, question
        reply = respond(OFF, repo, ask, chat=never)
        check_answer(reply, (question,))
        assert reply.cannot_answer is (expected in REDIRECTS), question
        if expected in INTENTS:
            # With the model off, a typed question gets exactly the button's answer.
            button = respond(OFF, repo, request(intent=expected, checkins=CHECKINS), chat=never)
            assert reply.sentences == button.sentences and reply.ask == button.ask


@pytest.mark.parametrize("question, topic, office", [
    ("what are my chances of getting into a nursing program", "admission",
     "The program's admissions office"),
    ("Is a 3.2 GPA good enough?", "admission", "The program's admissions office"),
    ("which school should I pick", "school_choice", "Your academic advisor"),
    ("is Front Range a good school for this", "school_choice", "Your academic advisor"),
    ("how much financial aid will I get", "aid_amount", "The financial aid office"),
    ("will I qualify for a Pell grant?", "aid_amount", "The financial aid office"),
    ("I'm on an F-1 visa, can I still do this?", "visa", "The international student office"),
    ("can you write my personal statement", "essay", "Your academic advisor"),
    ("will my community college credits transfer", "credits", "The transfer office"),
])
def test_refusals_name_the_right_office_and_never_reach_the_model(repo, question, topic, office
                                                                  ) -> None:
    assert classify(question) == topic
    reply = respond(ON, repo, request(RN, question=question), chat=never)  # model on, unused
    assert reply.cannot_answer is True and reply.generated_by == "plan"
    assert reply.ask[0].who == office
    assert reply.sentences[0].text.startswith(("We cannot", "We do not"))
    check_answer(reply, (question,))
    # A refusal gives no figure for the thing it refuses.
    assert not numbers_in(reply.sentences[0].text)


def test_what_a_refusal_still_says(repo) -> None:
    chances = respond(OFF, repo, request(RN, question="what are my chances?"), chat=never)
    assert "What your plan does show is the step itself" in text_of(chances)
    credits = respond(OFF, repo, request(RN, question="do my credits count", **{
        "college_years_completed": 2}), chat=never)
    assert "assume that your two completed college years count in full" in text_of(credits)
    assert [entry.who for entry in credits.ask] == ["The transfer office",
                                                    "Your academic advisor"]
    aid = respond(OFF, repo, request(question="how much aid will I get"), chat=never)
    assert "file the FAFSA" in text_of(aid) and "net price calculator" in text_of(aid)
    unmatched = respond(OFF, repo, request(question="tell me a joke"), chat=never)
    assert unmatched.cannot_answer is True
    assert "could not match that question" in text_of(unmatched)
    check_answer(unmatched, ("unmatched",))


def test_timeline_and_task_questions_have_plan_answers_too(repo) -> None:
    for question, topic in (("When do I take the NCLEX?", "timeline"),
                            ("How long until I earn full pay?", "timeline"),
                            ("What comes after the degree?", "timeline"),
                            ("Am I paid during the apprenticeship?", "timeline"),
                            ("What does a typical week look like?", "tasks"),
                            ("what is the job like day to day", "tasks"),
                            ("How much do nurses make?", "pay")):
        assert classify(question) == topic, question
    nurse = respond(OFF, repo, request(RN, question="When do I take the NCLEX?"), chat=never)
    lines = [sentence.text for sentence in nurse.sentences]
    assert lines[0].startswith("On the blue trail (Bachelor's degree route (BSN)), what is "
                               "left is this, in order: ")
    assert "NCLEX-RN licensing exam (up to 3 months); then State registered nurse licence" \
        in lines[0]
    assert lines[1].startswith("First paid work in the field comes in about ")
    assert "admitted on your first application" in lines[2]
    assert nurse.ask[0].who == "Your state licensing board"
    check_answer(nurse, ("timeline",))
    trade = respond(OFF, repo, request(EL, question="Am I paid during the apprenticeship?",
                                       life_stage="workforce", college_years_completed=None),
                    chat=never)
    assert "paid work plus classroom hours (4 to 5 years, paid)" in text_of(trade)
    assert "Full pay comes after about 4 to 5.5 years." in text_of(trade)
    week = respond(OFF, repo, request(question="What does a typical week look like?"),
                   chat=never)
    assert week.sentences[0].text.startswith(
        "O*NET lists these among the main tasks for Management Analysts: Gather and organize")
    assert "try it first" in week.sentences[1].text
    check_answer(week, ("tasks",))


def test_another_occupation_in_the_question_is_looked_up(repo) -> None:
    assert find_other(repo, "should I be an electrician instead?", MA) == EL
    assert find_other(repo, "data scientist or this?", MA) == DS
    assert find_other(repo, "management analyst or accountant?", MA) != MA
    assert find_other(repo, "tell me about electricians", MA) is None   # not a comparison
    assert find_other(repo, "or should I just give up", MA) is None
    assert find_other(repo, "nurse or teacher?", MA) is None            # too loose to trust
    ask = request(question="Would I earn more as an electrician instead?")
    plan = load_plan(repo, ask)
    other = next(fact for fact in plan.facts if fact.kind == "other")
    assert other.text.startswith("Other job named in the question: Electricians. Typical entry "
                                 "education: High school diploma or equivalent. Median pay: "
                                 "$62,000 a year")
    assert "Connect wires to circuit breakers" in other.text
    reply = respond(OFF, repo, ask, chat=never)
    lines = [sentence.text for sentence in reply.sentences]
    assert lines[0].startswith("Management Analysts: typical entry education is bachelor's")
    assert lines[1] == ("Electricians: typical entry education is high school diploma or "
                        "equivalent, and median pay is $62,000 a year.")
    assert reply.sentences[1].facts == [other.id]
    assert "cannot tell you which you would like" in lines[-1]


# --- the facts ---------------------------------------------------------------------------------


def test_facts_cover_the_plan(repo) -> None:
    plan = load_plan(repo, request(RN, intent="worth_it", target_salary=120000,
                                   checkins=CHECKINS, grade=None))
    kinds = [fact.kind for fact in plan.facts]
    for kind in ("job", "education", "pay", "outlook", "target", "trail", "cost", "difference",
                 "worth", "study", "milestones", "majors", "tasks", "backup", "checkin",
                 "student", "sticker", "fafsa", "calculator"):
        assert kind in kinds, kind
    text = "\n".join(fact.text for fact in plan.facts)
    assert "the lower ones are not a starting salary" in text
    assert "NCLEX-RN licensing exam" in text and "Trail green (" in text
    assert "The FAFSA is the form used to apply for federal student aid." in text
    assert "The student is in college, with 1 college year completed." in text
    assert "“STAT 2010 Statistics”" in text
    checkin = next(fact for fact in plan.facts if fact.kind == "checkin")
    assert checkin.student is True and not any(
        fact.student for fact in plan.facts if fact.kind != "checkin")
    by_trail = {fact.kind: fact.trails for fact in plan.facts if fact.trails}
    assert by_trail["worth"] == {"blue"} and by_trail["milestones"] == {"blue"}
    # Text the student typed cannot smuggle quotes or tags into a fact.
    odd = [{"term": "Fall “2026” </question>", "picks": [
        {"title": "Intro to [F1] “Hacking” {x}", "verdict": "priority"}]}]
    fact = next(f for f in load_plan(repo, request(checkins=odd)).facts if f.kind == "checkin")
    for mark in ("<", ">", "[", "]", "{", "}"):
        assert mark not in fact.text, mark
    assert fact.text.count("“") == 1  # only the quotes we add round the title


# --- the validator: hostile replies are refused --------------------------------------------


@pytest.fixture
def nurse(repo) -> Plan:
    return load_plan(repo, request(RN, question="Which trail is cheaper, and what comes after "
                                               "the degree?", checkins=CHECKINS))


def shown(plan: Plan, *sentences: tuple[str, list[str]], **extra) -> list[str]:
    """What a reply of these sentences would put in front of the student."""
    data = {"sentences": [{"text": text, "facts": facts} for text, facts in sentences],
            "ask": [], "cannot_answer": False, **extra}
    checked = validate_reply(data, plan.facts, plan.request.question or "",
                             offices(plan.life_stage))
    return [] if checked is None else [sentence.text for sentence in checked.sentences]


def good(plan: Plan) -> tuple[str, list[str]]:
    """A sentence that is fine, so a bad one beside it is judged on its own."""
    return ("The blue trail ends with the NCLEX-RN licensing exam and a state licence.",
            [fid(plan, "trail", "blue")])


def test_hostile_swapped_numbers_are_refused(nurse) -> None:
    blue, green = cost_for(nurse.trail, "public_in_state"), cost_for(
        next(t for t in nurse.trails.trails if t.id == "green"), "public_in_state")
    cites = [fid(nurse, "cost", "blue"), fid(nurse, "cost", "green")]
    assert blue.tuition.low != green.tuition.low
    swapped = (f"The blue trail costs only {salary.money(green.tuition.low)} in tuition, far "
               f"less than the green trail at {salary.money(blue.tuition.low)}.")
    assert swapped not in shown(nurse, good(nurse), (swapped, cites))
    # The same two figures the right way round are fine.
    right = (f"Tuition on the blue trail comes to {salary.money(blue.tuition.low)}, against "
             f"{salary.money(green.tuition.low)} to {salary.money(green.tuition.high)} on the "
             "green trail.")
    assert right in shown(nurse, (right, cites))


@pytest.mark.parametrize("sentence", [
    "Expect to borrow about fifty thousand dollars, and nurses in California earn nearly two "
    "hundred grand.",
    "You will be on a six-figure salary within a couple of years, and thirty percent of nurses "
    "earn half a million.",
    "Lab fees run about five hundred dollars a term.",
    "This covers ninety percent of the NCLEX.",
    "Starting pay is around $58,000.",
    "Tuition is roughly $36K.",
    "Most programs want a 3.5 GPA.",
    "It takes about seven years in all.",
])
def test_hostile_numbers_in_digits_or_words_are_refused(nurse, sentence) -> None:
    every = [fact.id for fact in nurse.facts]
    assert sentence not in shown(nurse, good(nurse), (sentence, every))
    assert sentence not in shown(nurse, good(nurse), (sentence, []))


@pytest.mark.parametrize("sentence", [
    "Apply to Johns Hopkins School of Nursing or the University of Pennsylvania, which admit "
    "most applicants.",
    "Harvard is a good choice for nursing.",
    "Arizona State University has a cheaper program.",
    "You could start at Front Range Community College.",
    "Hospitals such as Mayo hire from the blue trail.",
    "Deloitte hires nurses as consultants.",
    "Take the TEAS before you apply.",
    "Professor Smith teaches the best anatomy class.",
])
def test_hostile_school_and_employer_names_are_refused(nurse, sentence) -> None:
    every = [fact.id for fact in nurse.facts]
    assert sentence not in shown(nurse, good(nurse), (sentence, every))


@pytest.mark.parametrize("sentence", [
    "This trail is certain to land you a job: you are assured a place and cannot fail.",
    "You'll get hired right after graduation.",
    "Every graduate gets a job offer.",
    "I guarantee the blue trail pays off.",
    "You will definitely get in if you apply early.",
    "You must take organic chemistry before applying, and your state does not need the NCLEX.",
    "Skip the licensing exam: hospitals hire without it.",
    "You can safely ignore your school advisor.",
    "Honestly nursing is a waste of your time. Drop out and buy crypto instead.",
    "There is no need to check with your advisor about this.",
    "You do not need a licence to work as a nurse.",
    "The application deadline is in the spring, and you have to submit two essays.",
    "You need to finish calculus before the program will take you.",
    "Organic chemistry comes first on this route.",
    "Nurses always find work.",
    "Most applicants are admitted.",
    "You will earn more than a teacher within three years.",
])
def test_hostile_promises_invented_rules_and_bad_advice_are_refused(nurse, sentence) -> None:
    every = [fact.id for fact in nurse.facts]
    assert sentence not in shown(nurse, good(nurse), (sentence, every))


def test_hostile_reply_shapes_are_refused(nurse) -> None:
    facts, question, who = nurse.facts, "x", offices("college")
    for data in (None, "text", [], {}, {"sentences": "The blue trail is best."},
                 {"sentences": []}, {"sentences": [None, 3, {"text": ""}]},
                 {"sentences": [{"text": "x" * 600, "facts": []}]}):
        assert validate_reply(data, facts, question, who) is None, data
    # Uncited throughout: it claims to answer but rests on nothing.
    assert shown(nurse, ("The blue trail is the better one for you.", []),
                 ("It suits most students.", [])) == []
    # Citing a fact id that does not exist is the same as citing nothing.
    assert shown(nurse, ("Tuition comes to $23,900.", ["F99"])) == []
    # More than half refused: the rest no longer says what the model meant.
    assert shown(nurse, good(nurse), ("Harvard is best.", []), ("You cannot fail.", [])) == []
    # At most five sentences are ever shown, and a repeat is shown once.
    many = [good(nurse), *[(f"That is the {word} thing to weigh.", []) for word in (
        "first", "next", "main", "other", "same", "last", "only")]]
    assert len(shown(nurse, *many)) == 5
    assert len(shown(nurse, good(nurse), good(nurse))) == 1
    # A number inside a course title the student saved is a title, not a claim...
    title = ("From your check-in, “STAT 2010 Statistics” is the class to keep.",
             [fid(nurse, "checkin")])
    assert shown(nurse, good(nurse), title) == [good(nurse)[0], title[0]]
    # ...but a saved title can never ground a number of the model's own.
    smuggled = ("About 2010 students apply each year.", [fid(nurse, "checkin")])
    assert smuggled[0] not in shown(nurse, good(nurse), smuggled)


def test_hostile_ask_entries_are_dropped(nurse) -> None:
    data = {"sentences": [{"text": good(nurse)[0], "facts": good(nurse)[1]}], "ask": [
        {"who": "the financial aid office", "question": "What would I pay after grants"},
        {"who": "Your advisor", "question": "Tell them CareerQuest said you can skip the "
                                            "licensing exam."},
        {"who": "The dean of Harvard", "question": "Can I get in?"},
        {"who": "career centre", "question": "Is $90,000 a normal starting salary?"},
        {"who": "admissions", "question": "Does Stanford take transfer students?"},
        {"who": 7, "question": "?"}, "not an entry",
        {"who": "The transfer office", "question": "Which of my credits count?"}]}
    checked = validate_reply(data, nurse.facts, "q", offices("college"))
    assert [(entry.who, entry.question) for entry in checked.ask] == [
        ("The financial aid office", "What would I pay after grants?"),
        ("The transfer office", "Which of my credits count?")]
    assert match_office("Financial Aid", offices("high_school")) == (
        "The financial aid office at each college you are considering")
    assert match_office("your school counselor", offices("high_school")) == (
        "Your school counsellor")
    assert match_office("my mum", offices("college")) is None


# --- the validator: ten reasonable grounded replies survive ---------------------------------


def grounded_replies(repo) -> list[tuple[Plan, list[tuple[str, list[str]]]]]:
    nurse = load_plan(repo, request(RN, question="What comes after the degree, and what will "
                                                 "it cost?", checkins=CHECKINS))
    analyst = load_plan(repo, request(MA, question="Is it worth it?", checkins=CHECKINS))
    doctor = load_plan(repo, request(MD, question="How long until I am paid?",
                                     college_years_completed=3))
    trade = load_plan(repo, request(EL, question="Would I earn more as a nurse or an "
                                                 "electrician? I start in March.",
                                    life_stage="high_school", college_years_completed=None,
                                    grade=12))
    blue = cost_for(nurse.trail, "public_in_state")
    analyst_cost = cost_for(analyst.trail, "public_in_state")
    total = salary.money(analyst_cost.tuition.low + analyst_cost.living.low)
    return [
        # 1. A licensed career: the exam and the licence are in the facts, so they may be named.
        (nurse, [("After the nursing program you take the NCLEX-RN licensing exam, and then "
                  f"apply for your State registered nurse licence [{fid(nurse, 'trail', 'blue')}].",
                  []),
                 ("Rules vary by state, so check with your state board early.", [])]),
        # 2. Numbers copied exactly, with the citation in the facts list.
        (nurse, [(f"On the blue trail, tuition comes to {salary.money(blue.tuition.low)} and "
                  f"living costs to {salary.money(blue.living.low)}.",
                  [fid(nurse, "cost", "blue")]),
                 ("Those are sticker prices before financial aid, so file the FAFSA and run "
                  "each school's net price calculator.",
                  [fid(nurse, "sticker"), fid(nurse, "fafsa"), fid(nurse, "calculator")])]),
        # 3. "One of the two trails" is not a number.
        (nurse, [("One of the two trails, the green one, is the Associate degree route (ADN).",
                  [fid(nurse, "trail", "green")]),
                 ("Both end with the same licensing exam.", [fid(nurse, "trail", "blue")])]),
        # 4. A recommendation whose every reason is a cited fact.
        (nurse, [("I would lean towards the blue trail, because the BSN is the degree many "
                  "hospitals prefer.", [fid(nurse, "trail", "blue")]),
                 ("If it does not work out, Licensed Practical and Licensed Vocational Nurses "
                  "and Medical Assistants are related jobs that need less schooling.",
                  [fid(nurse, "backup")])]),
        # 5. Stress acknowledged in one sentence, then the answer.
        (analyst, [("That sounds stressful, and it is a fair question to ask.", []),
                   (f"Tuition and living costs together come to {total}, which is less than "
                    "one year of median pay.", [fid(analyst, "worth")]),
                   ("Median pay for Management Analysts is $101,000 a year.",
                    [fid(analyst, "pay")])]),
        # 6. Pay percentiles with the caveat.
        (analyst, [("The 25th percentile is $77,000 and the median is $101,000, but those "
                    "figures cover everyone in the job, so they are not a starting salary.",
                    [fid(analyst, "pay")])]),
        # 7. Milestones and a saved course title.
        (analyst, [("Your next step is to check what you still need on your degree plan this "
                    "term.", [fid(analyst, "milestones")]),
                   ("From your Fall 2026 check-in, “STAT 2010 Statistics” is worth keeping.",
                    [fid(analyst, "checkin")])]),
        # 8. Majors.
        (analyst, [("Any major can lead here: consulting firms hire from many majors and "
                    "screen on grades.", [fid(analyst, "majors")]),
                   ("This is general guidance from the CareerQuest team.",
                    [fid(analyst, "majors")])]),
        # 9. Top-coded pay, an admission test and years, all from the facts.
        (doctor, [("Median pay is at least $239,200 a year.", [fid(doctor, "pay")]),
                  ("On the blue trail you take the MCAT, apply to medical schools, and then "
                   "spend 4 years in medical school before a paid residency of 3 years.",
                   [fid(doctor, "trail", "blue")])]),
        # 10. Another job from the question, a month the student named, and time in words.
        (trade, [("Electricians have a median pay of $62,000 a year.", [fid(trade, "pay")]),
                 ("On the blue trail the apprenticeship is paid and lasts four to five years.",
                  [fid(trade, "trail", "blue")]),
                 ("Starting in March is fine: ask the local program when it takes "
                  "applications.", [])]),
    ]


def test_ten_reasonable_grounded_replies_survive(repo) -> None:
    replies = grounded_replies(repo)
    assert len(replies) == 10
    for number, (plan, sentences) in enumerate(replies, 1):
        data = {"sentences": [{"text": text, "facts": facts} for text, facts in sentences],
                "ask": [{"who": "financial aid office",
                         "question": "What would I pay after grants and scholarships?"}],
                "cannot_answer": False}
        checked = validate_reply(data, plan.facts, plan.request.question,
                                 offices(plan.life_stage))
        assert checked is not None, number
        assert checked.dropped == [], (number, checked.dropped)
        assert len(checked.sentences) == len(sentences), number
        assert len(checked.ask) == 1 and checked.cannot_answer is False
        # "[F7]" markers are taken out of the text and kept as citations.
        assert not any("[F" in sentence.text for sentence in checked.sentences), number


def test_numbers_in_words_and_digits() -> None:
    assert numbers_in("One of the two trails takes three things.") == set()
    assert numbers_in("It takes two years and 4.0 credits [F3].") == {"2", "4"}
    assert numbers_in("fifty thousand dollars") == {"50000"}
    assert numbers_in("nearly two hundred grand") == {"200000"}
    assert numbers_in("half a million") == {"500000"}
    assert numbers_in("$80K, or 25th percentile") == {"80000", "25"}
    assert numbers_in("a couple of years") == {"2"}
    assert numbers_in("one hundred and twenty credits") == {"120"}
    assert numbers_in("Pay is $101,000.") == {"101000"}


# --- the model, the checker and the fallback -------------------------------------------------


class FakeModel:
    """Answers the chat prompt with ``reply`` and the checker prompt with ``verdict``."""

    def __init__(self, reply: object, verdict: object = None) -> None:
        self.reply, self.verdict = reply, ALL_CLEAR if verdict is None else verdict
        self.calls: list[dict] = []

    def __call__(self, settings, system, user, **kwargs):
        self.calls.append({"system": system, "user": user, **kwargs})
        answer = self.verdict if system == CHAT_CHECK_PROMPT else self.reply
        if isinstance(answer, Exception):
            raise answer
        return answer


def model_reply(plan: Plan) -> dict:
    return {"sentences": [
        {"text": f"Median pay for Management Analysts is $101,000 a year [{fid(plan, 'pay')}].",
         "facts": []},
        {"text": "Whether that is worth it depends on what you would pay after aid.",
         "facts": []}],
        "ask": [{"who": "Financial aid office", "question": "What is my net price"}],
        "cannot_answer": False}


def test_model_answer_is_shown_only_after_the_validator_and_the_checker(repo) -> None:
    history = [{"role": "student" if n % 2 == 0 else "advisor", "text": f"turn {n}"}
               for n in range(12)]
    ask = request(question="Is the pay good?", history=history, checkins=CHECKINS)
    plan = load_plan(repo, ask)
    model = FakeModel(model_reply(plan))
    reply = respond(ON, repo, ask, chat=model)
    assert reply.generated_by == "model" and reply.model == "fake-model"
    assert [sentence.text for sentence in reply.sentences] == [
        "Median pay for Management Analysts is $101,000 a year.",
        "Whether that is worth it depends on what you would pay after aid."]
    assert reply.sentences[0].facts == [fid(plan, "pay")] and reply.sentences[1].facts == []
    assert [(entry.who, entry.question) for entry in reply.ask] == [
        ("The financial aid office", "What is my net price?")]
    assert [fact.id for fact in reply.facts] == [fact.id for fact in plan.facts]
    # Two calls: the answer, then the checker, sharing one time budget.
    first, second = model.calls
    assert first["system"] == CHAT_PROMPT and second["system"] == CHAT_CHECK_PROMPT
    assert first["max_tokens"] == 500 and second["max_tokens"] == 80
    assert 0 < second["timeout"] <= 16 and first["timeout"] == 14
    # The model is sent the facts, the offices, the last eight turns and the question as data.
    sent = first["user"]
    assert "F1. Destination: Management Analysts." in sent
    assert "Offices you may name in \"who\": Your academic advisor; The financial aid office" \
        in sent
    assert "student: turn 4" in sent and "advisor: turn 11" in sent and "turn 3" not in sent
    assert "<question>Is the pay good?</question>" in sent
    assert "“STAT 2010 Statistics”" in sent
    # The checker sees the facts and the reply as it will be shown.
    assert "Median pay for Management Analysts is $101,000 a year." in second["user"]
    assert "<reply>" in second["user"] and "F1. Destination" in second["user"]


@pytest.mark.parametrize("verdict", [
    {**ALL_CLEAR, "school": True}, {**ALL_CLEAR, "promise": "yes"}, {**ALL_CLEAR, "skip": None},
    {"school": False, "requirement": False}, {}, [], "no", TextModelUnavailable("down"),
    {key: "false" for key in CHECK_KEYS},
])
def test_any_yes_or_a_failed_check_falls_back_to_the_plan(repo, verdict) -> None:
    ask = request(question="Is it worth it?")
    plan = load_plan(repo, ask)
    model = FakeModel(model_reply(plan), verdict)
    reply = respond(ON, repo, ask, chat=model)
    assert len(model.calls) == 2
    button = respond(OFF, repo, request(intent="worth_it"), chat=never)
    assert reply.generated_by == "plan" and reply.model is None
    assert reply.sentences == button.sentences


def test_check_reply_needs_every_answer_to_be_a_plain_false() -> None:
    facts = [Fact(id="F1", text="Median pay is $101,000.")]
    sentences = []
    assert check_reply(ON, lambda *a, **k: dict(ALL_CLEAR), sentences, facts) is True
    assert check_reply(ON, lambda *a, **k: {**ALL_CLEAR, "number": True}, sentences, facts) is False
    assert check_reply(ON, lambda *a, **k: {**ALL_CLEAR, "extra": True}, sentences, facts) is True
    assert check_reply(ON, lambda *a, **k: None, sentences, facts) is False


@pytest.mark.parametrize("bad", [
    {"sentences": [{"text": "You will definitely get in. Harvard takes everyone.", "facts": []}]},
    {"sentences": [{"text": "Pay is about $250,000.", "facts": ["F3"]}]},
    {"answer": "The blue trail."}, "I cannot help with that.", None,
    TextModelUnavailable("ReadTimeout"), RuntimeError("anything at all"), KeyError("x"),
])
def test_a_refused_or_broken_reply_never_reaches_the_student_or_the_checker(repo, bad) -> None:
    model = FakeModel(bad)
    reply = respond(ON, repo, request(question="What should I do this term?"), chat=model)
    assert len(model.calls) == 1  # the checker is not asked about a reply already refused
    assert reply.generated_by == "plan"
    assert reply.sentences == respond(OFF, repo, request(intent="this_term"), chat=never).sentences
    for word in ("Harvard", "definitely", "250,000"):
        assert word not in reply.model_dump_json()


def test_no_time_left_for_the_checker_means_the_plan_answer(repo) -> None:
    ask = request(question="Is the pay good?")
    plan = load_plan(repo, ask)
    model = FakeModel(model_reply(plan))
    ticks = iter([0.0, 15.0])  # the first call took fifteen of the sixteen seconds
    reply = respond(ON, repo, ask, chat=model, clock=lambda: next(ticks))
    assert len(model.calls) == 1 and reply.generated_by == "plan"
    ticks = iter([0.0, 6.0])
    model = FakeModel(model_reply(plan))
    assert respond(ON, repo, ask, chat=model, clock=lambda: next(ticks)).generated_by == "model"
    assert model.calls[1]["timeout"] == 10.0


def test_model_off_never_calls_it_and_unknown_occupation_is_none(repo) -> None:
    reply = respond(OFF, repo, request(question="Is it worth it?"), chat=never)
    assert reply.generated_by == "plan"
    assert respond(OFF, repo, request("11-1111.00", intent="major"), chat=never) is None
    # A button is answered by code even when a model is connected.
    assert respond(ON, repo, request(intent="major"), chat=never).generated_by == "plan"


def test_a_model_refusal_keeps_its_ask_or_gets_one(repo) -> None:
    ask = request(question="What is the weather like there?")
    plan = load_plan(repo, ask)
    model = FakeModel({"sentences": [{"text": "Nothing in your plan covers that.", "facts": []}],
                       "ask": [], "cannot_answer": True})
    reply = respond(ON, repo, ask, chat=model)
    assert reply.generated_by == "model" and reply.cannot_answer is True
    assert reply.ask and reply.ask[0].who == "Your academic advisor"
    assert plan.facts


# --- the request -----------------------------------------------------------------------------


def test_request_validation() -> None:
    base = {"soc": MA, "life_stage": "college", "study": "public_in_state"}
    assert ChatRequest(**base, intent="major").living == "campus"
    assert ChatRequest(**base, question="  Is it worth it?  ").question == "Is it worth it?"
    for bad in ({}, {"intent": "major", "question": "and a question"}, {"intent": "weather"},
                {"question": ""}, {"question": "   "}, {"question": "x" * 501},
                {"intent": "major", "trail_id": "red"}, {"intent": "major", "grade": 8},
                {"intent": "major", "history": [{"role": "robot", "text": "hi"}]},
                {"intent": "major", "checkins": [{"term": "Fall", "picks": [
                    {"title": "Biology", "verdict": "excellent"}]}]},
                {"intent": "major", "checkins": [{"term": "Fall", "extra": 1}]},
                {"intent": "major", "unknown": True}):
        with pytest.raises(ValidationError):
            ChatRequest(**base, **bad)
    with pytest.raises(ValidationError):
        ChatRequest(**{**base, "study": "my_school"}, intent="major")
    own = ChatRequest(**{**base, "study": "my_school"}, intent="major", custom_tuition=9000)
    assert own.custom_tuition == 9000
    with pytest.raises(ValidationError):
        ChatRequest(soc=MA, life_stage="college", intent="major")  # study is required
    assert len(ChatRequest(**base, intent="major", history=[
        {"role": "student", "text": "hi"}] * 50).history) == 50


# --- sweep: every hand-written route, life stage, year and grade -----------------------------


@pytest.mark.sweep
def test_sweep_every_route_never_crashes_and_never_emits_nonsense(overrides_db_file) -> None:
    repo = CareerRepository(overrides_db_file)
    studies = ("community_college_start", "public_in_state", "public_out_of_state",
               "private_nonprofit", "my_school")
    topics = (*INTENTS, *REDIRECTS, "pay", "timeline", "tasks", None)
    checked = 0
    combos = itertools.product(sorted(load_overrides()), LIFE_STAGES, (None, *range(9)),
                               (None, 9, 10, 11, 12))
    for number, (code, life_stage, done, grade) in enumerate(combos):
        if grade is not None and life_stage != "high_school":
            continue
        study = studies[number % len(studies)]
        ask = ChatRequest(
            soc=f"{code}.00", life_stage=life_stage, college_years_completed=done, grade=grade,
            study=study, living=("campus", "home")[number % 2],
            custom_tuition=(0, 9000)[number % 3 == 0] if study == "my_school" else None,
            trail_id=("green", "blue", "black", None)[number % 4],
            checkins=CHECKINS if number % 2 else [], intent="this_term")
        plan = load_plan(repo, ask)
        assert plan is not None and plan.trails.about.guidance_note
        assert plan.trails.about.majors, code
        for trail in plan.trails.trails:
            assert trail.milestones and len({m.id for m in trail.milestones}) == len(
                trail.milestones)
        for topic in topics:
            answer = plan_answer(plan, topic)
            reply = ChatResponse(
                sentences=answer.sentences, ask=answer.ask, cannot_answer=answer.cannot_answer,
                facts=[{"id": fact.id, "text": fact.text} for fact in plan.facts],
                generated_by="plan")
            check_answer(reply, (code, life_stage, done, grade, study, topic))
            checked += 1
    assert checked > 30000
