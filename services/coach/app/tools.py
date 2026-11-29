"""Functions the AI calls for every number it speaks.

The AI understands the question and writes the reply; these functions do the
arithmetic, so totals, remaining calories and exercise minutes are always exact.
"""
from __future__ import annotations

import json

from . import intents
from . import nutrition as n
from . import planner

TOOL_SPECS = [
    {
        "type": "function",
        "function": {
            "name": "get_today_status",
            "description": (
                "Today's calorie and protein targets, what the user has eaten so far, what is left, "
                "the meals logged with how long ago each was, the local time, and the user's profile "
                "(weight, goal weight, goal mode, diet, health conditions). Call this for any question "
                "about the user's day, targets, progress or goals."
            ),
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "lookup_food",
            "description": (
                "Calories, protein, carbs and fat for a food from the app's Indian food table, for a given "
                "quantity in the food's unit (piece, katori, plate, glass, cup, scoop...). Use this before "
                "stating calories of any food."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "food": {"type": "string", "description": "Food name as the user said it, e.g. 'samosa', 'roti', 'paneer bhurji'"},
                    "quantity": {"type": "number", "description": "How many units; default 1"},
                },
                "required": ["food"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calories_to_burn",
            "description": (
                "Minutes of an activity needed to burn a number of calories at the user's weight "
                "(MET formula). Returns options safe for the user's conditions and flags anything over "
                "the 45-minute single-session limit."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "kcal": {"type": "number", "description": "Calories to burn"},
                    "activity": {
                        "type": "string",
                        "enum": ["walk_slow", "walk_brisk", "cycling", "jogging", "skipping", "yoga", "stairs"],
                        "description": "Optional activity the user asked about",
                    },
                },
                "required": ["kcal"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "exercise_advice",
            "description": (
                "The app's safe exercise advice. Use when='now' ONLY when the user wants to exercise right now or "
                "asks what to do after the meal they just had: then it applies the after-meal rule. Use "
                "when='general' for general questions (which exercise is good, cardio vs weights, what to do with an "
                "injury). Pass injury if the user mentions pain or an injury."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "when": {"type": "string", "enum": ["now", "general"]},
                    "injury": {"type": "string", "enum": ["knee", "back", "wrist", "shoulder", "pregnancy"],
                               "description": "Body part that hurts or condition, if the user mentioned one"},
                    "just_ate": {"type": "boolean",
                                 "description": "True if the user says they just ate or finished a meal (even if it is not logged)"},
                },
                "required": ["when"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "workout_plan",
            "description": (
                "A home workout plan for several days (sets and reps, adapted to injuries and level). Call when the "
                "user asks for a workout plan, routine or schedule. Present it day by day."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "days": {"type": "integer", "minimum": 1, "maximum": 7},
                    "minutes": {"type": "integer", "minimum": 10, "maximum": 60, "description": "Minutes per day; default 20"},
                    "level": {"type": "string", "enum": ["beginner", "intermediate", "advanced"]},
                    "focus": {"type": "string", "enum": ["full", "fat_loss", "strength", "legs", "upper", "mobility"]},
                    "avoid": {"type": "array", "items": {"type": "string", "enum": ["knee", "back", "wrist", "shoulder", "pregnancy"]}},
                },
                "required": ["days"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "meal_plan",
            "description": (
                "A full day of meals (breakfast, lunch, snack, dinner) that fits the user's calorie and protein "
                "target and diet. Call when the user asks for a diet plan or a whole day's meals. For one meal use "
                "suggest_meals instead."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "for_rest_of_today": {"type": "boolean", "description": "True to plan only the remaining meals today within the calories left"},
                },
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "safe_goal",
            "description": (
                "The safe rate for losing or gaining weight and what is realistic in a time frame. Call whenever "
                "the user names a weight goal with a deadline or asks how fast they can lose or gain."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "kg": {"type": "number", "description": "Kilograms to lose or gain"},
                    "weeks": {"type": "number", "description": "Time frame in weeks, if given (2 weeks = 2, 1 month = 4.3)"},
                    "direction": {"type": "string", "enum": ["lose", "gain"]},
                },
                "required": ["kg"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "history",
            "description": (
                "The user's recent days from the diary: average calories, protein and water, workout days, days "
                "within target, and the weight trend. Call for questions about progress, consistency, the week, "
                "'am I on track', or weight change."
            ),
            "parameters": {
                "type": "object",
                "properties": {"period_days": {"type": "integer", "minimum": 3, "maximum": 30, "description": "Default 7"}},
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "suggest_meals",
            "description": (
                "Meal ideas that fit the calories left today and the user's diet (veg, egg, non-veg, Jain). "
                "Call this when the user asks what to eat or cook."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "slot": {"type": "string", "enum": ["breakfast", "lunch", "dinner", "snack"],
                             "description": "Which meal; omit to use the current time of day"},
                    "high_protein": {"type": "boolean", "description": "True if the user wants more protein"},
                    "ingredients": {"type": "array", "items": {"type": "string"},
                                    "description": "Foods the user says they have at home"},
                },
                "additionalProperties": False,
            },
        },
    },
]


def run_tool(name: str, args: dict, ctx: intents.Context) -> dict:
    fn = {
        "get_today_status": get_today_status,
        "lookup_food": lookup_food,
        "calories_to_burn": calories_to_burn,
        "exercise_advice": exercise_advice,
        "workout_plan": workout_plan,
        "meal_plan": meal_plan,
        "safe_goal": safe_goal,
        "history": history,
        "suggest_meals": suggest_meals,
    }.get(name)
    if not fn:
        return {"error": f"unknown tool {name}"}
    try:
        return fn(ctx, **(args or {}))
    except TypeError as e:
        return {"error": f"bad arguments: {e}"}


def run_tool_json(name: str, raw_args: str, ctx: intents.Context) -> str:
    try:
        args = json.loads(raw_args or "{}")
        if not isinstance(args, dict):
            args = {}
    except json.JSONDecodeError:
        args = {}
    return json.dumps(run_tool(name, args, ctx), ensure_ascii=False)


# ------------------------------------------------------------ implementations

def get_today_status(ctx: intents.Context) -> dict:
    tot = ctx.totals
    meals = []
    for m in sorted(ctx.meals, key=lambda m: str(m.get("time", ""))):
        since = n.minutes_since(m, ctx.now)
        meals.append({
            "meal_type": m.get("meal_type", "meal"),
            "minutes_ago": round(since) if since is not None else None,
            "kcal": n.meal_kcal(m),
            "items": [f"{i.get('qty', '')} {i.get('unit', '')} {i.get('name', '')}".strip() for i in m.get("items") or []],
        })
    t = ctx.profile.get("_targets") or {}
    p = ctx.profile
    return {
        "local_time": ctx.now.strftime("%H:%M"),
        "meal_slot_now": n.meal_slot(ctx.now),
        "target_kcal": ctx.target_kcal,
        "target_protein_g": ctx.target_protein,
        "eaten": {"kcal": tot["kcal"], "protein_g": tot["protein"], "carbs_g": tot["carbs"], "fat_g": tot["fat"]},
        "burned_by_exercise_kcal": round(ctx.burned),
        "remaining_kcal": ctx.remaining_kcal,
        "protein_gap_g": max(ctx.target_protein - tot["protein"], 0),
        "water": _water(ctx),
        "meals_logged_today": meals,
        "profile": {
            "name": p.get("name") or None,
            "age": p.get("age"),
            "sex": p.get("sex") or None,
            "weight_kg": p.get("weight_kg"),
            "goal_weight_kg": t.get("goal_weight_kg", p.get("goal_weight_kg")),
            "goal_mode": t.get("mode"),
            "weeks_to_goal_estimate": t.get("weeks_to_goal"),
            "bmi": t.get("bmi"),
            "bmr_kcal": t.get("bmr"),
            "maintenance_kcal": t.get("tdee"),
            "goal_type": t.get("goal_type"),
            "activity_level": t.get("activity"),
            "activity_factor": t.get("activity_factor"),
            "daily_adjustment_kcal_vs_maintenance": t.get("adjustment_kcal"),
            "expected_weekly_change_kg": t.get("weekly_change_kg"),
            "expected_body_fat_change_pct_points_per_week": t.get("bf_change_per_week"),
            "body_fat_pct": t.get("bf_pct"),
            "body_fat_is_estimated_not_measured": t.get("bf_estimated"),
            "lean_mass_kg": t.get("lean_mass_kg"),
            "fat_mass_kg": t.get("fat_mass_kg"),
            "ffmi": t.get("ffmi"),
            "ffmi_normalized": t.get("ffmi_normalized"),
            "diet": p.get("diet") or "veg",
            "conditions": p.get("conditions") or [],
            "things_user_asked_coach_to_remember": p.get("notes") or [],
            "safety_notes": t.get("notes") or [],
        },
        "profile_complete": bool(t.get("complete")),
    }


def lookup_food(ctx: intents.Context, food: str, quantity: float = 1) -> dict:
    hit = n.find_food(str(food))
    try:
        qty = float(quantity or 1)
    except (TypeError, ValueError):
        qty = 1.0
    qty = max(0.25, min(qty, 20))
    if not hit:
        return {"found": False, "food": food,
                "note": "Not in the app's food table. If you estimate, say clearly it is a rough estimate."}
    f = hit["food"]
    return {
        "found": True,
        "name": f["name"],
        "unit": f["unit"],
        "quantity": qty,
        "kcal": round(f["kcal"] * qty),
        "protein_g": round(f["protein"] * qty, 1),
        "carbs_g": round(f["carbs"] * qty, 1),
        "fat_g": round(f["fat"] * qty, 1),
        "remaining_after_kcal": ctx.remaining_kcal - round(f["kcal"] * qty),
        "is_sweet": bool(f.get("sweet")),
    }


def calories_to_burn(ctx: intents.Context, kcal: float, activity: str | None = None) -> dict:
    try:
        kcal = max(0.0, min(float(kcal), 3000))
    except (TypeError, ValueError):
        return {"error": "kcal must be a number"}
    w = ctx.weight
    wanted = [activity] if activity in n.ACTIVITIES else ["walk_brisk", "cycling", "jogging"]
    options, skipped = [], []
    for a in wanted:
        if not intents._activity_ok(a, ctx):
            skipped.append(a)
            continue
        mins = n.minutes_to_burn(kcal, n.ACTIVITIES[a]["met"], w)
        options.append({"activity": n.ACTIVITIES[a]["en"], "activity_hi": n.ACTIVITIES[a]["hi"], "minutes": mins,
                        "over_single_session_limit": mins > n.MAX_SESSION_MINUTES})
    if not options:
        mins = n.minutes_to_burn(kcal, n.ACTIVITIES["walk_brisk"]["met"], w)
        options.append({"activity": "brisk walk", "activity_hi": "tez walk", "minutes": mins,
                        "over_single_session_limit": mins > n.MAX_SESSION_MINUTES})
    return {
        "kcal": round(kcal),
        "weight_kg": round(w),
        "options": options,
        "not_safe_for_user": skipped,
        "max_single_session_minutes": n.MAX_SESSION_MINUTES,
        "rule": "If over the limit, suggest splitting across days or a lighter next meal. Never suggest more.",
    }


def _water(ctx: intents.Context) -> dict:
    goal = int(ctx.water_goal_ml) if ctx.water_goal_ml else planner.water_goal_ml(ctx.weight)
    drunk = int(ctx.water_ml or 0)
    return {"drunk_ml": drunk, "goal_ml": goal, "left_ml": max(goal - drunk, 0), "glasses_left_250ml": round(max(goal - drunk, 0) / 250)}


def _diet(ctx: intents.Context) -> tuple[str, bool]:
    """veg / egg / nonveg and jain, from the profile and what the user asked the coach to remember."""
    diet = (ctx.profile.get("diet") or "").lower()
    notes = " ".join(str(x).lower() for x in ctx.profile.get("notes") or [])
    jain = bool(ctx.profile.get("jain")) or "jain" in notes or diet == "jain"
    if not diet or diet == "jain":
        if any(w in notes for w in ("non-veg", "nonveg", "non veg", "chicken", "fish", "meat", "mutton")) and "no chicken" not in notes:
            diet = "nonveg"
        elif "egg" in notes and not any(w in notes for w in ("no egg", "no eggs", "without egg")):
            diet = "egg"
        else:
            diet = "veg"
    return diet, jain


def exercise_advice(ctx: intents.Context, when: str = "general", injury: str | None = None,
                    just_ate: bool = False) -> dict:
    last = n.last_meal(ctx.meals)
    since = n.minutes_since(last, ctx.now) if last else None
    if just_ate:  # the user's word beats the log: treat it as a meal 10 minutes ago
        since = 10
        ctx = intents.Context(**{**ctx.__dict__, "meals": [*ctx.meals, {"id": "just-ate", "meal_type": "meal",
                                 "time": (ctx.now - __import__("datetime").timedelta(minutes=10)).isoformat(),
                                 "items": [{"name": "meal", "qty": 1, "unit": "plate", "kcal": 450, "protein": 15, "carbs": 60, "fat": 15}]}]})
    out: dict = {}
    if when == "now":
        out["recommendation_now"] = intents.exercise("", ctx).text
        out["minutes_since_last_meal"] = round(since) if since is not None else None
    avoid = [injury] if injury else []
    if injury:
        plan = planner.workout_plan(days=1, minutes=20, level="beginner", focus="mobility" if injury == "back" else "full", avoid=avoid, weight_kg=ctx.weight)
        out["safe_options_with_injury"] = [m["exercise"] for m in plan["days"][0]["moves"]]
        out["injury_rule"] = ("Avoid moves that hurt. Sharp pain, swelling or pain lasting more than a few days: see a doctor "
                              "or physiotherapist before training that area.")
    else:
        out["general_options"] = {
            "fat_loss": "Strength training 2 to 3 days a week plus brisk walking most days; diet matters most.",
            "home_strength": "Squats, push-ups, lunges and plank; the Workout tab counts reps with the camera.",
            "cardio": "30 minutes brisk walk, cycling or skipping.",
            "steps": "7,000 to 10,000 steps a day; if you walk less now, add about 1,000 a day each week.",
        }
    if since is not None and since < 60 and when != "now":
        out["timing_note"] = "Only if they will exercise right now: they ate under an hour ago, so keep it light for now."
    return out


def workout_plan(ctx: intents.Context, days: int = 3, minutes: int = 20, level: str = "beginner",
                 focus: str = "full", avoid: list[str] | None = None) -> dict:
    avoid = list(avoid or [])
    conditions = ctx.conditions
    for key, words in {"knee": ("knee", "ghutna"), "back": ("back", "kamar"), "pregnancy": ("pregnan",)}.items():
        if any(w in c for c in conditions for w in words) and key not in avoid:
            avoid.append(key)
    if n._num(ctx.profile.get("age")) >= 60 and level != "beginner":
        level = "beginner"
    return planner.workout_plan(days, minutes, level, focus, avoid, weight_kg=ctx.weight)


def meal_plan(ctx: intents.Context, for_rest_of_today: bool = False) -> dict:
    diet, jain = _diet(ctx)
    if for_rest_of_today:
        eaten = {str(m.get("meal_type", "")).replace("snacks", "snack") for m in ctx.meals}
        slots = [s for s in ("breakfast", "lunch", "snack", "dinner") if s not in eaten]
        target = max(ctx.remaining_kcal, 300)
        protein = max(ctx.target_protein - int(ctx.totals["protein"]), 0)
    else:
        slots, target, protein = None, ctx.target_kcal, ctx.target_protein
    return planner.meal_plan(target, protein, diet=diet, jain=jain, slots=slots)


def safe_goal(ctx: intents.Context, kg: float, weeks: float | None = None, direction: str = "lose") -> dict:
    return planner.safe_goal(kg, weeks, direction)


def history(ctx: intents.Context, period_days: int = 7) -> dict:
    if not ctx.days and not ctx.weights:
        return {"available": False, "note": "No history from the diary yet; answer from today's numbers only."}
    return {"available": True, **planner.history_summary(ctx.days, ctx.weights, period_days, today=ctx.now.date().isoformat())}


def suggest_meals(ctx: intents.Context, slot: str | None = None, high_protein: bool = False,
                  ingredients: list[str] | None = None) -> dict:
    tot = ctx.totals
    rem = ctx.remaining_kcal
    gap = max(ctx.target_protein - tot["protein"], 0)
    diet, jain = _diet(ctx)
    slot = slot if slot in ("breakfast", "lunch", "dinner", "snack") else n.meal_slot(ctx.now)
    ideas = n.suggest_meals(rem, 30 if high_protein else gap, diet=diet, jain=jain, slot=slot, limit=4)
    have = [str(i).lower() for i in ingredients or []]
    if have:
        ideas.sort(key=lambda m: -sum(1 for h in have if h in m["name"].lower() or h in m["hi"].lower()))
    return {
        "slot": slot,
        "remaining_kcal": rem,
        "protein_gap_g": gap,
        "diet": "jain" if jain else diet,
        "ideas": [{"name": m["name"], "name_hinglish": m["hi"], "kcal": m["kcal"], "protein_g": m["protein"]} for m in ideas],
        "rule": "Never suggest skipping a meal. If little is left, suggest the lightest options.",
    }
