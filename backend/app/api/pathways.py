"""Destinations, trails, the advisor's take, the semester check-in and the plan chat.

The contract is docs/pathways-design.md with the additions in docs/pathways-v2.md. The logic
lives in app/pathways; these routes only open the career database, check that the occupation
exists and pass things along.
"""

from pathlib import Path as FilePath

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings, get_settings
from app.pathways.advisor import advise
from app.pathways.chat import crisis_reply, respond
from app.pathways.courses import (
    MAX_IMAGE_BYTES,
    advise_courses,
    image_type,
    read_image,
    read_text,
)
from app.pathways.destinations import rank_destinations
from app.pathways.plan import credit_pace, trail_plan
from app.repositories.careers import CareerDataUnavailable, CareerRepository
from app.schemas.pathways import (
    AdvisorRequest,
    AdvisorResponse,
    ChatRequest,
    ChatResponse,
    CourseAdvice,
    CourseAdviceRequest,
    CourseList,
    DestinationsRequest,
    DestinationsResponse,
    ReadTextRequest,
    TrailsRequest,
    TrailsResponse,
)

router = APIRouter(prefix="/pathways", tags=["pathways"])

UNKNOWN_OCCUPATION = "No O*NET occupation has that code."


def get_repository(settings: Settings = Depends(get_settings)) -> CareerRepository:
    try:
        return CareerRepository(FilePath(settings.career_db_path))
    except CareerDataUnavailable as exc:
        raise HTTPException(
            503,
            detail="Career data is not built yet. Run scripts/setup_data.py in backend.",
        ) from exc


@router.post("/destinations", response_model=DestinationsResponse)
def destinations(
    request: DestinationsRequest,
    repo: CareerRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
) -> DestinationsResponse:
    return rank_destinations(repo, request, FilePath(settings.career_db_path))


@router.post("/trails", response_model=TrailsResponse)
def trails(
    request: TrailsRequest, repo: CareerRepository = Depends(get_repository)
) -> TrailsResponse:
    plan = trail_plan(repo, request.soc, request.life_stage.value,
                      request.college_years_completed, request.target_salary,
                      request.living, request.custom_tuition, request.grade)
    if plan is None:
        raise HTTPException(404, detail=UNKNOWN_OCCUPATION)
    return plan


@router.post("/advisor", response_model=AdvisorResponse)
def advisor(
    request: AdvisorRequest,
    repo: CareerRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
) -> AdvisorResponse:
    plan = trail_plan(repo, request.soc, request.life_stage.value,
                      request.college_years_completed, request.target_salary,
                      request.living, request.custom_tuition, request.grade)
    if plan is None:
        raise HTTPException(404, detail=UNKNOWN_OCCUPATION)
    return advise(settings, plan, request)


@router.post("/courses/read-text", response_model=CourseList)
def courses_read_text(
    request: ReadTextRequest, response: Response, settings: Settings = Depends(get_settings)
) -> CourseList:
    response.headers["Cache-Control"] = "no-store"
    life_stage = request.life_stage.value if request.life_stage else None
    return read_text(settings, request.text, life_stage=life_stage)


@router.post("/courses/read-image", response_model=CourseList)
async def courses_read_image(
    response: Response,
    file: UploadFile = File(...),
    settings: Settings = Depends(get_settings),
) -> CourseList:
    """Read a screenshot of a course list. The image stays in memory and is never stored."""
    response.headers["Cache-Control"] = "no-store"
    limit = min(MAX_IMAGE_BYTES, settings.max_upload_bytes)
    try:
        data = await file.read(limit + 1)
    finally:
        await file.close()
    if len(data) > limit:
        raise HTTPException(
            413, detail="Choose an image smaller than 5 MB, or paste the list instead.",
            headers={"Cache-Control": "no-store"})
    mime = image_type(data)
    if mime is None:
        raise HTTPException(
            422, detail="Choose a PNG, JPG or WebP image, or paste the list instead.",
            headers={"Cache-Control": "no-store"})
    # The model call blocks, so it runs off the event loop.
    return await run_in_threadpool(read_image, settings, mime, data)


@router.post("/courses/advise", response_model=CourseAdvice)
def courses_advise(
    request: CourseAdviceRequest,
    repo: CareerRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
) -> CourseAdvice:
    detail = repo.occupation(request.soc)
    if detail is None:
        raise HTTPException(404, detail=UNKNOWN_OCCUPATION)
    pace = credit_pace(repo, request.soc, request.trail_rating)
    return advise_courses(settings, detail, request, pace=pace)


@router.post("/chat", response_model=ChatResponse)
def chat(
    request: ChatRequest, response: Response, settings: Settings = Depends(get_settings)
) -> ChatResponse:
    """"Ask about my plan": one of the six buttons (``intent``) or a typed ``question``.

    The crisis check runs first, before the database is opened or a model is called, so a
    student in distress gets the fixed reply even when the career data is not built. The
    conversation is never stored: the browser sends the last few turns with each question.
    """
    response.headers["Cache-Control"] = "no-store"
    crisis = crisis_reply(request)
    if crisis is not None:
        return crisis
    answer = respond(settings, get_repository(settings), request)
    if answer is None:
        raise HTTPException(404, detail=UNKNOWN_OCCUPATION,
                            headers={"Cache-Control": "no-store"})
    return answer
