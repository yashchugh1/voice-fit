"""Plans, safe goals, history and water: the numbers the AI coach now asks the tools for."""
from datetime import datetime

from app import intents, planner, tools

NOW = datetime.fromisoformat("2026-11-29T19:00:00+05:30")
PROFILE = {"age": 30, "height_cm": 175, "weight_kg": 85, "goal_weight_kg": 75, "target_kcal": 1650, "target_protein": 90,
           "notes": ["vegetarian, no eggs"]}


def ctx(**kw):
    base = dict(profile=dict(PROFILE), meals=[], now=NOW, lang="en")
    base.update(kw)
    return intents.Context(**base)


def test_workout_plan_days_levels_and_injuries():
    p = tools.workout_plan(ctx(), days=3, level="beginner")
    assert len(p["days"]) == 3 and all(d["moves"] for d in p["days"])
    names = {m["exercise"] for d in p["days"] for m in d["moves"]}
    assert "Squats" in names
    knee = tools.workout_plan(ctx(), days=3, avoid=["knee"])
    knee_names = {m["exercise"] for d in knee["days"] for m in d["moves"]}
    assert not knee_names & {"Squats", "Lunges", "Jumping jacks"}
    assert knee["avoided_because_of"] == ["knee"]


def test_workout_plan_reads_conditions_from_profile():
    p = tools.workout_plan(ctx(profile={**PROFILE, "conditions": ["knee pain"]}), days=2)
    assert "knee" in p["avoided_because_of"]


def test_level_scales_reps():
    easy = planner.workout_plan(1, level="beginner")["days"][0]["moves"][0]["amount"]
    hard = planner.workout_plan(1, level="advanced")["days"][0]["moves"][0]["amount"]
    assert hard > easy


def test_meal_plan_fits_target_and_diet():
    p = tools.meal_plan(ctx())
    assert [m["meal"] for m in p["plan"]] == ["breakfast", "lunch", "snack", "dinner"]
    assert abs(p["total_kcal"] - 1650) < 450
    assert p["diet"] == "veg"
    assert not any(w in m["name"].lower() for m in p["plan"] for w in ("chicken", "egg", "fish"))


def test_meal_plan_for_rest_of_today_skips_eaten_slots():
    meals = [{"id": "b", "time": "2026-11-29T08:30:00+05:30", "meal_type": "breakfast",
              "items": [{"name": "poha", "qty": 1, "unit": "plate", "kcal": 400, "protein": 8, "carbs": 70, "fat": 8}]}]
    p = tools.meal_plan(ctx(meals=meals), for_rest_of_today=True)
    assert "breakfast" not in [m["meal"] for m in p["plan"]]


def test_safe_goal():
    g = tools.safe_goal(ctx(), kg=10, weeks=2)
    assert g["is_safe"] is False and g["safe_kg_in_that_time"] == [1.0, 2.0] and g["weeks_needed_at_safe_rate"] == [10.0, 20.0]
    assert tools.safe_goal(ctx(), kg=4, weeks=8)["is_safe"] is True


def test_history_trend_and_averages():
    days = [{"date": f"2026-11-{d:02d}", "kcal": 1700 + d, "protein": 80, "water_ml": 2500, "burned": 100, "workouts": d % 2,
             "goal_kcal": 1650, "goal_protein": 90, "logged": True} for d in range(20, 30)]
    weights = [{"date": "2026-11-01", "kg": 86.0}, {"date": "2026-11-29", "kg": 84.0}]
    h = tools.history(ctx(days=days, weights=weights), period_days=7)
    assert h["available"] and h["days_logged"] == 7  # today (29th) excluded
    assert h["weight_trend"]["change_kg"] == -2.0 and h["weight_trend"]["kg_per_week"] == -0.5
    assert h["workout_days"] == 3
    assert tools.history(ctx())["available"] is False


def test_water_in_today_status():
    s = tools.get_today_status(ctx(water_ml=1250, water_goal_ml=3000))
    assert s["water"] == {"drunk_ml": 1250, "goal_ml": 3000, "left_ml": 1750, "glasses_left_250ml": 7}
    assert tools.get_today_status(ctx())["water"]["goal_ml"] == 3000  # 85 kg x 35 ml, rounded


def test_diet_from_notes():
    assert tools._diet(ctx(profile={**PROFILE, "notes": ["I eat chicken"]}))[0] == "nonveg"
    assert tools._diet(ctx(profile={**PROFILE, "notes": ["eggs are fine"]}))[0] == "egg"
    assert tools._diet(ctx(profile={**PROFILE, "notes": ["vegetarian, no eggs"]}))[0] == "veg"


def test_new_tools_are_declared():
    names = {t["function"]["name"] for t in tools.TOOL_SPECS}
    assert {"workout_plan", "meal_plan", "safe_goal", "history"} <= names


def test_reps_are_round_numbers():
    for level in ("beginner", "intermediate", "advanced"):
        for d in planner.workout_plan(3, level=level)["days"]:
            for m in d["moves"]:
                if m["unit"] == "sec hold":
                    assert m["amount"] % 5 == 0
                elif m["unit"] == "reps":
                    assert m["amount"] % 2 == 0 or m["amount"] % 5 == 0


def test_back_pain_plan_has_no_duplicates_or_impact():
    for d in planner.workout_plan(4, avoid=["back"])["days"]:
        names = [m["exercise"] for m in d["moves"]]
        assert len(names) == len(set(names)), names
        assert not {"Jumping jacks", "Lunges", "Plank"} & set(names)


def test_just_ate_applies_the_after_meal_rule_without_a_logged_meal():
    r = tools.exercise_advice(ctx(), when="now", just_ate=True)
    assert r["minutes_since_last_meal"] == 10 and "walk" in r["recommendation_now"].lower()
    assert "brisk" not in r["recommendation_now"].lower()
