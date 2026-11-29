"""Voice onboarding: ask age, height, weight, goal, target weight and activity level, one at a time.

Stateless: the client sends the current step and the answers so far, the server
returns the next question. Steps: age -> height_cm -> weight_kg -> goal_type
-> goal_weight_kg (only for lose / gain) -> activity -> confirm -> done. At "confirm" the user can say "haan", or name a wrong field
("weight galat hai"), or correct it directly ("weight 82 hai").
"""
from __future__ import annotations

import re

from . import guardrails as g
from . import llm, numparse, targets
from .lang import pick

FIELDS = ["age", "height_cm", "weight_kg", "goal_type", "goal_weight_kg", "activity"]
NUMERIC = {"age", "height_cm", "weight_kg", "goal_weight_kg"}
GOAL_LABEL = {
    "lose": ("weight loss", "weight loss"), "gain": ("muscle gain", "muscle gain"),
    "recomp": ("body recomposition", "body recomposition"), "maintain": ("maintaining your weight", "maintaining your weight"),
}
ACTIVITY_LABEL = {"sedentary": "Sedentary", "light": "Lightly active", "moderate": "Active", "active": "Very active"}

QUESTIONS = {
    "age": ("Aapki umar kitni hai?", "How old are you?"),
    "height_cm": ("Aapki height kitni hai? Jaise 5 foot 8 inch, ya 172 centimetre.",
                  "What is your height? For example 5 foot 8 inches, or 172 centimetres."),
    "weight_kg": ("Abhi aapka weight kitne kilo hai?", "What is your current weight in kilos?"),
    "goal_type": (
        "Aapka goal kya hai? 1: weight loss, yaani fat kam karna. 2: muscle gain, yaani muscle banana. "
        "3: body recomposition, yaani fat kam aur muscle ek saath. 4: abhi ka weight maintain karna.",
        "What is your goal? 1: Weight loss, lose fat. 2: Muscle gain, build size with a small surplus. "
        "3: Body recomposition, lose fat and build muscle together. 4: Maintain your current weight."),
    "activity": (
        "Aapki roz ki activity kitni hai? 1: Sedentary, desk job aur exercise na ke barabar. "
        "2: Lightly active, hafte mein 1 se 3 din halki exercise ya walk. "
        "3: Active, hafte mein 3 se 5 din exercise. 4: Very active, hafte mein 6 se 7 din tough training ya physical kaam.",
        "How active are you day to day? 1: Sedentary, desk job and little exercise. "
        "2: Lightly active, light exercise or walks 1 to 3 days a week. "
        "3: Active, exercise 3 to 5 days a week. 4: Very active, hard training or a physical job 6 to 7 days a week."),
    "goal_weight_kg": ("Aapka target weight kya hai? Ya main calculate karke bataun?",
                       "What's your target weight? Or shall I calculate it for you?"),
}

RETRY = {
    "age": ("Umar samajh nahi aayi. Bas number boliye, jaise 28 saal.", "I didn't get your age. Just say a number, like 28."),
    "height_cm": ("Height samajh nahi aayi. Aise boliye: 5 foot 6 inch, ya 168 centimetre.",
                  "I didn't get your height. Say it like 5 foot 6 inches, or 168 centimetres."),
    "weight_kg": ("Weight samajh nahi aaya. Kilo mein boliye, jaise 72 kilo.", "I didn't get your weight. Say it in kilos, like 72."),
    "goal_type": ("Goal samajh nahi aaya. Boliye: weight loss, muscle gain, recomposition ya maintain. Ya 1 se 4 number.",
                  "I didn't get your goal. Say: weight loss, muscle gain, recomposition or maintain. Or a number from 1 to 4."),
    "activity": ("Activity samajh nahi aayi. Boliye: sedentary, lightly active, active ya very active. Ya 1 se 4 number.",
                 "I didn't get your activity level. Say: sedentary, lightly active, active or very active. Or a number from 1 to 4."),
    "goal_weight_kg": ("Target weight samajh nahi aaya. Kilo mein boliye, jaise 65 kilo.",
                       "I didn't get your target weight. Say it in kilos, like 65."),
}

PARSERS = {
    "age": numparse.parse_age,
    "height_cm": numparse.parse_height,
    "weight_kg": numparse.parse_weight,
    "goal_type": numparse.parse_goal_type,
    "goal_weight_kg": numparse.parse_weight,
    "activity": numparse.parse_activity,
}

# Shorter versions for the voice (the full text, with every option explained, is on screen).
SPOKEN = {
    "goal_type": ("Aapka goal kya hai? Weight loss, muscle gain, body recomposition, ya maintain?",
                  "What is your goal? Weight loss, muscle gain, body recomposition, or maintain?"),
    "activity": ("Aapki activity kitni hai? Sedentary, lightly active, active, ya very active?",
                 "How active are you? Sedentary, lightly active, active, or very active?"),
}


# What the voice says for each question. Short, and always the same text, so the app can load the audio
# ahead of time and the user never waits for it. The full question (with examples) is on screen.
SHORT = {
    "age": ("Aapki umar kitni hai?", "How old are you?"),
    "height_cm": ("Aapki height?", "And your height?"),
    "weight_kg": ("Abhi weight kitne kilo hai?", "And your weight in kilos?"),
    "goal_type": ("Goal kya hai? Weight loss, muscle gain, recomposition, ya maintain?",
                  "Your goal? Weight loss, muscle gain, recomposition, or maintain?"),
    "goal_weight_kg": ("Aapka target weight kya hai? Ya main calculate karke bataun?",
                       "What's your target weight? Or shall I calculate it for you?"),
    "activity": ("Aap kitne active hain? Sedentary, light, active, ya very active?",
                 "How active are you? Sedentary, light, active, or very active?"),
}
INTRO_SPOKEN = ("Namaste! Bas kuch chhote sawaal. ", "Hi! Just a few quick questions. ")


def prefetch_lines(lang: str) -> list[str]:
    """Every fixed line the voice may say during setup, so the app can fetch the audio up front."""
    return [pick(lang, *INTRO_SPOKEN) + pick(lang, *SHORT["age"])] + [pick(lang, *SHORT[f]) for f in FIELDS[1:]]


def _ack(field: str, value, lang: str) -> str:
    v = value if isinstance(value, str) else int(value) if float(value).is_integer() else value
    if field == "age":
        return pick(lang, f"Theek hai, {v} saal.", f"Got it, {v} years.")
    if field == "height_cm":
        return pick(lang, f"Theek hai, {v} centimetre, yaani {numparse.feet_inches(value)}.",
                    f"Got it, {v} centimetres, that's {numparse.feet_inches(value)}.")
    if field == "weight_kg":
        return pick(lang, f"Theek hai, {v} kilo.", f"Got it, {v} kilos.")
    if field == "goal_type":
        return pick(lang, f"Theek hai, goal: {GOAL_LABEL[value][0]}.", f"Got it, your goal is {GOAL_LABEL[value][1]}.")
    if field == "activity":
        return pick(lang, f"Theek hai, {ACTIVITY_LABEL[value]}.", f"Got it, {ACTIVITY_LABEL[value]}.")
    return pick(lang, f"Theek hai, target {v} kilo.", f"Got it, target {v} kilos.")


def _short_acks(found: dict, lang: str) -> str:
    """One line for several answers at once: "Got it: 28 years, 5 foot 9, 82 kg." """
    parts = []
    for f in FIELDS:
        if f not in found:
            continue
        v = found[f]
        if f == "age":
            parts.append(pick(lang, f"{v} saal", f"{v} years"))
        elif f == "height_cm":
            parts.append(numparse.feet_inches(v))
        elif f == "weight_kg":
            parts.append(pick(lang, f"{_fmt(v)} kilo", f"{_fmt(v)} kg"))
        elif f == "goal_type":
            parts.append(GOAL_LABEL[v][0 if lang == "hi" else 1])
        elif f == "goal_weight_kg":
            parts.append(pick(lang, f"target {_fmt(v)} kilo", f"target {_fmt(v)} kg"))
        elif f == "activity":
            parts.append(ACTIVITY_LABEL[v].lower())
    return pick(lang, "Theek hai: ", "Got it: ") + ", ".join(parts) + "."


def _summary(p: dict, lang: str) -> str:
    h = p["height_cm"]
    target = ""
    if p["goal_type"] in ("lose", "gain"):
        target = pick(lang, f" {_fmt(p['goal_weight_kg'])} kilo tak", f" to {_fmt(p['goal_weight_kg'])} kg")
    return pick(
        lang,
        f"Umar {p['age']}, height {numparse.feet_inches(h)}, weight {_fmt(p['weight_kg'])} kilo, "
        f"{GOAL_LABEL[p['goal_type']][0]}{target}, {ACTIVITY_LABEL[p['activity']]}. Sahi hai?",
        f"Age {p['age']}, {numparse.feet_inches(h)}, {_fmt(p['weight_kg'])} kg, "
        f"{GOAL_LABEL[p['goal_type']][1]}{target}, {ACTIVITY_LABEL[p['activity']].lower()}. Is that right?",
    )


def _fmt(x) -> str:
    x = float(x)
    return str(int(x)) if x.is_integer() else f"{x:.1f}"


def _set(p: dict, field: str, value) -> None:
    p[field] = value
    # Switching to a goal that needs a target weight: forget the placeholder (= current weight) and ask for it.
    if field == "goal_type" and value in ("lose", "gain") and p.get("goal_weight_kg") == p.get("weight_kg"):
        p.pop("goal_weight_kg", None)


def _next_missing(p: dict) -> str | None:
    if p.get("goal_type") in ("recomp", "maintain"):
        p["goal_weight_kg"] = p.get("weight_kg", p.get("goal_weight_kg"))  # no weight target for these goals
    for f in FIELDS:
        if f == "goal_weight_kg" and p.get("goal_type") in ("recomp", "maintain"):
            continue
        if p.get(f) in (None, ""):
            return f
    return None


def _result_text(t: dict, p: dict, lang: str) -> str:
    """Plain words, no jargon: the plan screen shows maintenance, deficit and body-fat details."""
    kcal, prot = t["target_kcal"], t["target_protein"]
    text = pick(lang, f"Ho gaya! Aapka roz ka target {kcal} calorie aur {prot} gram protein hai.",
                f"All set! Your daily target is {kcal} calories and {prot} grams of protein.")
    if t["mode"] in ("lose", "gain") and t.get("weeks_to_goal"):
        text += pick(lang, f" {_fmt(p['weight_kg'])} se {_fmt(t['goal_weight_kg'])} kilo tak lagbhag {t['weeks_to_goal']} hafte.",
                     f" {_fmt(p['weight_kg'])} to {_fmt(t['goal_weight_kg'])} kg in about {t['weeks_to_goal']} weeks.")
    elif t["mode"] == "recomp":
        text += pick(lang, " Halka deficit aur zyada protein, taaki fat kam ho aur muscle bane.",
                     " A small deficit with high protein, to lose fat and build muscle together.")
    else:
        text += pick(lang, " Aapka weight aise hi bana rahega.", " That keeps your weight steady.")
    notes = t.get("notes") or []
    if "goal_below_healthy_bmi" in notes:
        text += pick(lang, f" Aapka target healthy weight se kam tha, isliye maine {_fmt(t['goal_weight_kg'])} kilo rakha hai.",
                     f" Your target was below a healthy weight, so I set it to {_fmt(t['goal_weight_kg'])} kilos.")
    if "no_deficit_safety" in notes:
        text += pick(lang, " Safety ke liye abhi weight kam karne wala deficit nahi rakha, doctor se salah lein.",
                     " For safety I haven't set a weight-loss deficit; please check with a doctor.")
    return text


def _spoken_result(t: dict, p: dict, lang: str) -> str:
    kcal, prot = t["target_kcal"], t["target_protein"]
    return pick(lang, f"Ho gaya! Roz {kcal} calorie aur {prot} gram protein. Chaliye shuru karte hain.",
                f"All set! {kcal} calories and {prot} grams of protein a day. Let's get started.")


# ---- several answers in one sentence: "I'm 28, 5 foot 9, 82 kilos, want to lose weight"
_AGE_RE = re.compile(r"\b(\d{1,2})\s*(?:years?|yrs?|y/?o|saal|sal|varsh)\b|\bage\s*(?:is\s*)?(\d{1,2})\b|\bi'?\s?(?:m|am)\s+(\d{1,2})\b(?!\s*(?:kg|kilo|cm|foot|feet|ft|'))", re.I)
_HEIGHT_RE = re.compile(r"\d(?:\.\d)?\s*(?:foot|feet|ft|')\s*\d{0,2}\s*(?:inch(?:es)?|in|\")?|\b\d{3}\s*(?:cm|centimet(?:er|re)s?)\b", re.I)
_KG_RE = re.compile(r"(\d{2,3}(?:\.\d)?)\s*(?:kg|kgs|kilo|kilos|kilogram|किलो)", re.I)
_TARGET_WORDS = re.compile(r"target|goal|reach|tak|chahta|chahti|want to be|get to|down to|lose to", re.I)


def _rules_many(answer: str) -> dict:
    out: dict = {}
    t = numparse.words_to_digits(answer)
    m = _AGE_RE.search(t)
    if m:
        age = numparse.parse_age(next(g for g in m.groups() if g))
        if age:
            out["age"] = age
    m = _HEIGHT_RE.search(t)
    if m:
        h = numparse.parse_height(m.group(0))
        if h:
            out["height_cm"] = h
    kgs = list(_KG_RE.finditer(t))
    for i, k in enumerate(kgs):
        v = numparse.parse_weight(k.group(0))
        if not v:
            continue
        before = t[max(0, k.start() - 25):k.start()]
        key = "goal_weight_kg" if (i > 0 or _TARGET_WORDS.search(before)) and "weight_kg" in out or _TARGET_WORDS.search(before) else "weight_kg"
        out.setdefault(key, v)
    words_only = re.sub(r"\d+", " ", t)  # option numbers (1-4) only count when said alone
    goal = numparse.parse_goal_type(words_only)
    if goal:
        out["goal_type"] = goal
    act = numparse.parse_activity(words_only)
    if act:
        out["activity"] = act
    return out


def _extract_many(answer: str) -> dict:
    """Every answer in one sentence. Rules first; the AI reads longer sentences. Values are checked."""
    found = _rules_many(answer)
    numbers = len(re.findall(r"\d+", numparse.words_to_digits(answer)))
    if llm.available() and (numbers >= 2 or len(answer.split()) >= 7):
        ai = llm.extract_profile(answer)
        checks = {
            "age": lambda v: numparse.parse_age(str(v)),
            "height_cm": lambda v: v if isinstance(v, (int, float)) and 100 <= v <= 230 else None,
            "weight_kg": lambda v: numparse.parse_weight(f"{v} kg"),
            "goal_weight_kg": lambda v: numparse.parse_weight(f"{v} kg"),
            "goal_type": lambda v: v if v in GOAL_LABEL else None,
            "activity": lambda v: v if v in ACTIVITY_LABEL else None,
        }
        for f, check in checks.items():
            v = ai.get(f)
            if v not in (None, ""):
                ok = check(v)
                if ok is not None:
                    found[f] = round(ok) if f == "height_cm" else ok
    return found


def _parse(field: str, answer: str):
    value = PARSERS[field](answer)
    if value is None and field in NUMERIC and llm.available():
        value = llm.extract_number(field, answer)  # e.g. "pachasi kilo", "saade paanch foot"
        if value is not None:
            value = PARSERS[field](str(value)) if field != "height_cm" else numparse._cm(value)
    return value


def step(step_name: str | None, answer: str, profile: dict | None, lang_hint: str = "hi") -> dict:
    """Advance onboarding by one answer. Returns the next question and the updated profile."""
    p = {k: v for k, v in (profile or {}).items() if k in FIELDS and v not in (None, "")}
    answer = g.trim_input(answer or "")
    # Onboarding follows the language chosen in the UI (short answers like "30 saal" are too short to detect).
    lang = lang_hint if lang_hint in ("hi", "en") else "hi"

    def ask(next_step: str, text: str, speak: str | None = None, done: bool = False, extra: dict | None = None):
        # The voice reads only the short question; the acknowledgement and examples are on screen.
        if speak is None and next_step in SHORT:
            speak = pick(lang, *SHORT[next_step])
        return {"step": next_step, "text": text, "speak": speak or text, "profile": p, "done": done,
                "lang": lang, **(extra or {})}

    # Start (or resume) the flow.
    if not step_name or step_name == "start":
        nxt = _next_missing(p)
        intro = pick(lang, "Namaste! Aapka target set karne ke liye kuch chhote sawaal poochungi. ",
                     "Hi! I'll ask a few quick questions to set your target. ")
        if not nxt:
            return ask("confirm", _summary(p, lang), extra={"prefetch": prefetch_lines(lang)})
        return ask(nxt, intro + pick(lang, *QUESTIONS[nxt]),
                   speak=pick(lang, *INTRO_SPOKEN) + pick(lang, *SHORT[nxt]) if nxt == "age" else None,
                   extra={"prefetch": prefetch_lines(lang)})

    # Safety rules still apply to every answer.
    blocked = g.check_input(answer, lang) if answer else None
    if blocked and blocked.category in ("emergency", "self_harm"):
        return ask(step_name, blocked.text, blocked.speak, extra={"guardrail": blocked.category})

    if step_name in FIELDS:
        current = step_name if step_name in QUESTIONS else "age"
        if blocked:  # off-topic etc.: say so, then repeat the question
            q = pick(lang, *QUESTIONS[current])
            return ask(current, blocked.speak + " " + q, extra={"guardrail": blocked.category})
        many = _extract_many(answer)
        # A weight said while we ask for the target weight is the target, not the current weight.
        if current == "goal_weight_kg" and "weight_kg" in many and "goal_weight_kg" not in many and p.get("weight_kg"):
            many["goal_weight_kg"] = many.pop("weight_kg")
        single = _parse(current, answer) if len(many) < 2 else None
        # One value answers the question asked; several values (or only an answer to another question) fill them all.
        if len(many) >= 2 or (single is None and many):
            for f in FIELDS:
                if f in many:
                    _set(p, f, many[f])
            nxt = _next_missing(p)
            if nxt:
                return ask(nxt, f"{_short_acks(many, lang)} {pick(lang, *QUESTIONS[nxt])}")
            return ask("confirm", _summary(p, lang), speak=_summary(p, lang))  # the summary already lists everything
        value = single
        if value is None:
            return ask(current, pick(lang, *RETRY[current]), speak=pick(lang, *RETRY[current]))
        _set(p, current, value)
        nxt = _next_missing(p)
        ack = _ack(current, value, lang)
        if nxt:
            return ask(nxt, f"{ack} {pick(lang, *QUESTIONS[nxt])}")
        return ask("confirm", f"{ack} {_summary(p, lang)}", speak=_summary(p, lang))

    if step_name in ("confirm", "fix"):
        field = numparse.mentioned_field(answer)
        yes, no = numparse.is_yes(answer), numparse.is_no(answer)
        if field:
            value = PARSERS[field](answer)
            # Direct correction with a new number: "nahi, weight 82 hai"
            if value is not None and value != p.get(field):
                _set(p, field, value)
                return ask("confirm", f"{_ack(field, value, lang)} {_summary(p, lang)}")
            # "weight galat hai" -> ask that one again
            if not yes:
                p.pop(field, None)
                return ask(field, pick(lang, *QUESTIONS[field]))
        if yes:
            if _next_missing(p):
                nxt = _next_missing(p)
                return ask(nxt, pick(lang, *QUESTIONS[nxt]))
            t = targets.compute(p)
            if not t["complete"]:
                nxt = t["missing"][0]
                p.pop(nxt, None)
                return ask(nxt, pick(lang, *RETRY.get(nxt, QUESTIONS["age"])))
            text = _result_text(t, p, lang)
            return ask("done", text, speak=_spoken_result(t, p, lang), done=True, extra={"targets": t})
        if no:
            return ask("fix", pick(lang, "Koi baat nahi. Kya galat hai: umar, height, weight, goal, target weight ya activity?",
                                   "No problem. What's wrong: age, height, weight, goal, target weight or activity?"))
        return ask(step_name, pick(lang, "Bas itna bata dijiye, kya yeh sab sahi hai? ", "Just let me know, is this all correct? ") + _summary(p, lang))

    return ask("age", pick(lang, *QUESTIONS["age"]))
