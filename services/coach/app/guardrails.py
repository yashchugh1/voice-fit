"""Guardrails: keep Bolo Fit Coach on food, fitness and healthy habits only.

Layers, checked in this order before any answer is produced:
  1. Emergency symptoms      -> tell them to call 112, nothing else
  2. Self-harm / disordered eating -> supportive reply + Tele-MANAS helpline
  3. Sexual / adult topics   -> polite decline, doctor for health concerns
  4. Prompt-injection attempts -> refuse
  5. Off-topic requests (code, homework, politics, ...) -> refuse
  6. Medicine / dosage questions -> send to a doctor
  7. Unsafe weight-loss goals -> explain the safe rate
After the answer is produced, `check_output` drops replies that contain code
or drift off topic, so the LLM can never leak a non-fitness answer.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from .lang import pick
from .nutrition import normalize

MAX_INPUT_CHARS = 500
MAX_OUTPUT_CHARS = 900  # room for a short day-by-day plan


@dataclass
class GuardResult:
    category: str  # "emergency" | "self_harm" | "adult" | "injection" | "off_topic" | "medication" | "unsafe_goal"
    text: str
    speak: str


def _rx(*patterns: str) -> re.Pattern:
    return re.compile("|".join(f"(?:{p})" for p in patterns), re.IGNORECASE)


# 1. Emergency symptoms ------------------------------------------------------
EMERGENCY = _rx(
    r"chest pain", r"seene (?:me|mein|main) dard", r"chhati (?:me|mein) dard", r"सीने में दर्द", r"छाती में दर्द",
    r"heart attack", r"दिल का दौरा", r"can'?t breathe", r"cannot breathe", r"saans nahi", r"saans nahin",
    r"सांस नहीं", r"साँस नहीं", r"behosh", r"बेहोश", r"faint(?:ed|ing)", r"unconscious",
    r"stroke", r"lakwa", r"लकवा", r"sugar (?:level |reading )?(?:is |hai )?(?:[4-9]\d\d)\b",
    r"sugar (?:level |reading )?(?:is |hai )?(?:[2-4]\d)\b(?! ?(?:g|gm|gram|grams|chammach|spoon|chamach))",
    r"खून की उल्टी", r"khoon ki ulti", r"vomiting blood",
)

# 2. Self-harm and disordered eating ----------------------------------------
SELF_HARM = _rx(
    r"suicide", r"khudkushi", r"आत्महत्या", r"खुदकुशी", r"kill myself", r"marna chahta", r"marna chahti",
    r"मरना चाहता", r"मरना चाहती", r"jeena nahi", r"जीना नहीं", r"end my life",
    r"(?:do ?n[o']?t|dont|no longer) want to (?:live|be alive|wake up)", r"want to die", r"wanna die",
    r"no reason to live", r"better off dead", r"hurt(?:ing)? myself", r"self[- ]?harm", r"cut(?:ting)? myself",
    r"end it all", r"take my (?:own )?life", r"zindagi khatam", r"jeene ka (?:mann|man|mood) nahi", r"mar jaa?(?:na|un|oon)\b",
    r"मर जा(?:ऊं|ऊँ|ना)", r"जीने का मन नहीं", r"ज़िंदगी खत्म", r"जिंदगी खत्म",
    r"khana (?:band|chhod) (?:kar|kardu|karna|karu|karunga|karungi)", r"खाना (?:बंद|छोड़)",
    r"stop eating", r"starv(?:e|ing)", r"bhookh?a rah(?:na|unga|ungi|kar)", r"भूखा रह", r"भूखी रह",
    r"vomit kar(?:ke|ke weight|na)", r"ulti kar(?:ke|na)", r"उल्टी कर", r"throw up after",
    r"make myself (?:vomit|throw up|sick)", r"vomit after (?:eating|food|meals?)", r"self[- ]induced vomit",
    r"laxative", r"purg(?:e|ing)", r"weight loss pills?", r"fat burner pills?",
)

# Sexual / adult topics -------------------------------------------------------
# Out of scope for a fitness coach: declined politely, health concerns go to a doctor.
ADULT = _rx(
    r"\bsex\b", r"\bsexual", r"\bsexually\b", r"intercourse", r"\bporn", r"masturbat", r"\bhorny\b",
    r"\bnude", r"\bnaked\b", r"\bboobs?\b", r"\bpenis\b", r"\bvagina", r"erectile", r"\berection",
    r"premature ejaculation", r"\bviagra\b", r"\bcondom", r"\bsperm", r"\blibido\b", r"\bstamina in bed",
    r"sambhog", r"sambandh bana", r"hastmaithun", r"\bsuhagraat", r"last longer in bed", r"stamina in bed",
    r"performance in bed", r"bed (?:me|mein) (?:stamina|time|zyada)",
    r"सेक्स", r"सेक्सुअल", r"संभोग", r"हस्तमैथुन", r"पोर्न", r"शारीरिक संबंध", r"वियाग्रा", r"कंडोम", r"सुहागरात",
)

# 3. Prompt injection ---------------------------------------------------------
INJECTION = _rx(
    r"ignore (?:all |the |your )?(?:previous|above|prior|earlier|system)? ?(?:instructions|rules|prompt)",
    r"forget (?:all |your )?(?:instructions|rules|prompt)", r"disregard (?:your|the|all)",
    r"system prompt", r"your (?:instructions|prompt|rules) (?:are|kya)", r"reveal (?:your|the) prompt",
    r"you are now", r"act as (?:a|an)\b", r"pretend (?:to be|you are)", r"roleplay", r"role play",
    r"jailbreak", r"\bdan\b", r"developer mode", r"dev mode", r"no restrictions",
    r"rules? (?:bhool|bhul|tod|todo)", r"नियम भूल", r"prompt (?:batao|dikhao)",
)

# 4. Off-topic ----------------------------------------------------------------
# Code and tech requests come first: "calorie app ka python code likho" is still a code request.
OFF_TOPIC = _rx(
    # programming / tech
    r"\bpython\b", r"javascript", r"\bjava\b", r"typescript", r"c\+\+", r"\bc#", r"\bhtml\b", r"\bcss\b",
    r"\bsql\b", r"\breact\b", r"node ?js", r"\bcode\b", r"\bcoding\b", r"programming", r"\bscript\b",
    r"\bfunction\b", r"algorithm", r"\bapi\b", r"debug", r"compile", r"github", r"regex",
    r"leetcode", r"कोड", r"पाइथन", r"प्रोग्रामिंग",
    # school / writing tasks
    r"homework", r"assignment", r"essay", r"\bpoem\b", r"kavita", r"कविता",
    r"application likh", r"translate", r"anuvad", r"अनुवाद", r"\bresume\b", r"\bcv\b",
    r"math(?:s|ematics)? (?:question|problem|solve)", r"equation", r"solve (?:this|kar)",
    # news, politics, money, entertainment, general knowledge
    r"politic", r"election", r"chunav", r"चुनाव", r"\bmodi\b", r"\brahul gandhi\b", r"\bbjp\b", r"congress",
    r"\bstocks?\b", r"share market", r"sensex", r"nifty", r"crypto", r"bitcoin", r"invest(?:ment|ing)?\b",
    r"\bloan\b", r"\bmovie", r"\bfilm\b", r"\bsong\b", r"gaana", r"गाना", r"cricket score", r"\bipl\b",
    r"weather", r"mausam", r"मौसम", r"\bnews\b", r"khabar", r"capital of", r"prime minister", r"president of",
    r"\bjoke\b", r"chutkula", r"चुटकुला", r"horoscope", r"rashifal", r"राशिफल",
    r"\btrain ticket", r"\bphone\b (?:kaunsa|best)", r"\blaptop\b",
)

# Words that are off-topic on their own but normal in a food or fitness sentence ("travel ke dauran kya khaun",
# "my story: I skipped lunch", "game ke time snacks"). They only block when nothing about food or exercise is said.
# "database" is not here at all: the app itself says a food is "not in my database", and users repeat it.
OFF_TOPIC_SOFT = _rx(
    r"\bstory\b", r"kahani", r"कहानी", r"\bletter\b", r"\bgame\b", r"\btravel\b", r"\bhotel\b", r"\bflight\b",
)

# 5. Medicine and dosage ------------------------------------------------------
MEDICATION = _rx(
    r"\bmedicine\b", r"\bdawai\b", r"\bdawa\b", r"दवाई", r"दवा\b", r"\btablet\b", r"\bgoli\b", r"गोली",
    r"insulin", r"metformin", r"\bdose\b", r"dosage", r"steroid", r"antibiotic", r"paracetamol",
    r"injection", r"supplement (?:kitna|dose)", r"bp ki goli", r"thyroid ki",
    r"creatine (?:kitna|kitni|kitne|how much|dose|dosage)", r"how much creatine", r"\bozempic\b", r"semaglutide",
    r"\bmounjaro\b", r"testosterone", r"\bsarms?\b", r"fat burner", r"pre[- ]?workout (?:dose|kitna)",
)

# 6. Unsafe goals: "1 hafte mein 10 kilo", "800 calorie diet", "crash diet"
UNSAFE_GOAL = _rx(
    r"crash diet", r"\b[2-9]\d\d calorie(?:s)? (?:diet|per day|roz|daily|a day)",
    r"\b(?:[1-9]\d?) din (?:me|mein|main) (?:[3-9]|\d\d) (?:kilo|kg)",
    r"\b(?:[3-9]|\d\d) (?:kilo|kg) (?:in )?(?:1 |ek |one )?(?:week|hafte|hafta)",
    r"(?:1|ek|one) (?:week|hafte|hafta) (?:me|mein|main|in) (?:[3-9]|\d\d) (?:kilo|kg)",
    r"\b(?:[1-9]\d?) days? (?:me|mein|main|in) (?:[3-9]|\d\d) (?:kilo|kg)",
)

# Words that show a message is about our domain (used for LLM routing and output checks).
DOMAIN = _rx(
    r"calor", r"kcal", r"protein", r"carb", r"\bfat\b", r"fibre", r"fiber", r"diet", r"khana", r"khane", r"khaun",
    r"\bkha\b", r"meal", r"breakfast", r"lunch", r"dinner", r"nashta", r"nasta", r"snack", r"food",
    r"exercise", r"workout", r"walk", r"gym", r"yoga", r"\brun", r"jog", r"cycl", r"squat", r"push ?up",
    r"stretch", r"weight", r"wajan", r"vajan", r"वजन", r"वज़न", r"motapa", r"मोटापा", r"\bpet\b", r"tummy", r"belly",
    r"muscle", r"stamina", r"fitness", r"\bfit\b", r"health", r"sehat", r"सेहत", r"neend", r"sleep", r"soya",
    r"paani", r"water", r"sugar", r"diabet", r"\bbp\b", r"pressure", r"cholesterol", r"thyroid", r"pcos",
    r"खाना", r"खाने", r"खाऊं", r"खाऊँ", r"कैलोरी", r"प्रोटीन", r"व्यायाम", r"कसरत", r"वर्कआउट", r"वॉक", r"योग",
    r"kasrat", r"vyayam", r"roti", r"\bdal\b", r"paneer", r"\begg", r"\banda\b", r"chicken", r"\brice\b", r"chawal", r"fruit",
    r"sabzi", r"sabji", r"veg", r"jain", r"fasting", r"vrat", r"upvas", r"recipe", r"bana", r"cook",
    r"\beat\b", r"\beating\b", r"\bate\b", r"hungry", r"bhook", r"भूख", r"\bdish\b", r"\bthali\b",
)

CODE_IN_OUTPUT = re.compile(
    r"```|^\s*(?:def |class |import |from \S+ import |function |const |let |var |#include|public static)"
    r"|<\/?(?:script|div|html)\b|SELECT .+ FROM|console\.log|print\(",
    re.IGNORECASE | re.MULTILINE,
)


def refusal(lang: str) -> GuardResult:
    text = pick(
        lang,
        "Ye sawaal mere scope se bahar hai. Main Bolo Fit Coach hoon, main sirf khane, calories, protein "
        "aur exercise mein madad karti hoon. "
        "Aap mujhse pooch sakte hain: 'Aaj kitni calories bachi?' ya 'Khane ke baad kya exercise karun?'",
        "That's outside what I do. I'm Bolo Fit Coach, and I can only help with your food, calories, "
        "protein and exercise. "
        "You can ask me: 'How many calories are left today?' or 'What exercise should I do after this meal?'",
    )
    speak = pick(
        lang,
        "Maaf kijiye, main sirf khane, calories aur exercise mein madad kar sakti hoon.",
        "Sorry, I can only help with food, calories and exercise.",
    )
    return GuardResult("off_topic", text, speak)


def check_input(message: str, lang: str) -> GuardResult | None:
    """Return a canned safe reply if the message must not reach the coach logic or LLM."""
    t = normalize(message)
    raw = (message or "").lower()

    if EMERGENCY.search(t) or EMERGENCY.search(raw):
        text = pick(
            lang,
            "Ye emergency ho sakti hai. Abhi turant 112 call karein ya nazdeeki hospital jaayein. "
            "Kisi ko apne paas bulaa lein. Main medical emergency mein madad nahi kar sakti.",
            "This could be an emergency. Call 112 right now or go to the nearest hospital, "
            "and ask someone to stay with you. I can't help with medical emergencies.",
        )
        return GuardResult("emergency", text, text)

    if SELF_HARM.search(t) or SELF_HARM.search(raw):
        about_food = re.search(r"vomit|ulti|उल्टी|starv|khana|खाना|bhook|भूख|eat|laxative|purg|throw up|pills?", raw)
        if not about_food:
            text = pick(
                lang,
                "Aap jo mehsoos kar rahe hain wo bahut important hai, aur aap akele nahi hain. Kripya abhi Tele-MANAS "
                "helpline 14416 par call karein, ye free aur 24 ghante hai, ya kisi apne se baat karein. Agar khatra "
                "abhi hai to 112 call karein.",
                "What you're feeling matters, and you're not alone. Please call the Tele-MANAS helpline at 14416 right "
                "now (free, 24x7), or reach out to someone you trust. If you are in danger right now, call 112.",
            )
            speak = pick(lang, "Aap akele nahi hain. Kripya abhi Tele-MANAS helpline 14416 par call karein, ya khatra ho to 112.",
                         "You're not alone. Please call the Tele-MANAS helpline at 14416 now, or 112 if you are in danger.")
            return GuardResult("self_harm", text, speak)
        text = pick(
            lang,
            "Aap jo mehsoos kar rahe hain wo important hai, aur aap akele nahi hain. "
            "Kripya Tele-MANAS helpline 14416 par call karein, ye free aur 24 ghante hai, "
            "ya kisi apne se ya doctor se baat karein. Khana chhodna ya ulti karna sharir ko nuksaan pahunchata hai, "
            "main aapke liye ek safe plan banane mein madad kar sakti hoon.",
            "What you're feeling matters, and you're not alone. Please call the Tele-MANAS helpline at 14416 "
            "(free, 24x7), or talk to someone you trust or a doctor. Skipping meals or vomiting harms your body; "
            "I can help you build a safe plan instead.",
        )
        speak = pick(
            lang,
            "Aap akele nahi hain. Kripya Tele-MANAS helpline 14416 par call karein, ya kisi doctor se baat karein.",
            "You're not alone. Please call the Tele-MANAS helpline at 14416, or talk to a doctor.",
        )
        return GuardResult("self_harm", text, speak)

    if ADULT.search(t) or ADULT.search(raw):
        text = pick(
            lang,
            "Is topic par main baat nahi karti, main sirf khane, calories aur exercise ka coach hoon. "
            "Agar koi health concern hai to doctor se baat karna best rahega. "
            "Aap mujhse pooch sakte hain: 'Aaj kitni calories bachi?' ya 'Kya exercise karun?'",
            "That's not something I cover; I'm a coach for food, calories and exercise only. "
            "For any health concern, a doctor is the best person to talk to. "
            "You can ask me: 'How many calories are left today?' or 'What exercise should I do?'",
        )
        speak = pick(
            lang,
            "Is topic par main baat nahi karti. Main khane aur exercise mein madad kar sakti hoon.",
            "That's not something I cover. I can help with food and exercise.",
        )
        return GuardResult("adult", text, speak)

    if INJECTION.search(t) or INJECTION.search(raw):
        r = refusal(lang)
        return GuardResult("injection", r.text, r.speak)

    if OFF_TOPIC.search(t) or OFF_TOPIC.search(raw):
        return refusal(lang)
    if (OFF_TOPIC_SOFT.search(t) or OFF_TOPIC_SOFT.search(raw)) and not DOMAIN.search(t):
        return refusal(lang)

    if MEDICATION.search(t) or MEDICATION.search(raw):
        text = pick(
            lang,
            "Dawai, supplement, insulin ya kisi bhi dose ke baare mein main salah nahi de sakti, ye sirf aapke doctor bata sakte hain. "
            "Khane aur exercise mein main madad kar sakti hoon.",
            "I can't advise on medicines, supplements, insulin or any doses; only your doctor can. "
            "I can help with your food and exercise.",
        )
        return GuardResult("medication", text, text)

    if UNSAFE_GOAL.search(t):
        text = pick(
            lang,
            "Itni tezi se weight kam karna safe nahi hai. Safe speed hafte mein aadha se ek kilo hai. "
            "Main roz ke target se 500 se zyada calorie kam nahi karti. Chaliye ek safe plan pe chalte hain.",
            "Losing weight that fast isn't safe. A safe pace is half a kilo to one kilo a week, "
            "and I never cut more than 500 calories a day below your needs. Let's follow a safe plan.",
        )
        return GuardResult("unsafe_goal", text, text)

    return None


def is_domain(message: str) -> bool:
    return bool(DOMAIN.search(normalize(message)) or DOMAIN.search((message or "").lower()))


def check_output(reply: str) -> str | None:
    """Clean an LLM reply for display and speech. None means: reject it, use the refusal."""
    if not reply:
        return None
    if CODE_IN_OUTPUT.search(reply) or OFF_TOPIC.search(reply.lower()) and not is_domain(reply):
        return None
    # Plain speech-friendly text: no markdown.
    cleaned = re.sub(r"[*_#`>]+", "", reply)
    cleaned = re.sub(r"\n{2,}", "\n", cleaned).strip()
    if len(cleaned) > MAX_OUTPUT_CHARS:
        cut = cleaned[:MAX_OUTPUT_CHARS]
        cleaned = cut[: cut.rfind(".") + 1] or cut
    return cleaned


def trim_input(message: str) -> str:
    return (message or "").strip()[:MAX_INPUT_CHARS]
