from datetime import datetime

import pytest

from app import intents, targets, tools

BASE = {"age": 30, "sex": "male", "height_cm": 175, "weight_kg": 85, "goal_weight_kg": 75, "activity": "sedentary"}


@pytest.fixture(autouse=True)
def no_api_key(monkeypatch):
    for key in ("AI_API_KEY", "AI_BASE_URL", "AI_MODEL"):
        monkeypatch.delenv(key, raising=False)


def test_mifflin_st_jeor_male_weight_loss():
    r = targets.compute(BASE)
    # BMR = 10*85 + 6.25*175 - 5*30 + 5 = 1798.75 ; TDEE = 2158.5 ; deficit = min(500, 431.7) = 431.7
    assert r["bmr"] == 1799 and r["tdee"] == 2158
    assert r["mode"] == "lose"
    assert r["target_kcal"] == 1730  # 1726.8 rounded to 10
    assert r["target_protein"] == 90  # 1.2 * 75
    assert r["weeks_to_goal"] == 26   # 10 kg at 431.7 kcal/day = 0.39 kg/week


def test_deficit_never_more_than_500():
    r = targets.compute({**BASE, "activity": "active", "weight_kg": 110, "goal_weight_kg": 80})
    assert r["tdee"] - r["target_kcal"] <= 505


def test_floor_for_small_female():
    r = targets.compute({"age": 45, "sex": "female", "height_cm": 150, "weight_kg": 58, "goal_weight_kg": 50})
    assert r["target_kcal"] >= 1200
    assert "raised_to_floor" in r["notes"]


def test_goal_below_healthy_bmi_is_clamped():
    r = targets.compute({**BASE, "goal_weight_kg": 45})  # BMI 14.7 at 175 cm
    assert "goal_below_healthy_bmi" in r["notes"]
    assert r["goal_weight_kg"] >= 57


def test_no_deficit_for_teen_or_pregnancy():
    assert targets.compute({**BASE, "age": 16})["mode"] == "maintain"
    assert targets.compute({**BASE, "sex": "female", "conditions": ["pregnant"]})["mode"] == "maintain"


def test_gain_and_maintain():
    gain = targets.compute({**BASE, "weight_kg": 60, "goal_weight_kg": 66})
    assert gain["mode"] == "gain" and gain["target_kcal"] > gain["tdee"]
    keep = targets.compute({**BASE, "goal_weight_kg": 85})
    assert keep["mode"] == "maintain"


def test_missing_fields_reported():
    r = targets.compute({"weight_kg": 70})
    assert r["complete"] is False and set(r["missing"]) == {"age", "height_cm"}


def test_apply_overrides_client_targets():
    p = targets.apply({**BASE, "target_kcal": 900})
    assert p["target_kcal"] == 1730


# ------------------------------------------------------------ tools the AI calls

MEALS = [{"time": "2026-11-28T13:30:00", "meal_type": "lunch",
          "items": [{"name": "Roti", "qty": 2, "unit": "piece", "kcal": 200, "protein": 6}]}]


def ctx(**profile):
    p = targets.apply({**BASE, **profile})
    return intents.Context(profile=p, meals=MEALS, now=datetime(2026, 11, 28, 14, 0), lang="hi")


def test_tool_today_status():
    s = tools.get_today_status(ctx())
    assert s["target_kcal"] == 1730 and s["eaten"]["kcal"] == 200 and s["remaining_kcal"] == 1530
    assert s["meals_logged_today"][0]["minutes_ago"] == 30
    assert s["profile"]["goal_mode"] == "lose"


def test_tool_lookup_food_with_quantity():
    r = tools.lookup_food(ctx(), "samose", 2)
    assert r["found"] and r["kcal"] == 520 and r["remaining_after_kcal"] == 1010


def test_tool_lookup_unknown_food():
    assert tools.lookup_food(ctx(), "sushi")["found"] is False


def test_tool_burn_respects_knee_injury():
    r = tools.calories_to_burn(ctx(conditions=["knee injury"]), 260)
    names = [o["activity"] for o in r["options"]]
    assert "jogging" not in names and "jogging" in r["not_safe_for_user"]


def test_tool_burn_flags_long_sessions():
    r = tools.calories_to_burn(ctx(), 800, "walk_brisk")
    assert r["options"][0]["over_single_session_limit"] is True


def test_tool_exercise_advice_after_meal():
    r = tools.exercise_advice(ctx(), when="now")
    assert r["minutes_since_last_meal"] == 30 and "walk" in r["recommendation_now"]


def test_tool_exercise_advice_general_does_not_force_the_after_meal_rule():
    r = tools.exercise_advice(ctx(), when="general")
    assert "recommendation_now" not in r and "general_options" in r
    assert "timing_note" in r  # only a side note for the model, used if they exercise right now


def test_tool_suggest_meals_diet():
    r = tools.suggest_meals(ctx(diet="veg"), slot="dinner", high_protein=True)
    assert r["ideas"] and all("chicken" not in i["name"].lower() for i in r["ideas"])


def test_run_tool_json_bad_args():
    out = tools.run_tool_json("lookup_food", "not json", ctx())
    assert "error" in out


def test_metrics_and_weekly_rates_for_loss():
    r = targets.compute({**BASE, "goal_type": "lose", "activity": "moderate", "body_fat_pct": 25})
    assert r["activity_factor"] == 1.55 and r["tdee"] == round(1798.75 * 1.55)
    assert r["adjustment_kcal"] < 0 and r["weekly_change_kg"] < 0 and r["bf_change_per_week"] < 0
    assert r["bf_estimated"] is False and r["bf_pct"] == 25
    assert r["fat_mass_kg"] == 21.2 and r["lean_mass_kg"] == 63.8
    assert r["ffmi"] == round(63.8 / 1.75**2, 1)


def test_bf_is_estimated_when_not_given():
    r = targets.compute(BASE)
    assert r["bf_estimated"] is True and 10 < r["bf_pct"] < 35


def test_recomp_small_deficit_high_protein():
    r = targets.compute({**BASE, "goal_type": "recomp"})
    assert r["mode"] == "recomp" and -250 <= r["adjustment_kcal"] < 0
    assert r["target_protein"] == 170 and r["goal_weight_kg"] == 85 and r["weeks_to_goal"] is None
    assert r["bf_change_per_week"] < 0


def test_gain_goal_type_is_a_surplus_even_without_weight_target():
    r = targets.compute({**BASE, "goal_type": "gain", "goal_weight_kg": 85})
    assert r["mode"] == "gain" and r["adjustment_kcal"] == 300 and r["weeks_to_goal"] is None


def test_goal_type_lose_with_no_lower_goal_weight_is_maintain():
    assert targets.compute({**BASE, "goal_type": "lose", "goal_weight_kg": 90})["mode"] == "maintain"


def test_recomp_no_deficit_for_teens():
    r = targets.compute({**BASE, "goal_type": "recomp", "age": 16})
    assert r["mode"] == "maintain" and r["adjustment_kcal"] == 0


def test_bad_body_fat_rejected():
    assert targets.compute({**BASE, "body_fat_pct": 90})["missing"] == ["body_fat_pct"]
