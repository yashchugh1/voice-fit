"""FastAPI server: chat API + the voice-first web UI."""
from __future__ import annotations

import logging
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config  # noqa: F401  (loads .env)
from . import coach, foodsource, llm, onboarding, stt, targets, tts
from .nutrition import MEAL_IDEAS

logging.basicConfig(level=logging.INFO)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

app = FastAPI(title="Bolo Fit Coach", version="0.1.0")


class Turn(BaseModel):
    role: str
    text: str


class ChatRequest(BaseModel):
    message: str = Field(default="", max_length=2000)
    lang: str = "hi"
    profile: dict[str, Any] = Field(default_factory=dict)
    meals: list[dict[str, Any]] = Field(default_factory=list)
    now: str | None = None  # client's local time, ISO 8601
    history: list[Turn] = Field(default_factory=list)
    burned: float = Field(default=0, ge=0, le=5000)  # exercise kcal logged today (diary)
    water_ml: float = Field(default=0, ge=0, le=20000)  # water logged today (diary)
    water_goal_ml: float = Field(default=0, ge=0, le=10000)
    days: list[dict[str, Any]] = Field(default_factory=list)  # recent days from the diary history
    weights: list[dict[str, Any]] = Field(default_factory=list)  # weigh-ins [{date, kg}]


class GuardRequest(BaseModel):
    message: str = Field(default="", max_length=2000)
    lang: str = "hi"


@app.post("/api/guard")
def guard(req: GuardRequest) -> dict:
    """Instant safety check (rules only, no AI) that the web app runs on every sentence before
    anything else: emergencies, self-harm, adult, off-topic, medication and unsafe-goal requests."""
    from . import guardrails
    from .lang import detect_lang
    lang = detect_lang(req.message, default=req.lang if req.lang in ("hi", "en") else "hi")
    r = guardrails.check_input(guardrails.trim_input(req.message), lang)
    if r is None:
        return {"blocked": False}
    return {"blocked": True, "category": r.category, "text": r.text, "speak": r.speak, "lang": lang}


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "llm": llm.available(), "model": llm.model_name() if llm.available() else None,
            "tts": "sarvam" if tts.available() else "browser",
            "stt": "sarvam" if stt.available() else "browser"}


@app.post("/api/stt")
async def transcribe(request: Request, lang: str = "hi") -> Response:
    """Body: the recorded WAV. Returns {text, lang}. 204 means: use the browser's recognition instead."""
    audio = await request.body()
    if len(audio) > stt.MAX_BYTES:
        return JSONResponse({"error": "audio too long"}, status_code=413)
    result = stt.transcribe(audio, lang, request.headers.get("content-type", "audio/wav"))
    if result is None:
        return Response(status_code=204)
    return JSONResponse(result)


class TTSRequest(BaseModel):
    text: str = Field(default="", max_length=2000)
    lang: str = "hi"


@app.post("/api/tts")
def speak(req: TTSRequest) -> Response:
    """MP3 of a reply in Sarvam's Ritu voice. 204 means: use the browser voice instead."""
    audio = tts.synthesize(req.text, req.lang)
    if audio is None:
        return Response(status_code=204)
    return Response(content=audio, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})


@app.post("/api/targets")
def compute_targets(profile: dict[str, Any]) -> dict:
    """Daily calorie and protein targets from age, sex, height, weight, goal weight and activity."""
    return targets.compute(profile)


class OnboardRequest(BaseModel):
    step: str | None = None
    answer: str = Field(default="", max_length=2000)
    profile: dict[str, Any] = Field(default_factory=dict)
    lang: str = "hi"


@app.post("/api/onboard")
def onboard(req: OnboardRequest) -> dict:
    """Voice onboarding: one answer in, the next question out (age, height, weight, target weight)."""
    return onboarding.step(req.step, req.answer, req.profile, req.lang)


@app.get("/api/foods")
def foods() -> dict:
    return {"foods": foodsource.foods(), "meal_ideas": MEAL_IDEAS}


@app.post("/api/chat")
def chat(req: ChatRequest) -> dict:
    now = None
    if req.now:
        try:
            now = datetime.fromisoformat(req.now.replace("Z", "+00:00"))
        except ValueError:
            now = None
    return coach.reply(
        req.message,
        profile=req.profile,
        meals=req.meals[-30:],
        burned=req.burned,
        water_ml=req.water_ml,
        water_goal_ml=req.water_goal_ml,
        days=req.days[-31:],
        weights=req.weights[-60:],
        now=now,
        lang_hint=req.lang,
        history=[t.model_dump() for t in req.history[-6:]],
    )


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
