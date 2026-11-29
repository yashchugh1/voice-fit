"""Plans and trends the AI coach can ask for. Deterministic Python: the model words the answer,
these functions decide the numbers (workout volume, meal calories, safe weekly rates, averages)."""
from __future__ import annotations

from datetime import date

from . import nutrition as n

# Home exercises. `camera` = the Workout tab can count reps and check form for it.
EXERCISES = {
    "squat": {"name": "Squats", "hi": "Squats", "met": 5.0, "camera": True, "stresses": {"knee"}},
    "lunge": {"name": "Lunges", "hi": "Lunges", "met": 4.0, "camera": True, "stresses": {"knee", "back"}},
    "pushup": {"name": "Push-ups", "hi": "Push-ups", "met": 3.8, "camera": True, "stresses": {"wrist", "shoulder"}},
    "jumping_jack": {"name": "Jumping jacks", "hi": "Jumping jacks", "met": 8.0, "camera": True, "stresses": {"knee", "back", "pregnancy"}},
    "plank": {"name": "Plank", "hi": "Plank", "met": 3.3, "camera": True, "stresses": {"back", "wrist", "shoulder", "pregnancy"}},
    "glute_bridge": {"name": "Glute bridges", "hi": "Glute bridge", "met": 3.5, "camera": False, "stresses": set()},
    "wall_pushup": {"name": "Wall push-ups", "hi": "Wall push-ups", "met": 2.8, "camera": False, "stresses": set()},
    "brisk_walk": {"name": "Brisk walk", "hi": "Tez walk", "met": 4.3, "camera": False, "stresses": set()},
    "yoga": {"name": "Yoga and stretching", "hi": "Yoga aur stretching", "met": 2.5, "camera": False, "stresses": set()},
    "cycling": {"name": "Cycling", "hi": "Cycling", "met": 6.8, "camera": False, "stresses": set()},
}
SUBSTITUTE = {"squat": "glute_bridge", "lunge": "glute_bridge", "jumping_jack": "brisk_walk",
              "pushup": "wall_pushup", "plank": "glute_bridge"}

# Day templates by focus: (exercise, sets, reps or seconds for plank). Repeated across the week.
TEMPLATES = {
    "full": [
        [("squat", 3, 12), ("pushup", 3, 8), ("plank", 3, 30), ("jumping_jack", 2, 20)],
        [("brisk_walk", 1, 20), ("yoga", 1, 10)],
        [("lunge", 3, 10), ("pushup", 3, 8), ("plank", 3, 30), ("squat", 2, 15)],
    ],
    "fat_loss": [
        [("jumping_jack", 3, 25), ("squat", 3, 15), ("pushup", 3, 8), ("plank", 2, 30)],
        [("brisk_walk", 1, 30)],
        [("lunge", 3, 12), ("jumping_jack", 3, 25), ("plank", 3, 30)],
    ],
    "strength": [
        [("squat", 4, 12), ("pushup", 4, 10), ("plank", 3, 40)],
        [("lunge", 4, 10), ("glute_bridge", 3, 15), ("plank", 3, 40)],
        [("yoga", 1, 15), ("brisk_walk", 1, 15)],
    ],
    "legs": [[("squat", 4, 15), ("lunge", 3, 12), ("glute_bridge", 3, 15)], [("brisk_walk", 1, 25)]],
    "upper": [[("pushup", 4, 10), ("plank", 3, 40), ("wall_pushup", 2, 12)], [("yoga", 1, 15)]],
    "mobility": [[("yoga", 1, 20), ("brisk_walk", 1, 15)]],
}
LEVEL = {"beginner": 0.7, "intermediate": 1.0, "advanced": 1.3}
AVOIDS = {"knee", "back", "wrist", "shoulder", "pregnancy"}


def _scale(reps: int, level: str, ex: str) -> int:
    """Scale by level and round to numbers a trainer would say: plank in 5 s steps, reps even (5s from 15 up)."""
    if ex in ("brisk_walk", "yoga", "cycling"):
        return reps  # minutes
    x = reps * LEVEL.get(level, 0.7)
    if ex == "plank":
        return max(15, int(round(x / 5) * 5))
    if x >= 15:
        return int(round(x / 5) * 5)
    return max(6, int(round(x / 2) * 2))


def workout_plan(days: int = 3, minutes: int = 20, level: str = "beginner", focus: str = "full",
                 avoid: list[str] | None = None, weight_kg: float = 70.0) -> dict:
    days = max(1, min(int(days or 3), 7))
    minutes = max(10, min(int(minutes or 20), 60))
    level = level if level in LEVEL else "beginner"
    template = TEMPLATES.get(focus, TEMPLATES["full"])
    avoid_set = {a for a in (avoid or []) if a in AVOIDS}
    out = []
    for d in range(days):
        moves = []
        used: set[str] = set()
        for ex, sets, reps in template[d % len(template)]:
            if EXERCISES[ex]["stresses"] & avoid_set:
                # first substitute that is safe and not already in today's list
                options = [SUBSTITUTE.get(ex, "brisk_walk"), "brisk_walk", "yoga", "wall_pushup"]
                ex = next((o for o in options if not EXERCISES[o]["stresses"] & avoid_set and o not in used), None)
                if ex is None:
                    continue
                if ex in ("brisk_walk", "yoga"):
                    sets, reps = 1, 10
            if ex in used:
                continue
            used.add(ex)
            e = EXERCISES[ex]
            amount = _scale(reps, level, ex)
            unit = "min" if ex in ("brisk_walk", "yoga", "cycling") else ("sec hold" if ex == "plank" else "reps")
            moves.append({"exercise": e["name"], "sets": sets, "amount": amount, "unit": unit, "camera_counts_reps": e["camera"]})
        avg_met = sum(EXERCISES[k]["met"] for k, *_ in template[d % len(template)]) / max(len(template[d % len(template)]), 1)
        out.append({"day": d + 1, "moves": moves, "est_kcal": n.kcal_burned(minutes, avg_met, weight_kg)})
    return {
        "days": out,
        "minutes_per_day": minutes,
        "level": level,
        "avoided_because_of": sorted(avoid_set),
        "rest_note": "Rest or a light walk on the other days; stop if anything hurts.",
        "tip": "Squats, push-ups, lunges, jumping jacks and plank can be done in the Workout tab: the camera counts reps and corrects form.",
    }


SLOT_SHARE = {"breakfast": 0.25, "lunch": 0.35, "snack": 0.10, "dinner": 0.30}


def meal_plan(target_kcal: int, protein_target: int, diet: str = "veg", jain: bool = False,
              slots: list[str] | None = None) -> dict:
    slots = [s for s in (slots or list(SLOT_SHARE)) if s in SLOT_SHARE] or list(SLOT_SHARE)
    share_total = sum(SLOT_SHARE[s] for s in slots)
    used: set[str] = set()
    plan, kcal_sum, protein_sum = [], 0, 0
    for s in slots:
        budget = target_kcal * SLOT_SHARE[s] / share_total
        ideas = [m for m in n.suggest_meals(budget * 1.15, protein_target, diet=diet, jain=jain, slot=s, limit=6) if m["name"] not in used]
        if not ideas:
            continue
        pick = min(ideas, key=lambda m: abs(m["kcal"] - budget) - m["protein"] * 2)
        used.add(pick["name"])
        plan.append({"meal": s, "name": pick["name"], "name_hinglish": pick["hi"], "kcal": pick["kcal"], "protein_g": pick["protein"]})
        kcal_sum += pick["kcal"]
        protein_sum += pick["protein"]
    return {"plan": plan, "total_kcal": kcal_sum, "total_protein_g": protein_sum,
            "target_kcal": target_kcal, "protein_target_g": protein_target, "diet": "jain" if jain else diet}


def safe_goal(kg: float, weeks: float | None = None, direction: str = "lose") -> dict:
    kg = abs(float(kg or 0))
    lo, hi = (0.5, 1.0) if direction != "gain" else (0.25, 0.5)
    out = {"direction": direction, "safe_kg_per_week": [lo, hi],
           "weeks_needed_at_safe_rate": [round(kg / hi, 1), round(kg / lo, 1)] if kg else None}
    if weeks:
        w = max(float(weeks), 0.1)
        out["asked_kg_per_week"] = round(kg / w, 2)
        out["is_safe"] = kg / w <= hi
        out["safe_kg_in_that_time"] = [round(lo * w, 1), round(hi * w, 1)]
    return out


def history_summary(days: list[dict], weights: list[dict], period_days: int = 7, today: str | None = None) -> dict:
    """Averages over the last `period_days` logged days (today excluded, it is still running) and the weight trend."""
    today = today or date.today().isoformat()
    past = [d for d in days if d.get("date", "") < today][-period_days:]
    logged = [d for d in past if d.get("logged")]
    def avg(key):
        return round(sum(float(d.get(key) or 0) for d in logged) / len(logged)) if logged else None
    on_target = sum(1 for d in logged if float(d.get("kcal") or 0) <= float(d.get("goal_kcal") or 0) + float(d.get("burned") or 0) + 100)
    protein_ok = sum(1 for d in logged if float(d.get("protein") or 0) >= 0.9 * float(d.get("goal_protein") or 0))
    w = sorted((x for x in weights if isinstance(x, dict) and x.get("kg")), key=lambda x: x["date"])
    trend = None
    if len(w) >= 2:
        first, last = w[0], w[-1]
        span_days = max((date.fromisoformat(last["date"]) - date.fromisoformat(first["date"])).days, 1)
        change = round(last["kg"] - first["kg"], 1)
        trend = {"from": first, "to": last, "change_kg": change, "kg_per_week": round(change / span_days * 7, 2)}
    return {
        "period_days": period_days,
        "days_logged": len(logged),
        "avg_kcal": avg("kcal"),
        "avg_protein_g": avg("protein"),
        "avg_water_ml": avg("water_ml"),
        "avg_burned_kcal": avg("burned"),
        "workout_days": sum(1 for d in logged if int(d.get("workouts") or 0) > 0),
        "days_within_calorie_target": on_target,
        "days_protein_target_met": protein_ok,
        "goal_kcal": logged[-1].get("goal_kcal") if logged else None,
        "weight_trend": trend,
    }


def water_goal_ml(weight_kg: float) -> int:
    return int(min(4000, max(2000, round(weight_kg * 35 / 250) * 250)))
