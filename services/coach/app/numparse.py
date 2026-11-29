"""Parse spoken answers for onboarding: age, height, weight.

Handles digits, Devanagari digits, common Hindi/English number words, and
height in cm, metres or feet + inches ("5 foot 9", "पांच फुट नौ इंच", "5.9").
"""
from __future__ import annotations

import re

from .nutrition import normalize

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

ONES = {
    # Roman Hindi
    "ek": 1, "do": 2, "teen": 3, "char": 4, "chaar": 4, "paanch": 5, "panch": 5, "chhe": 6, "che": 6, "chah": 6,
    "saat": 7, "sat": 7, "aath": 8, "aat": 8, "nau": 9, "das": 10, "gyarah": 11, "barah": 12, "baarah": 12,
    "terah": 13, "chaudah": 14, "pandrah": 15, "solah": 16, "satrah": 17, "atharah": 18, "unnis": 19, "bees": 20,
    "tees": 30, "chalis": 40, "chaalis": 40, "pachas": 50, "pachaas": 50, "saath": 60, "sattar": 70, "assi": 80,
    "nabbe": 90, "sau": 100,
    # Devanagari
    "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6, "सात": 7, "आठ": 8, "नौ": 9,
    "दस": 10, "ग्यारह": 11, "बारह": 12, "तेरह": 13, "चौदह": 14, "पंद्रह": 15, "सोलह": 16, "सत्रह": 17,
    "अठारह": 18, "उन्नीस": 19, "बीस": 20, "तीस": 30, "चालीस": 40, "पचास": 50, "साठ": 60, "सत्तर": 70,
    "अस्सी": 80, "नब्बे": 90, "सौ": 100,
    # English
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
    "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
    "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50,
    "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90, "hundred": 100,
}
FRACTION_PREFIX = {"saade": 0.5, "sade": 0.5, "saadhe": 0.5, "साढ़े": 0.5, "साढे": 0.5,
                   "sava": 0.25, "sawa": 0.25, "सवा": 0.25, "paune": -0.25, "पौने": -0.25}
FRACTION_WORDS = {"dedh": 1.5, "dhai": 2.5, "dhaai": 2.5, "डेढ़": 1.5, "ढाई": 2.5}
ENGLISH_TENS = {"twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"}
ENGLISH_UNITS = {"one", "two", "three", "four", "five", "six", "seven", "eight", "nine"}


def words_to_digits(text: str) -> str:
    """Replace number words with digits ("thirty five" -> "35", "पचास" -> "50")."""
    text = text.translate(DEVANAGARI_DIGITS)
    tokens = normalize(text).split()
    out: list[str] = []
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        nxt = tokens[i + 1] if i + 1 < len(tokens) else ""
        nxt_val = ONES.get(nxt) if nxt != "do" else 2
        if nxt_val is None and re.fullmatch(r"\d+", nxt):
            nxt_val = int(nxt)
        if tok in FRACTION_PREFIX and nxt_val is not None:  # saade paanch = 5.5, sava 5 = 5.25, paune 6 = 5.75
            out.append(f"{nxt_val + FRACTION_PREFIX[tok]:g}")
            i += 2
            continue
        if tok in FRACTION_WORDS:
            out.append(f"{FRACTION_WORDS[tok]:g}")
            i += 1
            continue
        if tok in ENGLISH_TENS and i + 1 < len(tokens) and tokens[i + 1] in ENGLISH_UNITS:
            out.append(str(ONES[tok] + ONES[tokens[i + 1]]))
            i += 2
            continue
        if tok in ONES and tok not in ("do",):  # "do" is too common in Hinglish; only digits for 2
            out.append(str(ONES[tok]))
        elif tok == "do" and i + 1 < len(tokens) and tokens[i + 1] in ("foot", "feet", "fut", "फुट"):
            out.append("2")
        else:
            out.append(tok)
        i += 1
    return " ".join(out)


def _numbers(text: str) -> list[float]:
    return [float(x) for x in re.findall(r"\d+(?:\.\d+)?", text)]


def parse_age(text: str) -> int | None:
    nums = _numbers(words_to_digits(text))
    for n in nums:
        if 10 <= n <= 100:
            return int(round(n))
    return None


def parse_weight(text: str) -> float | None:
    t = words_to_digits(text)
    nums = _numbers(t)
    if not nums:
        return None
    # "I was 90, now 82 kilos": the number that has the unit next to it wins, else the first one.
    tagged = re.findall(r"(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilos|kilogram|kilograms|किलो|pound|pounds|lb|lbs)\b", t)
    n = float(tagged[-1]) if tagged else nums[0]
    if re.search(r"\b(pound|pounds|lb|lbs)\b", t):
        n = n * 0.4536
    return round(n, 1) if 25 <= n <= 250 else None


FEET = r"(?:feet|foot|ft|fut|fit|फुट|फ़ुट|फीट)"
INCH = r"(?:inches|inch|in|इंच)"


def parse_height(text: str) -> float | None:
    """Height in cm."""
    raw = text.replace("’", "'").replace("″", '"').replace("′", "'")
    t = words_to_digits(raw)
    t_raw = raw.translate(DEVANAGARI_DIGITS).lower()

    # 5'9" style
    m = re.search(r"(\d)\s*'\s*(\d{1,2})?", t_raw)
    if m:
        return _ft_in(int(m.group(1)), int(m.group(2) or 0))

    # "5 foot 9 inch", "5 feet", "पांच फुट नौ इंच"
    m = re.search(rf"(\d+(?:\.\d+)?)\s*{FEET}(?:\s*(?:and|aur|और)?\s*(\d{{1,2}})\s*{INCH}?)?", t)
    if m:
        feet = float(m.group(1))
        inches = int(m.group(2)) if m.group(2) else 0
        if feet != int(feet) and not m.group(2):  # "5.5 feet" = 5 feet 6 inches
            return _cm(feet * 30.48)
        return _ft_in(int(feet), inches)

    # "175 cm", "175 centimetre", "1.75 meter"
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:cm|centimet\w*|सेमी|सेंटीमीटर)", t)
    if m:
        return _cm(float(m.group(1)))
    m = re.search(r"(\d(?:\.\d+)?)\s*(?:m|meter|metre|मीटर)\b", t)
    if m:
        return _cm(float(m.group(1)) * 100)

    # Inches only: "67 inches" is 170 cm. "7 inches" alone is not a height (the feet were missed): ask again.
    m = re.search(rf"(\d+(?:\.\d+)?)\s*{INCH}\b", t)
    if m:
        return _cm(float(m.group(1)) * 2.54)

    nums = _numbers(t)
    if not nums:
        return None
    # Two numbers like "5 9" -> feet and inches
    if len(nums) >= 2 and 3 <= nums[0] <= 7 and nums[0] == int(nums[0]) and 0 <= nums[1] <= 11:
        return _ft_in(int(nums[0]), int(nums[1]))
    n = nums[0]
    if 100 <= n <= 230:
        return _cm(n)
    if 1.2 <= n <= 2.3 and "." in t:  # 1.75 -> metres
        return _cm(n * 100)
    if 3 <= n < 8:  # "5.9" -> 5 feet 9 inches ; "5.11" -> 5 feet 11 ; "5" -> 5 feet
        feet = int(n)
        m = re.search(r"\d+\.(\d+)", t)
        inches = int(m.group(1)) if m else 0
        if inches > 11:  # "5.75" means 5.75 feet, not 75 inches
            return _cm(n * 30.48)
        return _ft_in(feet, inches)
    return None


def _ft_in(feet: int, inches: int) -> float | None:
    if not (3 <= feet <= 7) or not (0 <= inches <= 11):
        return None
    return _cm(feet * 30.48 + inches * 2.54)


def _cm(cm: float) -> float | None:
    return round(cm) if 100 <= cm <= 230 else None


def feet_inches(cm: float) -> str:
    total_in = round(cm / 2.54)
    return f"{total_in // 12} foot {total_in % 12} inch"


YES = re.compile(r"\b(haan|ha|haa|han|ji|ji haan|sahi|theek|thik|bilkul|correct|yes|yeah|yep|ok|okay|done|sab sahi)\b|हाँ|हां|हा\b|जी|सही|ठीक|बिल्कुल")
NO = re.compile(r"\b(nahi|nahin|nai|na|no|nope|galat|wrong|badlo|change)\b|नहीं|नही|ना\b|गलत|ग़लत|बदलो")


def is_yes(text: str) -> bool:
    t = normalize(text)
    return bool(YES.search(t)) and not bool(NO.search(t))


def is_no(text: str) -> bool:
    return bool(NO.search(normalize(text)))


def _choice(text: str, patterns: list[tuple[str, str]], numbered: list[str]) -> str | None:
    """First matching pattern wins; a bare number (1, 2, ...) picks from the numbered list."""
    t = normalize(text)
    for value, pattern in patterns:
        if re.search(pattern, t):
            return value
    m = re.fullmatch(r"\D*?([1-9])\D*", words_to_digits(t).translate(DEVANAGARI_DIGITS))
    if m and int(m.group(1)) <= len(numbered):
        return numbered[int(m.group(1)) - 1]
    return None


GOAL_TYPES = [
    ("recomp", r"recomp|re-comp|body comp|tone|toned|fat loss and muscle|lose fat and (build|gain)|muscle and fat|दोनों|ricomp"),
    ("lose", r"\blose\b|losing|weight loss|fat loss|slim|patla|patli|kam karna|kam karu|vajan kam|wajan kam|cut\b|वजन कम|पतला"),
    ("gain", r"muscle|bulk|\bgain\b|build|strong|bodybuilding|badhana|barhana|weight badh|मसल|वजन बढ़"),
    ("maintain", r"maintain|same|stay|current|healthy|fit rehna|as is|बनाए"),
]
ACTIVITY_LEVELS = [
    ("active", r"very active|extra active|heavy|athlete|bahut active|intense|hard|daily workout|6.?7|बहुत"),
    ("light", r"light|lightly|thoda|walk|1.?3|हल्का"),
    ("sedentary", r"sedentary|desk|sit|baith|little|kam|nothing|no exercise|inactive|बैठ"),
    ("moderate", r"moderate|moderately|active|regular|gym|3.?5|medium|theek|ठीक"),
]


def parse_goal_type(text: str) -> str | None:
    """lose / gain / recomp / maintain from a spoken or typed answer (or the option number 1-4)."""
    return _choice(text, GOAL_TYPES, ["lose", "gain", "recomp", "maintain"])


def parse_activity(text: str) -> str | None:
    """sedentary / light / moderate / active from a spoken or typed answer (or the option number 1-4)."""
    return _choice(text, ACTIVITY_LEVELS, ["sedentary", "light", "moderate", "active"])


FIELD_WORDS = {
    "goal_type": r"\bgoal\b(?! weight)|\bmode\b|\bpurpose\b",
    "activity": r"activity|exercise level|lifestyle",
    "goal_weight_kg": r"target|goal|lakshya|लक्ष्य|टारगेट|गोल|chahiye wala|expected",
    "age": r"\bage\b|umar|umra|umr|उम्र|उमर|saal|साल|years",
    "height_cm": r"height|lambai|lambaai|लंबाई|हाइट|hight|kad|कद|foot|feet|cm",
    "weight_kg": r"weight|wajan|vajan|वजन|वज़न|वेट|kilo|kg",
}


def mentioned_field(text: str) -> str | None:
    """Which onboarding field the user is talking about ("weight galat hai" -> weight_kg)."""
    t = normalize(text)
    for field, pattern in FIELD_WORDS.items():  # target checked before plain weight
        if re.search(pattern, t):
            return field
    return None
