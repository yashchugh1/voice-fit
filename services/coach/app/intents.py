"""Rule-based answers for the questions people ask most.

These work with no API key, and every number in them is calculated in code.
Anything that does not match falls through to the LLM (see llm.py).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

from . import nutrition as n
from .lang import pick



@dataclass
class Context:
    profile: dict
    meals: list[dict]
    now: datetime
    lang: str
    burned: float = 0.0  # exercise calories logged today (from the diary); they add back to the day
    water_ml: float = 0.0  # water logged today
    water_goal_ml: float = 0.0  # the diary's water goal (0 = unknown)
    days: list = field(default_factory=list)  # recent days from the diary: kcal, protein, water, burned, workouts, goals
    weights: list = field(default_factory=list)  # weigh-ins [{date, kg}]

    @property
    def remaining_kcal(self) -> int:
        return round(self.target_kcal - self.totals["kcal"] + self.burned)

    @property
    def target_kcal(self) -> int:
        t = n._num(self.profile.get("target_kcal"))
        return int(t) if 1000 <= t <= 5000 else 1800

    @property
    def target_protein(self) -> int:
        t = n._num(self.profile.get("target_protein"))
        return int(t) if 20 <= t <= 300 else 60

    @property
    def weight(self) -> float:
        return n.weight_of(self.profile)

    @property
    def conditions(self) -> set[str]:
        return {str(c).lower() for c in self.profile.get("conditions") or []}

    @property
    def totals(self) -> dict:
        return n.day_totals(self.meals)


@dataclass
class Reply:
    intent: str
    text: str
    speak: str = ""
    data: dict = field(default_factory=dict)

    def __post_init__(self):
        if not self.speak:
            self.speak = self.text


def _has(t: str, *patterns: str) -> bool:
    return any(re.search(p, t) for p in patterns)


# ---------------------------------------------------------------- detection

GREETING = (r"^(hi|hii+|hello|hey|namaste|namaskar|नमस्ते|हेलो|hola)\b", r"^(help|madad)\b",
            r"kya kar sakte", r"what can you do", r"तुम क्या कर", r"aap kya kar")
CAN_EAT = (r"kha (loon|lun|lu|lyu|sakta|sakti|sakte)", r"kha liya to", r"can i (eat|have)", r"chalega",
           r"खा (लूं|लूँ|लू|सकता|सकती|सकते)", r"should i eat", r"le (loon|lun|sakta|sakti)")
BURN = (r"\bburn", r"jala(ne|na|u|oon)", r"जला", r"ghata(ne|na)", r"kitna chal", r"kitni der", r"how long",
        r"kitna walk", r"कितना चल", r"kitni walk", r"kitna daud", r"how much (walk|exercise)")
FOOD_INFO = (r"(kitni|kitna|kitne) (calor|protein)", r"how many calor", r"how much protein",
             r"calories? in\b", r"protein in\b", r"कितनी कैलोरी", r"कितना प्रोटीन", r"(calor|protein) (hoti|hota|hai)")
EXERCISE = (r"exercise", r"workout", r"kasrat", r"vyayam", r"व्यायाम", r"कसरत", r"एक्सरसाइज", r"वर्कआउट",
            r"kya (karun|karu|karoon) (ab|abhi)", r"activity")
WHAT_EAT = (r"kya (khaun|khau|khaoon|khana chahiye|khayein|khaye|kha sakta|kha sakti|banaun|banau|banana)",
            r"what (should|can) i (eat|have|cook)", r"what to eat", r"suggest (a |some )?(meal|food|dinner|lunch|breakfast)",
            r"क्या (खाऊं|खाऊँ|खाऊ|बनाऊं|बनाऊँ|खाना चाहिए)", r"(dinner|lunch|nashte|breakfast|raat) (me|mein|main|ko|ke liye) kya")
STATUS = (r"(kitni|kitna|kitne).*(calor|कैलोरी|protein)", r"(calor|protein).*(kitni|kitna|kitne)",
          r"bach(a|i|e|ega|egi)", r"baa?ki", r"\bleft\b", r"remaining", r"बच", r"बाकी", r"कितनी", r"kitna (khaya|kha liya)",
          r"how many calor", r"how much (have i|did i) (eat|eaten)", r"total")
SUMMARY = (r"summary", r"kaisa (raha|chal)", r"how am i doing", r"report", r"hisaab", r"हिसाब", r"कैसा रहा", r"aaj ka din")


def detect(text: str) -> str | None:
    t = n.normalize(text)
    food = n.find_food(text)
    words = len(t.split())
    if words <= 5 and _has(t, *GREETING):
        return "greeting"
    if food and _has(t, *CAN_EAT):
        return "can_i_eat"
    if _has(t, *BURN):
        return "burn"
    if food and _has(t, *FOOD_INFO):
        return "food_info"
    if _has(t, *WHAT_EAT):
        return "what_to_eat"
    if _has(t, *EXERCISE):
        return "exercise"
    if _has(t, *SUMMARY):
        return "summary"
    if _has(t, *STATUS):
        return "status"
    return None


def answer(text: str, ctx: Context) -> Reply | None:
    intent = detect(text)
    handler = {
        "greeting": greeting,
        "can_i_eat": can_i_eat,
        "burn": burn,
        "food_info": food_info,
        "what_to_eat": what_to_eat,
        "exercise": exercise,
        "summary": summary,
        "status": status,
    }.get(intent)
    if not handler:
        return None
    reply = handler(text, ctx)
    reply.data.setdefault("totals", ctx.totals)
    reply.data.setdefault("target_kcal", ctx.target_kcal)
    reply.data.setdefault("target_protein", ctx.target_protein)
    return reply


# ---------------------------------------------------------------- handlers

def greeting(text: str, ctx: Context) -> Reply:
    name = (ctx.profile.get("name") or "").strip()
    hello = f"Namaste {name}! " if name else "Namaste! "
    msg = pick(
        ctx.lang,
        hello + "Main aapka Bolo Fit Coach hoon. Mujhse poochiye: aaj kitni calories bachi, "
        "khane ke baad kya exercise karun, ya dinner mein kya khaun.",
        (f"Hi {name}! " if name else "Hi! ") + "I'm your Bolo Fit Coach. Ask me how many calories are left today, "
        "what exercise to do after a meal, or what to eat for dinner.",
    )
    return Reply("greeting", msg)


def status(text: str, ctx: Context) -> Reply:
    t = n.normalize(text)
    tot = ctx.totals
    rem = ctx.remaining_kcal
    gap = max(ctx.target_protein - tot["protein"], 0)
    protein_only = "protein" in t or "प्रोटीन" in t
    protein_only = protein_only and not re.search(r"calor|कैलोरी", t)

    if tot["meal_count"] == 0:
        msg = pick(
            ctx.lang,
            f"Aaj abhi tak koi khana log nahi hua. Aapka target {ctx.target_kcal} calorie "
            f"aur {ctx.target_protein} gram protein hai.",
            f"Nothing is logged yet today. Your target is {ctx.target_kcal} calories "
            f"and {ctx.target_protein} grams of protein.",
        )
        return Reply("status", msg)

    if protein_only:
        msg = pick(
            ctx.lang,
            f"Aaj {tot['protein']} gram protein hua, target {ctx.target_protein} gram. "
            + (f"Abhi {gap} gram aur chahiye. {_protein_tip(ctx)}" if gap else "Protein ka target poora ho gaya, badhiya!"),
            f"You've had {tot['protein']} grams of protein; your target is {ctx.target_protein}. "
            + (f"You need {gap} grams more. {_protein_tip(ctx)}" if gap else "Protein target done, great job!"),
        )
        return Reply("status", msg)

    if rem >= 0:
        cal = pick(ctx.lang,
                   f"Aaj {tot['kcal']} calorie hui, target {ctx.target_kcal}. Abhi {rem} calorie bachi hain.",
                   f"You've had {tot['kcal']} calories of your {ctx.target_kcal} target. {rem} calories are left.")
    else:
        cal = pick(ctx.lang,
                   f"Aaj {tot['kcal']} calorie hui, target se {-rem} zyada. Koi baat nahi, agla meal halka rakhein.",
                   f"You've had {tot['kcal']} calories, {-rem} over your target. That's okay, keep the next meal light.")
    prot = pick(ctx.lang,
                f"Protein {tot['protein']} gram hua, target {ctx.target_protein}.",
                f"Protein is {tot['protein']} grams of {ctx.target_protein}.")
    return Reply("status", f"{cal} {prot}", speak=f"{cal} {prot}")


def summary(text: str, ctx: Context) -> Reply:
    tot = ctx.totals
    if tot["meal_count"] == 0:
        return status(text, ctx)
    rem = ctx.remaining_kcal
    gap = max(ctx.target_protein - tot["protein"], 0)
    if ctx.lang == "hi":
        parts = [f"Aaj {tot['meal_count']} meal log hue: {tot['kcal']} calorie, {tot['protein']} gram protein, "
                 f"{tot['carbs']} gram carbs aur {tot['fat']} gram fat."]
        parts.append(f"Calorie target mein {rem} bachi hain." if rem >= 0 else f"Target se {-rem} calorie upar hain, kal balance kar lenge.")
        parts.append(f"Protein {gap} gram kam hai, agle meal mein {_protein_food(ctx)} jodein." if gap else "Protein target poora hai.")
    else:
        parts = [f"Today you logged {tot['meal_count']} meals: {tot['kcal']} calories, {tot['protein']} g protein, "
                 f"{tot['carbs']} g carbs and {tot['fat']} g fat."]
        parts.append(f"{rem} calories are left." if rem >= 0 else f"You're {-rem} calories over; we'll balance it tomorrow.")
        parts.append(f"You're {gap} g short on protein; add {_protein_food(ctx)} to your next meal." if gap else "Protein target done.")
    return Reply("summary", " ".join(parts))


def food_info(text: str, ctx: Context) -> Reply:
    hit = n.find_food(text)
    food, qty = hit["food"], hit["qty"]
    kcal, prot = round(food["kcal"] * qty), round(food["protein"] * qty, 1)
    label = _qty_label(qty, food, ctx.lang)
    msg = pick(
        ctx.lang,
        f"{label} mein lagbhag {kcal} calorie aur {_fmt(prot)} gram protein hota hai.",
        f"{label} has about {kcal} calories and {_fmt(prot)} grams of protein.",
    )
    return Reply("food_info", msg, data={"food": food["id"], "kcal": kcal, "protein": prot})


def can_i_eat(text: str, ctx: Context) -> Reply:
    hit = n.find_food(text)
    food, qty = hit["food"], hit["qty"]
    kcal = round(food["kcal"] * qty)
    rem = ctx.remaining_kcal
    after = rem - kcal
    label = _qty_label(qty, food, ctx.lang)
    if after >= 0:
        msg = pick(ctx.lang,
                   f"Haan, kha sakte hain. {label} lagbhag {kcal} calorie hai, uske baad aaj {after} calorie bachengi.",
                   f"Yes, you can. {label} is about {kcal} calories; you'll still have {after} left today.")
    else:
        walk = min(n.minutes_to_burn(-after, n.ACTIVITIES["walk_brisk"]["met"], ctx.weight), n.MAX_SESSION_MINUTES)
        msg = pick(ctx.lang,
                   f"Kha sakte hain, par {label} lagbhag {kcal} calorie hai, isse aaj ka target {-after} calorie upar jaayega. "
                   f"Aadha portion lein, ya baad mein {walk} minute tez walk kar lein.",
                   f"You can, but {label} is about {kcal} calories and puts you {-after} over today's target. "
                   f"Have half, or take a {walk}-minute brisk walk later.")
    if food.get("sweet") and _has_condition(ctx, "diabetes", "sugar", "diabetic"):
        msg += pick(ctx.lang, " Diabetes mein meetha kam rakhein, chhota portion hi lein.",
                    " With diabetes, keep sweets small.")
    return Reply("can_i_eat", msg, data={"food": food["id"], "kcal": kcal, "after": after})


def burn(text: str, ctx: Context) -> Reply:
    hit = n.find_food(text)
    w = ctx.weight
    if hit:
        food, qty = hit["food"], hit["qty"]
        kcal = round(food["kcal"] * qty)
        what = pick(ctx.lang, f"{_qty_label(qty, food, ctx.lang)} mein lagbhag {kcal} calorie hain.",
                    f"{_qty_label(qty, food, ctx.lang)} has about {kcal} calories.")
    else:
        over = ctx.totals["kcal"] - ctx.target_kcal
        if over <= 0:
            msg = pick(ctx.lang,
                       f"Aap aaj target ke andar hain, {-over} calorie bachi hain. Extra burn karne ki zaroorat nahi, "
                       "roz ki 30 minute walk kaafi hai.",
                       f"You're within today's target with {-over} calories left. No extra burning needed; "
                       "your daily 30-minute walk is enough.")
            return Reply("burn", msg)
        kcal = over
        what = pick(ctx.lang, f"Aaj aap target se {over} calorie upar hain.", f"You're {over} calories over today.")

    chosen = n.find_activity(text)
    options = [chosen] if chosen else ["walk_brisk", "cycling"]
    options = [a for a in options if _activity_ok(a, ctx)] or ["walk_brisk"]
    parts = []
    for a in options:
        act = n.ACTIVITIES[a]
        mins = n.minutes_to_burn(kcal, act["met"], w)
        parts.append(pick(ctx.lang, f"{mins} minute {act['hi']}", f"{mins} minutes of {act['en']}"))
    joined = pick(ctx.lang, " ya ", " or ").join(parts)
    msg = what + " " + pick(ctx.lang, f"{round(w)} kilo weight pe ise burn karne ke liye lagbhag {joined}.",
                           f"At {round(w)} kg, burning it takes about {joined}.")
    longest = n.minutes_to_burn(kcal, n.ACTIVITIES[options[0]]["met"], w)
    if longest > n.MAX_SESSION_MINUTES:
        msg += pick(ctx.lang,
                    f" Ek baar mein {n.MAX_SESSION_MINUTES} minute se zyada zaroori nahi. Ise do din mein baant lein, "
                    "ya agla meal thoda halka rakhein.",
                    f" You don't need more than {n.MAX_SESSION_MINUTES} minutes at once. Split it over two days, "
                    "or keep your next meal a little lighter.")
    return Reply("burn", msg, data={"kcal": kcal})


def exercise(text: str, ctx: Context) -> Reply:
    w = ctx.weight
    last = n.last_meal(ctx.meals)
    since = n.minutes_since(last, ctx.now) if last else None
    last_kcal = n.meal_kcal(last)
    heavy = last_kcal >= 500
    light_only = _has_condition(ctx, "pregnan", "heart") or n._num(ctx.profile.get("age")) >= 65
    joint_issue = _has_condition(ctx, "knee", "ghutna", "back", "kamar", "injury", "chot")

    if since is not None and 0 <= since < 60:
        walk_min = 15 if heavy else 10
        wait = pick(ctx.lang, "2 ghante" if heavy else "1 ghanta", "2 hours" if heavy else "1 hour")
        msg = pick(ctx.lang,
                   f"Abhi khane ke baad {walk_min} minute halki walk karein, ye digestion aur blood sugar dono ke liye "
                   f"accha hai. Running ya heavy workout {wait} baad karein.",
                   f"Right after a meal, take a gentle {walk_min}-minute walk; it helps digestion and blood sugar. "
                   f"Save running or a heavy workout for {wait} later.")
        burned = n.kcal_burned(walk_min, n.ACTIVITIES["walk_slow"]["met"], w)
        msg += pick(ctx.lang, f" Isse lagbhag {burned} calorie burn hongi.", f" That burns about {burned} calories.")
    else:
        if light_only:
            plan = pick(ctx.lang, "20 minute halki walk aur 10 minute stretching", "a 20-minute gentle walk and 10 minutes of stretching")
            burned = n.kcal_burned(20, n.ACTIVITIES["walk_slow"]["met"], w)
        elif joint_issue:
            plan = pick(ctx.lang, "30 minute tez walk ya 20 minute yoga, jumping aur running nahi",
                        "a 30-minute brisk walk or 20 minutes of yoga, no jumping or running")
            burned = n.kcal_burned(30, n.ACTIVITIES["walk_brisk"]["met"], w)
        else:
            plan = pick(ctx.lang, "30 minute tez walk, ya 20 minute cycling, ya 15 minute squats aur push-ups",
                        "a 30-minute brisk walk, 20 minutes of cycling, or 15 minutes of squats and push-ups")
            burned = n.kcal_burned(30, n.ACTIVITIES["walk_brisk"]["met"], w)
        msg = pick(ctx.lang, f"Ab aap {plan} kar sakte hain. 30 minute tez walk se lagbhag {burned} calorie burn hongi.",
                   f"You can do {plan} now. A 30-minute brisk walk burns about {burned} calories.")
        if light_only or joint_issue:
            msg = pick(ctx.lang, f"Ab aap {plan} kar sakte hain. Isse lagbhag {burned} calorie burn hongi.",
                       f"You can do {plan} now. That burns about {burned} calories.")

    if _has_condition(ctx, "diabetes", "sugar", "diabetic"):
        msg += pick(ctx.lang, " Diabetes mein khane ke baad 10 se 15 minute ki walk khaas taur pe faydemand hai.",
                    " With diabetes, a 10 to 15-minute walk after meals is especially helpful.")
    if _has_condition(ctx, "pregnan"):
        msg += pick(ctx.lang, " Pregnancy mein koi bhi naya exercise doctor se poochh kar hi karein.",
                    " During pregnancy, check any new exercise with your doctor first.")
    return Reply("exercise", msg)


def what_to_eat(text: str, ctx: Context) -> Reply:
    t = n.normalize(text)
    tot = ctx.totals
    rem = ctx.remaining_kcal
    gap = max(ctx.target_protein - tot["protein"], 0)
    slot = _slot_from_text(t) or n.meal_slot(ctx.now)
    diet = (ctx.profile.get("diet") or "veg").lower()
    jain = bool(ctx.profile.get("jain")) or diet == "jain"
    if diet == "jain":
        diet = "veg"
    want_protein = gap >= 15 or bool(re.search(r"protein|प्रोटीन", t))

    ideas = n.suggest_meals(rem, 30 if want_protein else gap, diet=diet, jain=jain, slot=slot)
    # Prefer ideas that use what the user says is in the kitchen.
    have = {h["food"]["name"].split()[0].lower() for h in n.find_foods(text)}
    if have:
        ideas.sort(key=lambda m: -sum(1 for h in have if h in m["name"].lower()))

    slot_hi = {"breakfast": "nashte", "lunch": "lunch", "dinner": "dinner", "snack": "snack"}[slot]
    names = [m["hi"] if ctx.lang == "hi" else m["name"] for m in ideas]
    listed = pick(ctx.lang, ", ya ".join(names), ", or ".join(names))

    if rem < 150:
        msg = pick(ctx.lang,
                   "Aaj ka calorie target lagbhag poora hai. Bhookh lage to halka kuch lein: " + listed + ". Khana skip na karein.",
                   "You're close to today's calorie target. If you're hungry, have something light: " + listed + ". Don't skip meals.")
    else:
        head = pick(ctx.lang, f"Aaj {rem} calorie bachi hain", f"You have {rem} calories left")
        if want_protein and gap:
            head += pick(ctx.lang, f" aur protein {gap} gram kam hai", f" and need {gap} g more protein")
        msg = head + pick(ctx.lang, f". {slot_hi.capitalize()} ke liye: {listed}.", f". For {slot}: {listed}.")
    return Reply("what_to_eat", msg, data={"ideas": ideas, "slot": slot})


# ---------------------------------------------------------------- helpers

def _fmt(x: float) -> str:
    return str(int(x)) if float(x).is_integer() else f"{x:.1f}"


def _qty_label(qty: float, food: dict, lang: str) -> str:
    unit_hi = {"piece": "", "katori": " katori", "plate": " plate", "glass": " glass", "cup": " cup",
               "scoop": " scoop", "packet": " packet", "slice": " slice", "spoon": " chammach",
               "handful": " mutthi", "100 g": " (100 gram)"}
    unit_en = {"piece": "", "katori": " bowl", "plate": " plate", "glass": " glass", "cup": " cup",
               "scoop": " scoop", "packet": " packet", "slice": " slice", "spoon": " spoon",
               "handful": " handful", "100 g": " (100 g)"}
    name = food["name"].lower()
    q = _fmt(qty)
    if q == "1":
        q = "ek" if lang == "hi" else "1"
    if food["unit"] == "100 g":
        return f"{name}{(unit_hi if lang == 'hi' else unit_en)['100 g']}"
    unit = (unit_hi if lang == "hi" else unit_en).get(food["unit"], "")
    if lang == "hi":
        return f"{q}{unit} {name}"
    return f"{q}{unit} {name}" if unit else f"{q} {name}"


def _has_condition(ctx: Context, *words: str) -> bool:
    return any(w in c for c in ctx.conditions for w in words)


def _activity_ok(activity_id: str, ctx: Context) -> bool:
    if activity_id in {"jogging", "skipping"}:
        return not (_has_condition(ctx, "knee", "ghutna", "back", "kamar", "pregnan", "heart")
                    or n._num(ctx.profile.get("age")) >= 60)
    return True


def _protein_food(ctx: Context) -> str:
    diet = (ctx.profile.get("diet") or "veg").lower()
    if diet == "nonveg":
        return pick(ctx.lang, "chicken, ande ya dal", "chicken, eggs or dal")
    if diet == "egg":
        return pick(ctx.lang, "ande, paneer ya dal", "eggs, paneer or dal")
    return pick(ctx.lang, "paneer, dal, dahi ya soya", "paneer, dal, curd or soya")


def _protein_tip(ctx: Context) -> str:
    return pick(ctx.lang, f"Agle meal mein {_protein_food(ctx)} jodein.", f"Add {_protein_food(ctx)} to your next meal.")


def _slot_from_text(t: str) -> str | None:
    if re.search(r"breakfast|nashta|nashte|subah|नाश्ता|नाश्ते", t):
        return "breakfast"
    if re.search(r"lunch|dopahar|दोपहर", t):
        return "lunch"
    if re.search(r"dinner|raat|रात|shaam ka khana", t):
        return "dinner"
    if re.search(r"snack|bhookh|भूख", t):
        return "snack"
    return None
