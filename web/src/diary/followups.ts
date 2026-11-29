// Follow-up questions while logging food. The goal is a number you can trust without a quiz, so a question is
// asked only when ALL of these hold:
//   1. the answer moves the calories by about 60 kcal or more,
//   2. it was not said and cannot be inferred (nothing in the sentence, no remembered habit),
//   3. it is the most useful one: at most MAX_STEPS per meal, in order of how much it matters.
// Every question can be answered in a word, and "skip" / "bas" goes straight to the confirmation.
//
// Asked:   which one (two foods that sound alike: plain or masala dosa), how much (amount not said, one
//          question for several foods), ghee on roti (asked once, then remembered).
// Always asked when not said: which meal (breakfast, lunch, snacks, dinner). It comes first and does not count
//          toward MAX_STEPS; the time of day is only a guess and logging to the wrong meal annoys people.
// Not asked on purpose: sugar in chai, oil in a sabzi, boiled or fried egg, brand, water amounts (a glass is the default).
import type { Meal, Parsed, ParsedItem } from './api';
import { DONT_KNOW, type Lang } from './replies';

export type FoodPending = Extract<Parsed, { intent: 'log_food' }>;
export type Step = { kind: 'meal' } | { kind: 'choice'; idx: number } | { kind: 'amount'; idx: number[] } | { kind: 'ghee' };
export type GheePref = 'ghee' | 'dry';

export const MIN_KCAL = 60;
export const MAX_STEPS = 2;

/** The sentence already says what is on the roti (or that nothing is). */
export const GHEE_SAID = /ghee|घी|\boil\b|\btel\b|तेल|butter|makhan|मक्खन|sukh[ia]|dry|plain|bina|without|बिना|सूख/i;
export const SKIP = /(?:^|\s)(?:skip|bas|jaane do|jane do|rehne do|chhod|chod|छोड़ो|छोड़|रहने दो|जाने दो|बस)(?:\s|$)/i;
export const CANCEL = /(?:^|\s)(?:cancel|never ?mind|forget it|mat karo|mat add|nahi chahiye|कैंसल|रद्द|मत करो|मत जोड़ो)(?:\s|$)/i;
const LITTLE = /thod[aei]|little|kam\b|small|chhot[aei]|halk[aei]|थोड़|कम\b|छोट/i;
const LOTS = /zyada|jyada|bahut|more|extra|large|big|full|lots|ज़्यादा|ज्यादा|बहुत|बड़ा/i;
const WITH_GHEE = /ghee|घी|haan|\bha\b|yes|yeah|with|saath|साथ|thod[aei]|little|zyada|jyada|butter|oil|\btel\b|हाँ|हां|हा\b|तेल/i;
const NO_GHEE = /nahi|nahin|\bno\b|bina|without|dry|sukh[ia]|plain|नहीं|नही|बिना|सूख/i;

// Same meal words as the diary parser, plus the spellings speech-to-text produces ("ब्रेक फास्ट", "brekfast").
// Checked in this order: "शाम के नाश्ते" (an evening snack) and "morning snack" are snacks, not breakfast.
const MEAL_WORDS: [Meal, RegExp][] = [
  ['snacks', /\b(snack|snacks|snaks|shaam|evening|tea ?time)\b|स्नै?क्स?|स्नेक्स?|शाम/i],
  ['dinner', /\b(dinner|raat|supper|night)\b|डिनर|रात/i],
  ['lunch', /\b(lunch|dopahar|afternoon)\b|लंच|दोपहर/i],
  ['breakfast', /\b(brek?\s?fast|break\s?fast|brekky|nashta|nashte|naashta|naashte|nasta|subah|morning)\b|नाश्ता|नाश्ते|नास्ता|ब्रेक\s?फ़?ास्ट|ब्रेकफस्ट|ब्रेकफर्स्ट|सुबह/i],
];
/** The meal named in a sentence ("lunch", "raat ko", "नाश्ते में"), or null. Words only: "4" is not a meal here. */
export function mealIn(text: string): Meal | null {
  return MEAL_WORDS.find(([, re]) => re.test(text))?.[0] ?? null;
}
/** The meal named in a sentence or an answer ("lunch", "raat ko", or a bare "1" = breakfast), or null. */
export function readMeal(text: string): Meal | null {
  const hit = mealIn(text);
  if (hit) return hit;
  const n = /^\s*([1-4])\s*[.!]?\s*$/.exec(text); // only a bare "4" is an option number; "4 parathe" is not
  return n ? (['breakfast', 'lunch', 'snacks', 'dinner'] as Meal[])[Number(n[1]) - 1] : null;
}

/** "breakfast mein add karde" with no food in it: the meal is named, the food comes next. */
const ADDISH = /(?:^|\s)(?:add|jod|jodo|daal|dal do|dalo|log|likh|likho|karde|kar do|kar de|karo|rakho|एड|ऐड|जोड़|डाल|लिख|कर दे|कर दो|करदे|करो)/i;
export function isMealOnly(text: string): boolean {
  const words = text.trim().split(/\s+/);
  return words.length <= 7 && !/\d|\?/.test(text) && mealIn(text) !== null && ADDISH.test(text.toLowerCase());
}

export function mealNotedText(meal: Meal, lang: Lang): string {
  const hi: Record<Meal, string> = { breakfast: 'नाश्ते', lunch: 'दोपहर के खाने', dinner: 'रात के खाने', snacks: 'स्नैक्स' };
  return t3(lang, `Okay, ${meal}. What did you have?`, `Theek hai, ${meal}. Kya khaya?`, `ठीक है, ${hi[meal]} में। क्या खाया?`);
}

const norm = (s: string) => s.toLowerCase().replace(/[.,!?।"'()/]/g, ' ').replace(/\s+/g, ' ').trim();

/** Which questions to ask for this meal, most useful first. Empty means just confirm. */
export function plan(p: FoodPending, text: string, rotiGhee?: GheePref, recentMeal?: Meal | null): Step[] {
  const steps: Step[] = [];
  p.items.forEach((i, idx) => {
    if (i.foodId && !i.confident && (i.alternatives?.length ?? 0) >= 2) steps.push({ kind: 'choice', idx });
  });
  const unsaid = p.items.flatMap((i, idx) => (i.foodId && i.hadAmount === false && (i.kcal ?? 0) >= MIN_KCAL ? [idx] : []));
  if (unsaid.length) steps.push({ kind: 'amount', idx: unsaid });
  const rotis = p.items.some((i) => i.foodId === 'roti');
  if (!rotiGhee && rotis && !p.items.some((i) => i.foodId === 'ghee') && !GHEE_SAID.test(text)) steps.push({ kind: 'ghee' });
  // Asked only when no meal was named in this sentence or a moment ago ("breakfast mein add karde", then the food).
  const meal: Step[] = readMeal(text) || recentMeal ? [] : [{ kind: 'meal' }];
  return [...meal, ...steps.slice(0, MAX_STEPS)];
}

/** Does the habit we remember (ghee on roti) apply to this sentence? */
export const wantsAutoGhee = (p: FoodPending, text: string, pref?: GheePref) =>
  pref === 'ghee' && p.items.some((i) => i.foodId === 'roti') && !p.items.some((i) => i.foodId === 'ghee') && !GHEE_SAID.test(text);

const t3 = (lang: Lang, en: string, hl: string, hi: string) => (lang === 'en' ? en : lang === 'hl' ? hl : hi);
const name = (i: ParsedItem, lang: Lang) => (lang === 'hi' ? i.nameHi ?? i.name : i.name) ?? '';
const shortName = (i: ParsedItem, lang: Lang) => name(i, lang).split(/[/(]/)[0].trim();

function howMuchHint(i: ParsedItem, lang: Lang): string {
  const unit = i.unit ?? 'piece';
  if (unit === 'piece') return t3(lang, 'For example 2.', 'Jaise 2.', 'जैसे 2।');
  const w: Record<string, [string, string, string]> = {
    katori: ['one bowl or half a bowl', 'ek katori ya aadhi katori', 'एक कटोरी या आधी कटोरी'],
    plate: ['a full plate or half', 'poori plate ya aadhi', 'पूरी प्लेट या आधी'],
    glass: ['one glass or half', 'ek glass ya aadha', 'एक गिलास या आधा'],
    handful: ['a handful, or say the grams', 'ek mutthi ya gram mein', 'एक मुट्ठी या ग्राम में'],
    scoop: ['one scoop, or say the grams', 'ek scoop ya gram mein', 'एक स्कूप या ग्राम में'],
  };
  const x = w[unit] ?? ['one serving or half', 'ek ya aadha', 'एक या आधा'];
  return t3(lang, `For example ${x[0]}.`, `Jaise ${x[1]}.`, `जैसे ${x[2]}।`);
}

export function questionText(step: Step, items: ParsedItem[], lang: Lang): string {
  if (step.kind === 'meal') return t3(lang,
    'Which meal should I add it to: breakfast, lunch, snacks or dinner?',
    'Kis meal mein add karun: breakfast, lunch, snacks ya dinner?',
    'किस मील में ऐड करूँ: ब्रेकफ़ास्ट, लंच, स्नैक्स या डिनर?');
  if (step.kind === 'choice') {
    const [a, b] = items[step.idx].alternatives!;
    const k = (x: { kcal?: number }) => (x.kcal ? ` (${x.kcal} kcal)` : '');
    return t3(lang,
      `Which one: ${a.name}${k(a)} or ${b.name}${k(b)}?`,
      `Kaun sa: ${a.name}${k(a)} ya ${b.name}${k(b)}?`,
      `कौन सा: ${a.name}${k(a)} या ${b.name}${k(b)}?`);
  }
  if (step.kind === 'amount') {
    if (step.idx.length === 1) {
      const i = items[step.idx[0]];
      return t3(lang, `How much ${shortName(i, lang)}? ${howMuchHint(i, lang)}`, `Kitni ${shortName(i, lang)}? ${howMuchHint(i, lang)}`, `कितनी ${shortName(i, lang)}? ${howMuchHint(i, lang)}`);
    }
    const names = step.idx.map((n) => shortName(items[n], lang)).join(', ');
    return t3(lang,
      `How much of each (${names})? Say it all at once, like "2 rotis, one bowl of dal".`,
      `Har ek kitna (${names})? Ek saath bol dijiye, jaise "2 roti, ek katori dal".`,
      `हर एक कितना (${names})? एक साथ बोल दीजिए, जैसे "2 रोटी, एक कटोरी दाल"।`);
  }
  return t3(lang,
    'Roti with ghee, or dry? Say "with ghee", "a little ghee" or "dry". I will remember it.',
    'Roti ghee ke saath ya sukhi? Boliye "ghee ke saath", "thoda ghee" ya "sukhi". Main yaad rakhungi.',
    'रोटी घी के साथ या सूखी? बोलिए "घी के साथ", "थोड़ा घी" या "सूखी"। मैं याद रखूँगी।');
}

export function retryText(step: Step, lang: Lang): string {
  if (step.kind === 'meal') return t3(lang, 'Sorry, breakfast, lunch, snacks or dinner?', 'Maaf kijiye, breakfast, lunch, snacks ya dinner?', 'माफ़ कीजिए, ब्रेकफ़ास्ट, लंच, स्नैक्स या डिनर?');
  if (step.kind === 'ghee') return t3(lang, 'Sorry, with ghee or dry?', 'Maaf kijiye, ghee ke saath ya sukhi?', 'माफ़ कीजिए, घी के साथ या सूखी?');
  if (step.kind === 'choice') return t3(lang, 'Sorry, the first one or the second one?', 'Maaf kijiye, pehla ya doosra?', 'माफ़ कीजिए, पहला या दूसरा?');
  return t3(lang, 'Sorry, how much? Or say skip.', 'Maaf kijiye, kitna? Ya bolein skip.', 'माफ़ कीजिए, कितना? या बोलिए skip।');
}

/** "Still waiting": the meal is kept when the sentence was not yes, no or a correction. */
export function stillWaitingText(p: FoodPending, lang: Lang): string {
  const kcal = Math.round(p.items.reduce((s, i) => s + (i.kcal ?? 0), 0));
  return t3(lang,
    `Sorry, I didn't catch that. Add the ${kcal} calories? Say yes or cancel.`,
    `Maaf kijiye, samajh nahi aaya. ${kcal} calories add kar du? Yes ya cancel.`,
    `माफ़ कीजिए, समझ नहीं आया। ${kcal} कैलोरी जोड़ दूँ? यस या कैंसल।`);
}

/** 0 = first option, 1 = second, null = unclear. Understands "1/first/pehla", "2/second/dusra", or a word of the name. */
export function readChoice(answer: string, alts: { name: string }[]): 0 | 1 | null {
  const a = norm(answer);
  if (/(?:^|\s)(?:1|one|first|pehla|pehli|pahla|ek|पहला|पहली|एक)(?:\s|$)/.test(a)) return 0;
  if (/(?:^|\s)(?:2|two|second|dusra|doosra|dusri|do|दूसरा|दूसरी|दो)(?:\s|$)/.test(a)) return 1;
  const words = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length > 2));
  const mine = words(a);
  const score = alts.slice(0, 2).map((x) => [...words(x.name)].filter((w) => mine.has(w)).length);
  if (score[0] === score[1]) return null;
  return score[0] > score[1] ? 0 : 1;
}

/** with ghee / dry / skip (not sure: no ghee, and nothing remembered) / null (unclear). */
export function readGhee(answer: string): GheePref | 'skip' | null {
  const a = norm(answer);
  if (DONT_KNOW.test(a)) return 'skip';
  if (NO_GHEE.test(a)) return /(?:^|\s)(?:haan|yes|ha|हाँ|हां|हा)(?:\s|$)/.test(a) ? 'ghee' : 'dry';
  if (WITH_GHEE.test(a)) return 'ghee';
  return null;
}

/** The phrase the rule parser reads to price the ghee: half a teaspoon a roti, less or more when asked. */
export function gheePhrase(answer: string, rotis: number): string {
  if (/\d|\bek\b|\bdo\b|\bteen\b|एक|दो|तीन/i.test(answer)) return (/ghee|घी/i.test(answer) ? answer : `${answer} ghee`).replace(/\s+/g, ' ');
  const per = LITTLE.test(answer) ? 0.25 : LOTS.test(answer) ? 1 : 0.5;
  return `${Math.max(0.5, Math.round(rotis * per * 2) / 2)} tsp ghee`;
}

/** An amount said as a word ("thodi", "zyada") as a phrase for one food; null when it is a real quantity or unclear. */
export function vagueAmountPhrase(answer: string, i: ParsedItem): string | null {
  const unit = i.unit ?? 'piece';
  const n = LITTLE.test(answer) ? (unit === 'piece' ? 1 : 0.5) : LOTS.test(answer) ? (unit === 'piece' ? 3 : 2) : null;
  return n === null ? null : `${n} ${unit} ${i.name}`;
}

export const wantsDefault = (answer: string) => DONT_KNOW.test(norm(answer));

// ---- a walk, run or workout said without how long
const MOVE_WORD = /(?:^|\s)(?:walk|walked|run|ran|jog|jogged|jogging|cycling|cycled|swim|swam|yoga|gym|workout|exercise|वॉक|दौड़|साइकिलिंग|योग|जिम|कसरत)(?:\s|$)/i;
const DONE_WORD = /(?:^|\s)(?:kiya|kari|kiye|ki|gaya|gayi|gya|did|went|done|completed|finished|किया|कर ली|की|गया|गई)(?:\s|$)/i;
/** "walk kiya": clearly done, but nothing says for how long (and it is not a question). */
export const isExerciseWithoutMinutes = (text: string) =>
  MOVE_WORD.test(text) && DONE_WORD.test(text) && !/\d|\?|ghant|hour|minute|min\b|घंट|मिनट|set|rep/i.test(text);

export const minutesQuestion = (lang: Lang) =>
  t3(lang, 'How long, in minutes? Or say skip.', 'Kitne minute? Ya bolein skip.', 'कितने मिनट? या बोलिए skip।');

// ---- the remembered habit (asked once, then applied quietly; the confirmation always lists the ghee)
const KEY = 'bolo.prefs.rotiGhee';
export function getRotiGhee(): GheePref | undefined {
  try { const v = localStorage.getItem(KEY); return v === 'ghee' || v === 'dry' ? v : undefined; } catch { return undefined; }
}
export function setRotiGhee(v: GheePref) {
  try { localStorage.setItem(KEY, v); } catch { /* storage blocked: asked again next time */ }
}

export const rotiCount = (items: ParsedItem[]) => items.filter((i) => i.foodId === 'roti').reduce((s, i) => s + (i.qty ?? 1), 0);
