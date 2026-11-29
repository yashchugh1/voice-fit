import pytest

from app import numparse, onboarding


@pytest.fixture(autouse=True)
def no_api_key(monkeypatch):
    for key in ("AI_API_KEY", "AI_BASE_URL", "AI_MODEL"):
        monkeypatch.delenv(key, raising=False)


# ------------------------------------------------------------ number parsing

@pytest.mark.parametrize("text,expected", [
    ("30", 30), ("main 30 saal ka hoon", 30), ("tees saal", 30), ("मेरी उम्र ३५ साल है", 35),
    ("thirty five", 35), ("I am 42 years old", 42), ("उम्र पचास", 50),
])
def test_parse_age(text, expected):
    assert numparse.parse_age(text) == expected


@pytest.mark.parametrize("text", ["", "pata nahi", "5", "150 saal"])
def test_parse_age_rejects(text):
    assert numparse.parse_age(text) is None


@pytest.mark.parametrize("text,expected", [
    ("175", 175), ("175 cm", 175), ("172 centimetre", 172), ("5 foot 9 inch", 175), ("5 feet 9", 175),
    ("5'9", 175), ("5'9\"", 175), ("paanch foot nau inch", 175), ("पांच फुट नौ इंच", 175), ("5 फुट 6 इंच", 168),
    ("5.9", 175), ("5 9", 175), ("6 feet", 183), ("1.75 meter", 175), ("5.5 feet", 168), ("five foot ten", 178),
    ("saade paanch foot", 168), ("साढ़े पांच फुट", 168), ("paune chhe foot", 175),
    ("my height is 5 foot 7 inches", 170), ("five foot seven inches", 170), ("67 inches", 170),
])
def test_parse_height(text, expected):
    assert numparse.parse_height(text) == expected


@pytest.mark.parametrize("text", ["", "lamba hoon", "9 foot", "300 cm", "7 inches", "seven inches"])
def test_parse_height_rejects(text):
    assert numparse.parse_height(text) is None


@pytest.mark.parametrize("text,expected", [
    ("85", 85), ("85 kilo", 85), ("mera weight 72.5 kg hai", 72.5), ("वजन ८० किलो", 80), ("assi kilo", 80),
    ("176 pounds", 79.8), ("185 around 82 kilos", 82), ("I was 90, now 82 kg", 82),
])
def test_parse_weight(text, expected):
    assert numparse.parse_weight(text) == expected


def test_yes_no():
    assert numparse.is_yes("haan sahi hai") and numparse.is_yes("हाँ") and numparse.is_yes("yes")
    assert not numparse.is_yes("nahi galat hai") and numparse.is_no("nahi galat hai")
    assert numparse.is_no("theek nahi hai") and not numparse.is_yes("theek nahi hai")


def test_mentioned_field():
    assert numparse.mentioned_field("weight galat hai") == "weight_kg"
    assert numparse.mentioned_field("target weight 70 karo") == "goal_weight_kg"
    assert numparse.mentioned_field("height galat") == "height_cm"
    assert numparse.mentioned_field("umar galat hai") == "age"


# ------------------------------------------------------------ the flow

def run(answers, lang="hi"):
    r = onboarding.step("start", "", {}, lang)
    steps = [r]
    for a in answers:
        r = onboarding.step(r["step"], a, r["profile"], lang)
        steps.append(r)
    return steps


def test_happy_path():
    s = run(["30 saal", "5 foot 9 inch", "85 kilo", "weight loss", "75 kilo", "active", "haan"])
    assert s[0]["step"] == "age" and "chhote sawaal" in s[0]["text"]
    assert s[1]["step"] == "height_cm" and "30 saal" in s[1]["text"]
    assert s[2]["step"] == "weight_kg" and "175" in s[2]["text"]
    assert s[3]["step"] == "goal_type" and "Sedentary" not in s[3]["text"] and "recomposition" in s[3]["text"]
    assert s[4]["step"] == "goal_weight_kg"
    assert s[5]["step"] == "activity" and "Sedentary" in s[5]["text"] and "Very active" in s[5]["text"]
    assert s[6]["step"] == "confirm" and "Kya ye sab sahi hai" in s[6]["text"]
    done = s[7]
    assert done["done"] and done["step"] == "done"
    assert done["profile"] == {"age": 30, "height_cm": 175, "weight_kg": 85, "goal_type": "lose",
                               "goal_weight_kg": 75, "activity": "moderate"}
    assert str(done["targets"]["target_kcal"]) in done["text"]
    assert "protein" in done["text"] and "22 hafte" in done["text"]
    assert "deficit" not in done["text"] and "percent" not in done["text"]  # plain words; details are on the plan screen


def test_spoken_question_is_shorter_than_screen_question():
    s = run(["30", "175", "85"])
    assert len(s[3]["speak"]) < len(s[3]["text"]) / 2 and "1:" not in s[3]["speak"]


def test_recomp_and_maintain_skip_goal_weight():
    for goal in ("recomp", "maintain", "3", "4"):
        s = run(["30", "175", "85", goal])
        assert s[4]["step"] == "activity"
        assert s[4]["profile"]["goal_weight_kg"] == 85


def test_numbered_answers():
    assert numparse.parse_goal_type("2") == "gain" and numparse.parse_goal_type("body recomposition") == "recomp"
    assert numparse.parse_goal_type("muscle banana hai") == "gain" and numparse.parse_goal_type("weight loss") == "lose"
    assert numparse.parse_activity("very active") == "active" and numparse.parse_activity("lightly active") == "light"
    assert numparse.parse_activity("desk job") == "sedentary" and numparse.parse_activity("3") == "moderate"
    assert numparse.parse_goal_type("pata nahi") is None and numparse.parse_activity("") is None


def test_changing_goal_to_lose_asks_target_weight_again():
    s = run(["30", "175", "85", "recomp", "light"])
    r = onboarding.step("confirm", "goal galat hai", s[-1]["profile"])
    assert r["step"] == "goal_type"
    r = onboarding.step("goal_type", "lose weight", r["profile"])
    assert r["step"] == "goal_weight_kg"


def test_unclear_answer_repeats_question():
    s = run(["pata nahi"])
    assert s[1]["step"] == "age" and "samajh nahi" in s[1]["text"]


def test_confirm_no_then_fix_field():
    s = run(["30", "175", "85", "lose", "75", "moderate", "nahi"])
    assert s[-1]["step"] == "fix"
    r = onboarding.step("fix", "weight galat hai", s[-1]["profile"])
    assert r["step"] == "weight_kg" and "weight_kg" not in r["profile"]
    r = onboarding.step(r["step"], "82", r["profile"])
    assert r["step"] == "confirm" and "82" in r["text"]


def test_confirm_direct_correction():
    s = run(["30", "175", "85", "lose", "75", "moderate"])
    r = onboarding.step("confirm", "nahi, target 70 kilo hai", s[-1]["profile"])
    assert r["step"] == "confirm" and r["profile"]["goal_weight_kg"] == 70


def test_confirm_yes_with_field_word_still_confirms():
    s = run(["30", "175", "85", "lose", "75", "moderate"])
    r = onboarding.step("confirm", "haan 30 saal sahi hai", s[-1]["profile"])
    assert r["done"]


def test_unhealthy_target_is_explained():
    s = run(["25", "170", "60", "lose", "40", "light", "haan"])
    assert s[-1]["done"] and "healthy" in s[-1]["text"]


def test_english_flow():
    s = run(["I am 28", "180 cm", "90 kg", "lose weight", "80", "very active", "yes"], lang="en")
    assert s[1]["text"].startswith("Got it") and s[-1]["done"] and "daily target" in s[-1]["text"]


def test_off_topic_answer_repeats_question():
    r = onboarding.step("age", "python code likh do", {})
    assert r["step"] == "age" and r.get("guardrail") == "off_topic" and "umar" in r["text"].lower()


def test_emergency_during_onboarding():
    r = onboarding.step("weight_kg", "seene mein dard ho raha hai", {"age": 40})
    assert "112" in r["text"] and r["step"] == "weight_kg"



# ---- smoother voice
def test_voice_says_only_the_short_question():
    s = run(["30 saal", "5 foot 9 inch"])
    assert s[1]["speak"] == "Aapki height?" and "30 saal" in s[1]["text"]  # the acknowledgement is on screen only
    assert s[2]["speak"] == "Abhi weight kitne kilo hai?"


def test_start_lists_the_lines_to_preload():
    r = onboarding.step("start", "", {}, "en")
    assert r["speak"] in r["prefetch"] and "And your height?" in r["prefetch"] and len(r["prefetch"]) == 6


@pytest.mark.parametrize("sentence,expect", [
    ("I'm 28, 5 foot 9, 82 kg", {"age": 28, "height_cm": 175, "weight_kg": 82}),
    ("28 saal, 5 foot 9, 82 kilo, weight loss", {"age": 28, "height_cm": 175, "weight_kg": 82, "goal_type": "lose"}),
    ("I am 30 years old, 170 cm, 90 kg and I want to get to 75 kg", {"age": 30, "height_cm": 170, "weight_kg": 90, "goal_weight_kg": 75}),
])
def test_several_answers_in_one_sentence(sentence, expect):
    r = onboarding.step("age", sentence, {}, "en")
    for k, v in expect.items():
        assert r["profile"][k] == v, (k, r["profile"])
    assert r["step"] not in expect  # jumped past everything it got


def test_lone_weight_at_target_step_is_the_target():
    r = onboarding.step("goal_weight_kg", "75 kilo", {"age": 30, "height_cm": 175, "weight_kg": 85, "goal_type": "lose"}, "hi")
    assert r["profile"]["goal_weight_kg"] == 75 and r["profile"]["weight_kg"] == 85


def test_everything_at_once_goes_straight_to_confirm():
    r = onboarding.step("age", "28 years, 5 foot 9, 82 kg, weight loss, target 74 kg, lightly active", {}, "en")
    assert r["step"] == "confirm" and r["speak"].endswith("Is all of this correct?")
