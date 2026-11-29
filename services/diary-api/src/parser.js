// Rule-based Hinglish/English/Hindi parser: one spoken sentence -> a structured intent.
// No LLM and no key needed. Pure functions, so it is easy to test.
// Chrome's hi-IN speech recognition writes Hindi in Devanagari, so every table below holds
// both scripts. All keys and aliases go through normalise() so spelling variants line up.
import { FOODS, FOOD_BY_ID, defaultUnit, toGrams, nutrientsFor, foodsVersion } from './foods.js';

const DEV_DIGITS = '०१२३४५६७८९';

function normalise(text) {
  return String(text)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => DEV_DIGITS.indexOf(d))
    .replace(/़/g, '') // nukta: ड़ -> ड, ज़ -> ज
    .replace(/ँ/g, 'ं') // chandrabindu -> anusvara
    .replace(/[।॥]/g, ' ')
    .replace(/½/g, ' 0.5 ')
    .replace(/(\d+)\s*\/\s*(\d+)/g, (_, a, b) => ` ${Number(a) / Number(b)} `)
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[,;]/g, ' , ')
    .replace(/[^a-z0-9.\s,ऀ-ॿ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const keyed = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [normalise(k), v]));
const words = (list) => new Set(list.map(normalise));

const NUM = keyed({
  ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, chhah: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
  aadha: 0.5, aadhi: 0.5, half: 0.5, dedh: 1.5, derh: 1.5, dhai: 2.5,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  आधा: 0.5, आधी: 0.5, आधे: 0.5, डेढ़: 1.5, ढाई: 2.5,
});

const UNITS = keyed({
  katori: 'katori', bowl: 'katori', vati: 'katori', glass: 'glass', gilas: 'glass', glas: 'glass',
  cup: 'cup', plate: 'plate', piece: 'piece', pieces: 'piece', pcs: 'piece', pc: 'piece',
  slice: 'piece', slices: 'piece', tbsp: 'tbsp', tablespoon: 'tbsp', chammach: 'tbsp',
  tsp: 'tsp', teaspoon: 'tsp', scoop: 'scoop', handful: 'handful', mutthi: 'handful',
  g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', ml: 'ml', l: 'l', litre: 'l', liter: 'l',
  bottle: 'bottle',
  कटोरी: 'katori', कटोरा: 'katori', कटोरे: 'katori', वाटी: 'katori', बाउल: 'katori',
  गिलास: 'glass', ग्लास: 'glass', कप: 'cup', प्लेट: 'plate',
  पीस: 'piece', स्लाइस: 'piece', टुकड़ा: 'piece', टुकड़े: 'piece', चम्मच: 'tbsp',
  स्कूप: 'scoop', मुट्ठी: 'handful', ग्राम: 'g', ग्राम्स: 'g', ग्रा: 'g',
  मिली: 'ml', मिलीलीटर: 'ml', एमएल: 'ml', लीटर: 'l', बोतल: 'bottle',
});

const STOP = words([
  'aaj', 'abhi', 'maine', 'mene', 'mujhe', 'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'kha', 'khaya',
  'khayi', 'khaye', 'li', 'liya', 'piya', 'pi', 'pee', 'hai', 'tha', 'thi', 'the', 'please',
  'plz', 'karo', 'kar', 'kiya', 'diya', 'dena', 'de', 'add', 'log', 'a', 'an', 'the', 'of', 'had',
  'ate', 'i', 'my', 'for', 'in', 'with', 'subah', 'raat', 'dopahar', 'shaam', 'breakfast',
  'nashta', 'naashta', 'nasta', 'lunch', 'dinner', 'snack', 'snacks', 'supper', 'sath', 'saath',
  'आज', 'अभी', 'मैंने', 'मुझे', 'में', 'मे', 'का', 'की', 'के', 'को', 'खा', 'खाया', 'खाई', 'खाये',
  'bhai', 'yaar', 'bata', 'batao', 'hogi', 'hoga', 'kitni', 'kitna', 'calorie', 'calories',
  'भाई', 'यार', 'बता', 'बताओ', 'होगी', 'होगा', 'कितनी', 'कितना', 'कैलोरी', 'कैलोरीज',
  'खाए', 'खाली', 'लिया', 'ली', 'पिया', 'पी', 'पीया', 'है', 'था', 'थी', 'थे', 'कृपया', 'करो', 'कर',
  'किया', 'दिया', 'दे', 'डाल', 'एड', 'ऐड', 'लॉग', 'सुबह', 'रात', 'दोपहर', 'शाम', 'नाश्ता', 'नाश्ते',
  'नास्ता', 'ब्रेकफास्ट', 'लंच', 'डिनर', 'स्नैक', 'स्नैक्स', 'साथ', 'से', 'ने', 'भी',
]);

const MEALS = [
  ['breakfast', /\b(breakfast|nashta|nashte|naashta|naashte|nasta|subah)\b|(?:^|\s)(?:नाश्ता|नाश्ते|नास्ता|ब्रेकफास्ट|सुबह)(?=\s|$)/],
  ['lunch', /\b(lunch|dopahar)\b|(?:^|\s)(?:लंच|दोपहर)(?=\s|$)/],
  ['dinner', /\b(dinner|raat|supper)\b|(?:^|\s)(?:डिनर|रात)(?=\s|$)/],
  ['snacks', /\b(snack|snacks|shaam)\b|(?:^|\s)(?:स्नैक|स्नैक्स|शाम)(?=\s|$)/],
];

const UNDO = /\b(undo|hatao|hata do|delete|remove|galat|cancel last)\b|हटाओ|हटा दो|हटा दीजिए|डिलीट|गलत/;
const REMAINING = /kitna bacha|kitni bachi|bacha hai|bachi hai|remaining|left|कितना बचा|कितनी बची|कितने बचे|बचा है|बची है|बाकी कितना/;
// "kitni calorie hogi" is a question about the foods named with it; only with no food is it "what is left".
const CALORIE_Q = /kitni calorie|how many calories|कितनी कैलोरी/;
// Without a model, only a plain farewell ends the chat. "bas" (only / enough) and "ho gaya" (done) are ambiguous
// in normal talk, so they are left to the model, which can judge them from the conversation. Speech-to-text often
// turns "bhai" into "Wayne" or "buy", so one word after the farewell is allowed.
const GOODBYE = /^(?:ok |okay |achha |accha |अच्छा )?(?:thanks|thank you|thankyou|thx|shukriya|shukria|dhanyavad|dhanyawad|dhanyavaad|bye|goodbye|good bye|धन्यवाद|शुक्रिया|थैंक्स|थैंक यू|बाय)(?: \S+)?$/;

// "what did I eat (in breakfast)?": a question about the diary, not about what is left.
const DIARY_Q = /kya khaya|kya kha liya|what did i (eat|have)|what have i (eaten|had)|क्या खाया|क्या खा लिया/;
const WATER = /\b(paani|pani|water)\b|(?:^|\s)(?:पानी|वाटर)(?=\s|$)/;
const WATER_WORDS = words(['paani', 'pani', 'water', 'पानी', 'वाटर']);
const NOT_WATER = /coconut|nariyal|नारियल/;

const MET = { walk: 3.5, run: 8.5, cycling: 7, swim: 6, yoga: 2.5, gym: 5 };
const CARDIO = Object.fromEntries(Object.entries({
  walk: ['walk', 'walking', 'tehla', 'tehlna', 'chala', 'chalna', 'वॉक', 'वाक', 'वॉकिंग', 'टहल', 'टहलना'],
  run: ['run', 'running', 'jog', 'jogging', 'daud', 'dauda', 'रन', 'रनिंग', 'जॉगिंग', 'दौड़', 'दौड़ा'],
  cycling: ['cycling', 'cycle', 'साइकिल', 'साइक्लिंग'],
  swim: ['swim', 'swimming', 'tairna', 'स्विमिंग', 'तैराकी', 'तैरना'],
  yoga: ['yoga', 'योग', 'योगा'],
  gym: ['gym', 'workout', 'जिम', 'वर्कआउट'],
}).map(([k, v]) => [k, words(v)]));
const STRENGTH = {
  pushup: ['pushup', 'pushups', 'पुशअप', 'पुशअप्स', 'पुशप'],
  squat: ['squat', 'squats', 'स्क्वाट', 'स्क्वाट्स'],
  pullup: ['pullup', 'pullups', 'पुलअप', 'पुलअप्स'],
  curl: ['curl', 'curls', 'कर्ल'],
  press: ['press', 'प्रेस'],
  lunge: ['lunge', 'lunges', 'लंज'],
  plank: ['plank', 'प्लैंक'],
  situp: ['situp', 'situps', 'सिटअप', 'सिटअप्स'],
};
const STRENGTH_SETS = Object.fromEntries(Object.entries(STRENGTH).map(([k, v]) => [k, words(v)]));

const MIN_RE = /(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes|मिनट)(?=\s|$)/;
const HOUR_RE = /(\d+(?:\.\d+)?)\s*(?:hour|hours|ghanta|ghante|घंटा|घंटे)(?=\s|$)/;
const SETS_RE = /(\d+)\s*(?:set|sets|सेट|सेट्स)(?=\s|$)/;
const REPS_RE = /(\d+)\s*(?:rep|reps|रेप|रेप्स)(?=\s|$)/;
const KG_RE = /(\d+(?:\.\d+)?)\s*(?:kg|किलो)(?=\s|$)/;

// Food aliases, normalised once. Latin aliases are in foods.js next to the Devanagari ones.
let aliasCache = { version: -1, map: new Map() };
/** Normalised aliases per food id; rebuilt when a custom food is added or removed. */
function aliasesOf() {
  if (aliasCache.version !== foodsVersion) aliasCache = { version: foodsVersion, map: new Map(FOODS.map((f) => [f.id, f.aliases.map(normalise)])) };
  return aliasCache.map;
}

export { MET };

/**
 * Is every word of what was said about this food part of the food's own names? ("roti" yes; "roti ghee" no: ghee was
 * said but would be lost.) The fast path only trusts the rule parser when nothing the user said is left over.
 */
export function chunkCovered(item) {
  if (!item?.foodId) return false;
  const names = new Set((aliasesOf().get(item.foodId) ?? []).flatMap((a) => a.split(' ')));
  const words = normalise(item.raw ?? '').split(' ').filter(Boolean);
  return words.length > 0 && words.every((w) => names.has(w) || names.has(w.replace(/s$/, '')));
}

// Spoken "no" (Latin or Devanagari), for corrections like "ek gram dal nahi, ek katori dal".
const NO_RE = /(?:^|\s)(?:nahi|nahin|nope|no|cancel|mat|galat|ruko|नहीं|नही|ना|मत|गलत|रुको|कैंसल|रद्द)(?=\s|$)/g;

/** Does the sentence contain a spoken "no" (a correction marker)? */
export const hasNo = (input) => new RegExp(NO_RE.source).test(normalise(input));

/** Same food is replaced by the correction, a new food is added, the rest is kept. */
export function mergeItems(old, fixes) {
  const byId = new Map(fixes.map((f) => [f.foodId, f]));
  const kept = old.map((o) => byId.get(o.foodId) ?? o);
  return [...kept, ...fixes.filter((f) => !old.some((o) => o.foodId === f.foodId))];
}

export function mealForHour(hour) {
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 19) return 'snacks';
  return 'dinner';
}

function numberOf(tok) {
  if (/^\d+(\.\d+)?$/.test(tok)) return Number(tok);
  return tok in NUM ? NUM[tok] : null;
}

/** Pull quantity, unit and leftover words out of one chunk. */
function splitChunk(tokens) {
  const unitAt = tokens.findIndex((t) => UNITS[t]);
  const unit = unitAt >= 0 ? UNITS[tokens[unitAt]] : null;
  const nums = tokens.map(numberOf);
  // "ek moong dal 200 gram": the number right before the unit is the amount, not the first number said.
  const qty = unitAt > 0 && nums[unitAt - 1] !== null ? nums[unitAt - 1] : (nums.find((n) => n !== null) ?? null);
  const rest = tokens.filter((t, i) => i !== unitAt && nums[i] === null && !STOP.has(t));
  return { qty, unit, rest };
}

function aliasScore(toks, alias) {
  const at = alias.split(' ');
  if (` ${toks.join(' ')} `.includes(` ${alias} `)) return 10 + at.length * 2;
  const overlap = at.filter((t) => toks.includes(t)).length;
  return overlap ? (overlap / at.length) * 4 : 0;
}

const servingKcal = (food) => nutrientsFor(food, toGrams(food, 1, defaultUnit(food))).kcal;

function matchFoods(tokens) {
  // Try the words as spoken, and again with a trailing plural "s" stripped ("rotis", "eggs").
  const stemmed = tokens.map((t) => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t));
  return FOODS.map((food) => {
    const aliases = aliasesOf();
    const score = Math.max(...aliases.get(food.id).flatMap((a) => [aliasScore(tokens, a), aliasScore(stemmed, a)]));
    return { food, score };
  })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
}

function parseFoodChunk(tokens) {
  const { qty, unit, rest } = splitChunk(tokens);
  if (!rest.length) return null;
  const matches = matchFoods(rest);
  const raw = rest.join(' ');
  const hadAmount = qty !== null || unit !== null;
  // A single stray word shared with an alias ("mix" in "mix veg") is not a match.
  if (!matches.length || matches[0].score < 4) return { raw, foodId: null, confident: false, alternatives: [], hadAmount };

  const food = matches[0].food;
  // Confident only on a full alias match that beats the runner-up by at least one extra word.
  const confident = matches[0].score >= 6 && (!matches[1] || matches[0].score - matches[1].score >= 2);
  const q = qty ?? 1;
  let u = unit ?? defaultUnit(food);
  let grams = toGrams(food, q, u);
  if (grams == null) {
    u = defaultUnit(food);
    grams = toGrams(food, q, u);
  }
  return {
    raw,
    foodId: food.id,
    name: food.name,
    nameHi: food.nameHi,
    hadAmount,
    qty: q,
    unit: u,
    grams,
    ...nutrientsFor(food, grams),
    confident,
    // kcal of one default serving, so the app can ask "plain dosa (170) or masala dosa (350)?"
    alternatives: matches.slice(0, 3).map((m) => ({ id: m.food.id, name: m.food.name, kcal: servingKcal(m.food) })),
  };
}

function parseWater(tokens) {
  const { qty, unit } = splitChunk(tokens.filter((t) => !WATER_WORDS.has(t)));
  const per = { glass: 250, bottle: 500, cup: 240, l: 1000, ml: 1, g: 1 }[unit ?? 'glass'] ?? 250;
  return { intent: 'log_water', ml: Math.round((qty ?? 1) * per) };
}

function parseExercise(text, tokens) {
  const activity = Object.keys(CARDIO).find((k) => tokens.some((t) => CARDIO[k].has(t)));
  const minutes = MIN_RE.exec(text);
  const hours = HOUR_RE.exec(text);
  if (activity && (minutes || hours)) {
    const mins = minutes ? Number(minutes[1]) : Number(hours[1]) * 60;
    return { intent: 'log_exercise', kind: 'cardio', name: activity, minutes: mins, kcal: Math.round((MET[activity] * 70 * mins) / 60) };
  }
  const move = Object.keys(STRENGTH_SETS).find((k) => tokens.some((t) => STRENGTH_SETS[k].has(t)));
  if (move) {
    const word = tokens.find((t) => STRENGTH_SETS[move].has(t));
    const sets = SETS_RE.exec(text);
    const reps = REPS_RE.exec(text) ?? new RegExp(`(\\d+)\\s*${word}`).exec(text);
    const kg = KG_RE.exec(text);
    if (reps) {
      return {
        intent: 'log_exercise', kind: 'strength', name: move,
        sets: sets ? Number(sets[1]) : 1, reps: Number(reps[1]), weight: kg ? Number(kg[1]) : null,
      };
    }
  }
  return null;
}

/**
 * @param {string} input spoken or typed text (Latin or Devanagari)
 * @param {{hour?: number, pending?: {meal: string, items: object[]}}} [opts]
 *   hour of day (0-23) picks the default meal; pending is a meal waiting for confirmation, so
 *   "no, one katori dal" can fix just that item
 */
/** "pani puri", "nimbu pani", "water chestnut": a food whose own name contains a water word is a food, not a glass of water. */
function namesWaterFood(text, tokens) {
  const top = matchFoods(tokens)[0];
  if (!top || top.score < 6) return false;
  return top.food.aliases.some((a) => {
    const n = normalise(a);
    return n.split(' ').some((w) => WATER_WORDS.has(w)) && ` ${text} `.includes(` ${n} `);
  });
}

export function parseUtterance(input, opts = {}) {
  const text = normalise(input);
  const tokens = text.split(' ').filter(Boolean);
  if (!tokens.length) return { intent: 'unknown', text: input };

  if (GOODBYE.test(text.replace(/ , /g, ' ')) && !/\d/.test(text) && !(matchFoods(tokens)[0]?.score >= 6)) return { intent: 'end_chat' };

  if (opts.pending?.items?.length) {
    const nos = [...text.matchAll(NO_RE)];
    const last = nos.at(-1);
    const fix = last ? text.slice(last.index + last[0].length).trim() : '';
    if (fix) {
      const r = parseUtterance(fix, { hour: opts.hour });
      if (r.intent === 'log_food' && r.items.every((i) => i.foodId && i.confident)) {
        return { ...r, meal: opts.pending.meal, items: mergeItems(opts.pending.items, r.items) };
      }
    }
  }

  if (UNDO.test(text)) return { intent: 'undo' };
  if (REMAINING.test(text)) return { intent: 'query_remaining' };
  if (DIARY_Q.test(text)) {
    const meal = MEALS.find(([, re]) => re.test(text))?.[0];
    return meal ? { intent: 'query_diary', meal } : { intent: 'query_diary' };
  }
  if (WATER.test(text) && !NOT_WATER.test(text) && !namesWaterFood(text, tokens)) return parseWater(tokens);

  const ex = parseExercise(text, tokens);
  if (ex) return ex;

  const meal = MEALS.find(([, re]) => re.test(text))?.[0] ?? mealForHour(opts.hour ?? new Date().getHours());
  const chunks = text
    .split(/\s*,\s*|\s+(?:aur|and|plus|और|तथा)\s+/)
    .map((c) => parseFoodChunk(c.split(' ').filter(Boolean)))
    .filter(Boolean);
  if (!chunks.length) return { intent: 'unknown', text: input };
  if (CALORIE_Q.test(text) && !chunks.some((c) => c.foodId)) return { intent: 'query_remaining' };
  // Chatter with no food and no amount ("which language are you speaking") is not a meal.
  if (chunks.every((c) => !c.foodId && !c.hadAmount)) return { intent: 'unknown', text: input };
  return { intent: 'log_food', meal, items: chunks };
}

export { FOOD_BY_ID };
