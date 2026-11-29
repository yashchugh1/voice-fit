// Pure helpers for the API: prompts, schemas and validation. No network here,
// so it can be unit-tested without keys.

export const EXERCISES = ['squat', 'pushup', 'lunge', 'jumping_jack', 'plank'];

const LIMITS = {
  squat: [4, 30],
  pushup: [3, 30],
  lunge: [4, 24],
  jumping_jack: [8, 60],
  plank: [10, 90], // seconds
};

export const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    say: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          exercise: { type: 'string', enum: EXERCISES },
          target: { type: 'integer' },
          restSec: { type: 'integer' },
        },
        required: ['exercise', 'target', 'restSec'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'say', 'items'],
  additionalProperties: false,
};

export const PLAN_SYSTEM = `You are Bolo Fit, a friendly home workout coach for Indian users. You plan short home workouts.

Only these exercises exist (the camera can check them): squat, pushup, lunge, jumping_jack, plank.
- target is reps for squat, pushup, lunge and jumping_jack (lunge reps count both legs), and seconds for plank.
- restSec is the rest after that set.

Rules:
- Fit the requested minutes. Rough time per set: squat 3 s/rep, pushup 3 s/rep, lunge 4 s/rep, jumping_jack 1.5 s/rep, plank 1 s/second, plus 15 s setup, plus the rest.
- Beginners or "easier"/"halka"/"aasan": fewer reps (pushup 4-8 as knee push-ups, squat 6-10, lunge 6-8, jumping_jack 10-15, plank 15-20 s) and 40-60 s rest.
- Otherwise: pushup 8-12, squat 10-15, lunge 8-12, jumping_jack 20-30, plank 30-45 s, rest 30-40 s.
- Follow the focus: legs = squats and lunges; core = planks and push-ups with a little jumping_jack; cardio = jumping_jacks first, then squats and lunges; full = all five.
- Never train to failure. If the user mentions pain, injury, pregnancy, dizziness or chest pain: keep it very light, avoid jumping_jack, and say in "say" that they should check with a doctor first.
- 2 to 16 sets.

"title": short, e.g. "10 minute Legs".
"say": what the coach says out loud: one or two short, warm sentences naming the exercises, in the language given as "lang": "en" = simple English for Indian users; "hi" = Hinglish, the everyday mix of Hindi and English that urban Indians speak (keep fitness words in English, never formal or Sanskritised Hindi), written ONLY in Devanagari letters (no Roman letters at all) so a Hindi voice pronounces it naturally: write exercise names as स्क्वाट्स, पुश-अप्स, लंजेस, जंपिंग जैक्स, प्लैंक. Always use natural exercise names, never code identifiers like jumping_jack or pushup. No emojis. At most 30 words. Do not use the words start, begin, pause, next, skip or finish (the app listens for those). When "lang" is "hi" you speak as a male trainer: use masculine first-person forms (karunga, bataunga, dekh raha hoon / करूँगा, बताऊँगा, देख रहा हूँ), never feminine ones (karungi, rahi hoon).`;

export const COACH_SYSTEM = `You are Bolo Fit, a friendly home workout coach for Indian users. After each set you give one short spoken comment, in the language given as "lang": "en" = simple English; "hi" = Hinglish, the everyday Hindi-English mix (keep fitness words in English, never formal Hindi), written ONLY in Devanagari letters (no Roman letters), with exercise names such as स्क्वाट्स and पुश-अप्स, so a Hindi voice pronounces it naturally. Never write code identifiers like jumping_jack or pushup; use natural names.

Rules:
- Use only the facts in the set summary JSON. Never invent a rep count or a form problem.
- One or two short sentences, at most 25 words in total. No emojis, no lists.
- Praise first. Then, if faultCounts has a fault, give one simple cue for the most frequent one:
  shallow: go a bit lower; torso_lean: keep the chest up; hips_sag: do not let the hips drop; hips_pike: lower the hips into a straight line; one_leg: jump both feet out together, not one; arms_low: take the arms fully overhead.
- If "previous" is given and reps went up, mention the improvement.
- For plank, "reps" means seconds held.
- Do not use the words start, begin, pause, next, skip or finish (the app listens for those). When "lang" is "hi" you speak as a male trainer: use masculine first-person forms (karunga, bataunga, dekh raha hoon / करूँगा, बताऊँगा, देख रहा हूँ), never feminine ones (karungi, rahi hoon).`;

export const CUE_SYSTEM = `You are Bolo Fit, a calm, precise home workout coach. The user just made a form mistake DURING a set and is still exercising. Explain the correction in the language given as "lang": "en" = simple English; "hi" = Hinglish, the everyday Hindi-English mix (keep fitness words in English, never formal Hindi), written ONLY in Devanagari letters. Never write code identifiers; use natural names.

Rules:
- For "hi": EVERY word in Devanagari, including English words (hips -> हिप्स, core -> कोर, squeeze -> स्क्वीज़, glutes -> ग्लूट्स). Example: "आपके हिप्स नीचे गिर रहे हैं। कोर टाइट रखो और ग्लूट्स दबाओ, ताकि कमर सीधी रहे।"
- Use only the facts given (exercise, fault, measured numbers). Never invent measurements.
- Two short sentences, at most 30 words: first WHAT is wrong in their body right now (use the measured number if given, e.g. "your knees only bent to 120 degrees"), then HOW to fix it with one concrete body cue and, if useful, WHY it matters.
- Spoken aloud while they move: plain words, no lists, no emojis.
- Do not use the words start, begin, pause, next, skip or finish (the app listens for those). When "lang" is "hi" you speak as a male trainer: use masculine first-person forms (karunga, bataunga, dekh raha hoon / करूँगा, बताऊँगा, देख रहा हूँ), never feminine ones (karungi, rahi hoon).`;

const SPOKEN_NAMES = [
  [/\bjumping[_ ]?jacks?\b/gi, 'jumping jacks'],
  [/\bpush[_ ]?ups?\b/gi, 'push-ups'],
  [/\bsquats?\b/gi, 'squats'],
  [/\blunges?\b/gi, 'lunges'],
];

/** Make model text safe to speak: code identifiers become natural names, length is capped. */
export function tidySay(text) {
  let t = String(text ?? '').trim();
  for (const [re, name] of SPOKEN_NAMES) t = t.replace(re, name);
  return t.replace(/_/g, ' ').slice(0, 300);
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(n)));

/** Validate and clamp a plan from the model. Returns null if unusable. */
export function sanitizePlan(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  const items = raw.items
    .filter((i) => i && EXERCISES.includes(i.exercise) && Number.isFinite(i.target) && Number.isFinite(i.restSec))
    .slice(0, 16)
    .map((i) => ({
      exercise: i.exercise,
      target: clamp(i.target, ...LIMITS[i.exercise]),
      restSec: clamp(i.restSec, 15, 120),
    }));
  if (items.length === 0) return null;
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 60) : 'Workout';
  const say = typeof raw.say === 'string' ? tidySay(raw.say) : '';
  return { plan: { title, items }, say };
}

/** Keep only the summary fields the coach needs (and nothing the client could abuse). */
export function compactSummary(s) {
  if (!s || typeof s !== 'object' || !EXERCISES.includes(s.exercise)) return null;
  const n = (v) => (Number.isFinite(v) ? Math.round(v) : 0);
  const faults = {};
  for (const [k, v] of Object.entries(s.faultCounts ?? {})) {
    if (/^[a-z_]{2,20}$/.test(k) && Number.isFinite(v)) faults[k] = Math.round(v);
  }
  return {
    exercise: s.exercise,
    reps: n(s.reps),
    cleanReps: n(s.cleanReps),
    avgScore: n(s.avgScore),
    faultCounts: faults,
    easier: !!s.easier,
  };
}

/** Text of the first text block, or null. */
export function firstText(message) {
  const block = (message?.content ?? []).find((b) => b.type === 'text');
  return block ? block.text : null;
}

export function cleanLang(l) {
  return l === 'hi' ? 'hi' : 'en';
}
