import { MEALS, type Diary, type Entry, type Meal, type Parsed, type ParsedItem } from './api';

// What the coach says back, in the user's chosen coach language.
//  'en' = English (the default).
//  'hl' = Hinglish in Latin letters (typed or said in Latin script); an Indian-English voice reads it well.
//  'hi' = Hinglish in Devanagari (said in Hindi script); a Hindi voice reads it properly.
// Pure functions, so all the wording lives here.
export type Lang = 'en' | 'hl' | 'hi';
/** Hinglish reply script for a sentence: Devanagari if the user used it, else Latin. */
export const langOf = (text: string): Lang => (/[ऀ-ॿ]/.test(text) ? 'hi' : 'hl');

const QTY: Record<Lang, Record<number, string>> = {
  en: { 0.5: 'half', 1.5: 'one and a half', 2.5: 'two and a half' },
  hl: { 0.5: 'aadha', 1.5: 'dedh', 2.5: 'dhai' },
  hi: { 0.5: 'आधा', 1.5: 'डेढ़', 2.5: 'ढाई' },
};
export const qtyWord = (n: number, lang: Lang = 'en') => QTY[lang][n] ?? String(n);

const UNIT_HI: Record<string, string> = {
  katori: 'कटोरी', glass: 'गिलास', cup: 'कप', plate: 'प्लेट', tbsp: 'चम्मच', tsp: 'छोटा चम्मच',
  scoop: 'स्कूप', handful: 'मुट्ठी', g: 'ग्राम', ml: 'मिलीलीटर', l: 'लीटर', bottle: 'बोतल',
};
const UNIT_EN: Record<string, string> = { katori: 'bowl', tbsp: 'tablespoon', tsp: 'teaspoon' };
const unitWord = (unit: string, lang: Lang) => (lang === 'hi' ? UNIT_HI[unit] ?? unit : lang === 'en' ? UNIT_EN[unit] ?? unit : unit);
const MEAL: Record<Lang, Record<string, string>> = {
  en: { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snacks: 'snacks' },
  hl: { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snacks: 'snacks' },
  hi: { breakfast: 'नाश्ते', lunch: 'दोपहर के खाने', dinner: 'रात के खाने', snacks: 'स्नैक्स' },
};
const MOVE_HI: Record<string, string> = {
  walk: 'वॉक', run: 'दौड़', cycling: 'साइकिलिंग', swim: 'तैराकी', yoga: 'योग', gym: 'जिम',
  pushup: 'पुशअप', squat: 'स्क्वाट', pullup: 'पुलअप', curl: 'कर्ल', press: 'प्रेस', lunge: 'लंज', plank: 'प्लैंक', situp: 'सिटअप',
};

const t3 = (lang: Lang, en: string, hl: string, hi: string) => (lang === 'en' ? en : lang === 'hl' ? hl : hi);

export const PHRASE = {
  cancel: { en: 'Okay, cancelled.', hl: 'Theek hai, cancel kar diya.', hi: 'ठीक है, रद्द कर दिया।' },
  undo: { en: 'Removed the last entry.', hl: 'Last entry hata di.', hi: 'आखिरी एंट्री हटा दी।' },
  bye: { en: 'No problem! Just speak up whenever you need me.', hl: 'Koi baat nahi! Jab zarurat ho, bas bol dena.', hi: 'कोई बात नहीं! जब ज़रूरत हो, बस बोल देना।' },
  unknown: {
    en: 'I didn\'t catch that. Try something like: "2 rotis and a bowl of dal".',
    hl: 'Samajh nahi aaya. Jaise bolein: "2 roti aur ek katori dal".',
    hi: 'समझ नहीं आया। ऐसे बोलिए: "दो रोटी और एक कटोरी दाल"।',
  },
  nothingWaiting: {
    en: 'Nothing is waiting to be added. Tell me what you ate, like "2 rotis and dal".',
    hl: 'Abhi kuch add karne ko nahi hai. Bataiye kya khaya, jaise "2 roti aur dal".',
    hi: 'अभी जोड़ने के लिए कुछ नहीं है। बताइए क्या खाया, जैसे "दो रोटी और दाल"।',
  },
  added: { en: "That's already added.", hl: 'Wo already add ho gaya.', hi: 'वो पहले ही जुड़ चुका है।' },
  error: { en: 'Something went wrong. Please try again.', hl: 'Kuch gadbad ho gayi, dobara try karein.', hi: 'कुछ गड़बड़ हो गई, दोबारा कोशिश कीजिए।' },
} as const;

const itemText = (i: ParsedItem, lang: Lang) => {
  const q = qtyWord(i.qty ?? 1, lang);
  const unit = i.unit && i.unit !== 'piece' ? ` ${unitWord(i.unit, lang)}` : '';
  return `${q}${unit} ${lang === 'hi' ? i.nameHi ?? i.name : i.name}`;
};

export function confirmText(p: Extract<Parsed, { intent: 'log_food' }>, lang: Lang): string {
  const kcal = Math.round(p.items.reduce((s, i) => s + (i.kcal ?? 0), 0));
  const list = p.items.map((i) => itemText(i, lang)).join(lang === 'hi' ? ' और ' : ', ');
  const meal = MEAL[lang][p.meal];
  return t3(lang,
    `${list}. That's ${kcal} calories. Shall I add it to ${meal}?`,
    `${list}. Total ${kcal} calories. Kya ise ${meal} mein add kar doon?`,
    `${list}। कुल ${kcal} कैलोरी। क्या इसे ${meal} में ऐड कर दूँ?`);
}

export function askAgainText(i: ParsedItem, lang: Lang): string {
  const [a, b] = i.alternatives;
  if (!i.foodId) return t3(lang, `I couldn't find "${i.raw}" in my food list. Please say it again.`, `"${i.raw}" mere database mein nahi mila. Dobara bolein.`, `"${i.raw}" मुझे डेटाबेस में नहीं मिला। दोबारा बोलिए।`);
  const name = (x: { id: string; name: string }) => x.name;
  if (b) return t3(lang, `I'm not sure about "${i.raw}". ${name(a)} or ${name(b)}? Please say it again.`, `Mujhe "${i.raw}" pakka samajh nahi aaya. ${name(a)} ya ${name(b)}? Dobara bolein.`, `मुझे "${i.raw}" पक्का समझ नहीं आया। ${name(a)} या ${name(b)}? दोबारा बोलिए।`);
  return t3(lang, `Did you mean ${name(a)}? Please say the full name again.`, `Kya aap ${name(a)} keh rahe hain? Dobara poora naam bolein.`, `क्या आप ${name(a)} कह रहे हैं? पूरा नाम दोबारा बोलिए।`);
}

/** A food that is not in the list, and no AI key to estimate it: say why, and where to add it by hand. */
export function noKeyFoodText(raw: string, lang: Lang): string {
  return t3(lang,
    `"${raw}" isn't in my food list, and the AI key is not set, so I can't estimate it. You can add it on the Foods tab.`,
    `"${raw}" mere food list mein nahi hai, aur AI key set nahi hai, isliye andaza nahi laga sakti. Foods tab mein khud add kar sakte hain.`,
    `"${raw}" मेरी फ़ूड लिस्ट में नहीं है, और AI key सेट नहीं है, इसलिए अंदाज़ा नहीं लगा सकती। Foods टैब में ख़ुद ऐड कर सकते हैं।`);
}

/** A mixed dish needs the AI to add up its parts; without a key, ask for the parts as separate foods. */
export function noKeyDishText(name: string, lang: Lang): string {
  return t3(lang,
    `The AI key is not set, so I can't work out a whole ${name}. Tell me its parts as foods instead, like "1 bowl paneer and 1 spoon olive oil", and I'll add those.`,
    `AI key set nahi hai, isliye poore ${name} ka andaza nahi laga sakti. Iske hisse alag se boliye, jaise "1 katori paneer aur 1 chammach olive oil", main woh add kar dungi.`,
    `AI key सेट नहीं है, इसलिए पूरे ${name} का अंदाज़ा नहीं लगा सकती। इसके हिस्से अलग से बोलिए, जैसे "1 कटोरी पनीर और 1 चम्मच ऑलिव ऑयल", मैं वो ऐड कर दूँगी।`);
}

/** The server's answer when an AI step was asked for but no key is configured. */
export const NO_AI_KEY = /no AI key|key not set/i;

/** Foods that were not understood, said before the confirmation for the ones that were. */
export function skippedText(bad: ParsedItem[], lang: Lang): string {
  const names = bad.map((b) => `"${b.raw}"`).join(', ');
  return t3(lang, `I couldn't find ${names} in my food list, so I'm skipping it.`, `${names} mere database mein nahi mila, usse chhod raha hu.`, `${names} मेरे डेटाबेस में नहीं मिला, इसे छोड़ रहा हूँ।`);
}

const entryText = (e: Entry, lang: Lang) => {
  const unit = e.unit !== 'piece' ? ` ${unitWord(e.unit, lang)}` : '';
  return `${qtyWord(e.qty, lang)}${unit} ${lang === 'hi' ? e.nameHi ?? e.name : e.name}`;
};

/** "What did I eat?": read straight from the log, for one meal if named, else the whole day. Nothing is guessed. */
export function diaryText(d: Diary, meal: Meal | undefined, lang: Lang): string {
  const meals = (meal ? [meal] : MEALS).filter((m) => d.meals[m].length);
  if (!meals.length) {
    if (!meal) return t3(lang, 'Nothing logged yet today.', 'Aaj abhi tak kuch log nahi hua.', 'आज अभी तक कुछ दर्ज नहीं हुआ।');
    return t3(lang, `Nothing logged for ${MEAL.en[meal]} yet today.`, `Aaj ${MEAL.hl[meal]} mein abhi tak kuch log nahi hua.`, `आज ${MEAL.hi[meal]} में अभी तक कुछ दर्ज नहीं हुआ।`);
  }
  const label = (m: Meal) => t3(lang, `For ${MEAL.en[m]}`, `${MEAL.hl[m]} mein`, `${MEAL.hi[m]} में`);
  const parts = meals.map((m) => `${label(m)}: ${d.meals[m].map((e) => entryText(e, lang)).join(', ')}`);
  const kcal = Math.round(meals.reduce((s, m) => s + d.meals[m].reduce((a, e) => a + e.kcal, 0), 0));
  return `${parts.join(lang === 'hi' ? '। ' : '. ')}${t3(lang, `. ${kcal} calories in total.`, `. Total ${kcal} calories.`, `। कुल ${kcal} कैलोरी।`)}`;
}

export function remainingText(d: Diary, lang: Lang): string {
  const k = Math.round(d.remaining.kcal);
  const p = Math.round(d.remaining.protein);
  if (lang === 'hi') {
    const cal = k >= 0 ? `आज ${k} कैलोरी बची हैं` : `आप सीमा से ${-k} कैलोरी ऊपर हैं`;
    return `${cal}। प्रोटीन ${p >= 0 ? `${p} ग्राम बाकी है` : `${-p} ग्राम ज़्यादा हो गया`}।`;
  }
  if (lang === 'hl') {
    const cal = k >= 0 ? `Aaj ${k} calories bachi hain` : `Aap limit se ${-k} calories upar hain`;
    return `${cal}. Protein ${p >= 0 ? `${p} gram baaki hai` : `${-p} gram zyada ho gaya`}.`;
  }
  const cal = k >= 0 ? `You have ${k} calories left today` : `You're ${-k} calories over your target`;
  return `${cal}. Protein: ${p >= 0 ? `${p} grams to go` : `${-p} grams over`}.`;
}

export function loggedText(p: Parsed, d: Diary, lang: Lang): string {
  switch (p.intent) {
    case 'log_water':
      return t3(lang, `Added ${p.ml} ml of water. ${d.water_ml} ml so far today.`, `${p.ml} ml paani add kar diya. Aaj ka total ${d.water_ml} ml.`, `${p.ml} मिलीलीटर पानी जोड़ दिया। आज कुल ${d.water_ml} मिलीलीटर।`);
    case 'log_exercise':
      if (p.kind === 'cardio') {
        return t3(lang,
          `Logged ${p.name}, ${p.minutes} minutes, about ${p.kcal} calories burned.`,
          `${p.name} ${p.minutes} minute, lagbhag ${p.kcal} calories burn. Add kar diya.`,
          `${MOVE_HI[p.name] ?? p.name} ${p.minutes} मिनट, लगभग ${p.kcal} कैलोरी जलीं। जोड़ दिया।`);
      }
      return t3(lang, `Logged ${p.name}: ${p.sets} sets of ${p.reps} reps.`, `${p.name}: ${p.sets} set, ${p.reps} reps add kar diye.`, `${MOVE_HI[p.name] ?? p.name}: ${p.sets} सेट, ${p.reps} रेप्स जोड़ दिए।`);
    default:
      return `${t3(lang, 'Added.', 'Add kar diya.', 'जोड़ दिया।')} ${remainingText(d, lang)}`;
  }
}

// \b does not work next to Devanagari, so word edges are spaces. Chrome hi-IN writes "हाँ" / "नहीं".
export const YES = new RegExp(
  '(?:^|\\s)(?:haan|han|haa|ha|yes|yeah|yep|yup|yea|sure|theek|thik|sahi|ok|okay|done|pakka|chalega|kar do|kar de|kar lo|karo|add|' +
    'de do|de dijiye|de dijie|jod do|jod de|jodo|jod dijiye|daal do|laga do|lagao|log|save|confirm|confirmed|go ahead|please|correct|right|accha|acha|' +
    'हाँ|हां|हा|जी|जी हाँ|जी हां|ठीक|सही|ओके|पक्का|चलेगा|चलो|बिल्कुल|करो|कर दो|कर दे|कर दें|कर लो|कर दीजिए|कर दीजिये|एड|ऐड|यस|हो गया|' +
    'दे दो|दे दीजिए|दे दीजिये|जोड़ दो|जोड़ दीजिए|जोड़ो|डाल दो|लगा दो|सेव|कन्फर्म|अच्छा)(?=\\s|$)',
  'i',
);
/**
 * A real "yes": yes-words and fillers only. "dal bhi add karo" has yes-words ("add", "karo") but also a food, so it
 * is a new request, not a confirmation. `meal` (the one waiting) is allowed as a filler: "yes, add it to lunch".
 */
const CONFIRM_FILLER = new Set((
  'it this that ise isko ye yeh wo woh is the to my diary mein me main list ab sab sabhi please plz pls ji kar karo kardo karna kijiye kijie do de lo le dijiye dijie dena ' +
  'ok okay haan han haa ha yes yeah yep yup yea add log save confirm confirmed bilkul sure done theek thik hai sahi pakka chalega correct right go ahead ' +
  'jod jodo daal laga lagao accha acha na toh bas abhi jaldi fir phir chalo chaliye boliye sir bhai yaar sorry ' +
  'हाँ हां हा जी ठीक सही ओके पक्का चलेगा चलो बिल्कुल करो कर दो दे दीजिए दीजिये जोड़ जोड़ो डाल लगा सेव कन्फर्म अच्छा एड ऐड यस हो गया है इसे इसको ये यह वो में मे लिस्ट डायरी प्लीज अब सब ना तो बस'
).split(' '));
const MEAL_WORDS: Record<string, string[]> = {
  breakfast: ['breakfast', 'nashta', 'nasta', 'नाश्ता', 'नाश्ते'], lunch: ['lunch', 'लंच'], dinner: ['dinner', 'डिनर'], snacks: ['snack', 'snacks', 'स्नैक', 'स्नैक्स'],
};
/** The words left once yes-words and fillers are removed ("hand add kar do" leaves "hand"). */
export const leftoverWords = (said: string, meal?: string): string[] => {
  const own = new Set(MEAL_WORDS[meal ?? ''] ?? []);
  return said.toLowerCase().split(/\s+/).filter(Boolean).filter((w) => !CONFIRM_FILLER.has(w) && !own.has(w));
};
export const isYes = (said: string, meal?: string): boolean => {
  if (NO.test(said) || !YES.test(said)) return false;
  const own = new Set(MEAL_WORDS[meal ?? ''] ?? []);
  return said.toLowerCase().split(/\s+/).filter(Boolean).every((w) => CONFIRM_FILLER.has(w) || own.has(w));
};

export const NO = /(?:^|\s)(?:nahi|nahin|nope|no|cancel|mat|galat|ruko|नहीं|नही|ना|मत|गलत|रुको|कैंसल|रद्द)(?=\s|$)/i;

/** Punctuation out, so "हाँ।" or "yes," still count: speech-to-text adds a full stop right after a word. */
export const plain = (t: string) => t.replace(/[.,!?।॥"'“”‘’:;]/g, ' ').replace(/\s+/g, ' ').trim();

// Words that can follow "no" / "cancel" without being a correction: "no, cancel it", "nahi rehne do", "mat karo yaar".
const FILLER = /^(?:it|that|this|please|pls|plz|thanks|thank you|ok|okay|now|for now|the order|the entry|everything|all|yaar|bhai|ji|isko|ise|ye|yeh|woh|wo|abhi|rehne do|rehne de|rahne do|karo|kar do|kijiye|करो|कर दो|रहने दो|इसे|ये|यह|अभी|जी)(?:\s|$)/i;

/** "ek gram dal nahi, ek katori dal" -> the part after the last "no": "ek katori dal". "no, cancel it" -> "". */
export function correctionOf(text: string): string {
  const re = new RegExp(NO.source, 'gi');
  let last: RegExpExecArray | null = null;
  for (let m = re.exec(text); m; m = re.exec(text)) last = m;
  let rest = last ? text.slice(last.index + last[0].length).trim() : '';
  for (let m = FILLER.exec(rest); m && m[0].length; m = FILLER.exec(rest)) rest = rest.slice(m[0].length).trim();
  return rest;
}

/** The AI's estimate for a food that is not in the list, read back before it is added (haan / nahi). */
export function estimateOfferText(f: { name: string; unit: string; grams: number; kcal: number; protein: number; carbs: number; fat: number }, lang: Lang, afterAsking: false | 'thanks' | 'typical' = false): string {
  const per = `1 ${f.unit} (${Math.round(f.grams)} g)`;
  const nums = `${Math.round(f.kcal)} kcal, ${Math.round(f.protein)} g protein, ${Math.round(f.carbs)} g carbs, ${Math.round(f.fat)} g fat`;
  if (afterAsking === 'typical') return t3(lang,
    `Okay, a typical ${f.name}, ${per}: about ${nums}. Shall I save it to your foods and log it?`,
    `Theek hai, ek normal ${f.name}, ${per}: lagbhag ${nums}. Kya ise aapke foods mein save karke log kar doon?`,
    `ठीक है, एक आम ${f.name}, ${per}: लगभग ${nums}। क्या इसे आपके फूड्स में सेव करके लॉग कर दूँ?`);
  if (afterAsking) return t3(lang,
    `Thanks! Your ${f.name}, ${per}: about ${nums}. Shall I save it to your foods and log it?`,
    `Thanks! Aapka ${f.name}, ${per}: lagbhag ${nums}. Kya ise aapke foods mein save karke log kar doon?`,
    `धन्यवाद! आपका ${f.name}, ${per}: लगभग ${nums}। क्या इसे आपके फूड्स में सेव करके लॉग कर दूँ?`);
  return t3(lang,
    `I don't have ${f.name} in my food list. My estimate for ${per}: ${nums}. Shall I add it to your foods and log it?`,
    `${f.name} mere food list mein nahi hai. Mera andaza, ${per}: ${nums}. Kya ise aapke foods mein jodkar log kar doon?`,
    `${f.name} मेरी फूड लिस्ट में नहीं है। मेरा अंदाज़ा, ${per}: ${nums}। क्या इसे आपके फूड्स में जोड़कर लॉग कर दूँ?`);
}

export function foodSkippedText(lang: Lang): string {
  return t3(lang, "Okay, I won't add it. You can add foods by hand in the Foods tab.", 'Theek hai, nahi jodunga. Foods tab mein aap khud bhi jod sakte hain.', 'ठीक है, नहीं जोड़ूँगा। Foods टैब में आप खुद भी जोड़ सकते हैं।');
}

export function bodyFatSavedText(bf: number, t: { ffmi: number; ffmi_normalized: number; lean_mass_kg: number } | null, lang: Lang): string {
  const more = t
    ? t3(lang, ` Your FFMI is ${t.ffmi} (normalised ${t.ffmi_normalized}) and lean mass ${t.lean_mass_kg} kg, now from your number instead of an estimate.`,
        ` Aapka FFMI ${t.ffmi} (normalised ${t.ffmi_normalized}) aur lean mass ${t.lean_mass_kg} kilo hai, ab aapke number se, andaze se nahi.`,
        ` आपका FFMI ${t.ffmi} (normalised ${t.ffmi_normalized}) और lean mass ${t.lean_mass_kg} किलो है, अब आपके नंबर से, अंदाज़े से नहीं।`)
    : t3(lang, ' It will be used once your setup is complete.', ' Setup poora hone par ye use hoga.', ' सेटअप पूरा होने पर यह इस्तेमाल होगा।');
  return t3(lang, `Saved: body fat ${bf}%.${more}`, `Save kar liya: body fat ${bf}%.${more}`, `सेव कर लिया: बॉडी फैट ${bf}%।${more}`);
}

/** Says what an undo removed (an entry, water or an exercise), by comparing the diary before and after. */
export function undoneText(before: Diary | null, after: Diary, lang: Lang): string {
  if (!before) return PHRASE.undo[lang];
  const ids = (d: Diary) => new Set(MEALS.flatMap((m) => d.meals[m].map((e) => e.id)));
  const left = ids(after);
  const food = MEALS.flatMap((m) => before.meals[m]).find((e) => !left.has(e.id));
  if (food) {
    const name = lang === 'hi' && food.nameHi ? food.nameHi : food.name;
    return t3(lang, `Removed ${name} (${Math.round(food.kcal)} kcal).`, `${name} (${Math.round(food.kcal)} kcal) hata diya.`, `${name} (${Math.round(food.kcal)} kcal) हटा दिया।`);
  }
  const ex = before.exercise.find((e) => !after.exercise.some((x) => x.id === e.id));
  if (ex) return t3(lang, `Removed the ${ex.name}.`, `${ex.name} hata diya.`, `${MOVE_HI[ex.name] ?? ex.name} हटा दिया।`);
  const ml = before.water_ml - after.water_ml;
  if (ml > 0) return t3(lang, `Removed ${ml} ml of water.`, `${ml} ml paani hata diya.`, `${ml} मिलीलीटर पानी हटा दिया।`);
  if (before.water_ml === after.water_ml && left.size === ids(before).size) return t3(lang, 'There is nothing to undo today.', 'Aaj hatane ko kuch nahi hai.', 'आज हटाने को कुछ नहीं है।');
  return PHRASE.undo[lang];
}

const PLURAL: Record<string, string> = { piece: 'pieces', plate: 'plates', glass: 'glasses', cup: 'cups', scoop: 'scoops', bottle: 'bottles', handful: 'handfuls', slice: 'slices', bowl: 'bowls' };
/** "3 piece" -> "3 pieces" on screen; katori, g, ml and spoons stay as they are. */
export const unitLabel = (qty: number, unit: string) => (qty > 1 ? PLURAL[unit] ?? unit : unit);

// ---- Mixed dishes: an "Italian salad" can be 150 or 600 kcal depending on what is in it, so ask before estimating.
const DISH_KINDS: [RegExp, string, [string, string, string]][] = [
  [/salad|सलाद/i, 'salad', ['lettuce or veggies, cheese, olives, and which dressing', 'veggies, cheese, olives, aur kaunsi dressing', 'सब्ज़ियाँ, चीज़, ऑलिव, और कौनसी ड्रेसिंग']],
  [/sandwich|sub|burger|सैंडविच|बर्गर/i, 'sandwich', ['the bread, the filling like paneer, egg or chicken, cheese, and mayo or butter', 'bread, filling jaise paneer, egg ya chicken, cheese, aur mayo ya butter', 'ब्रेड, भरावन जैसे पनीर, अंडा या चिकन, चीज़, और मेयो या बटर']],
  [/wrap|roll|frankie|burrito|taco|रोल/i, 'wrap', ['the filling, cheese, and the sauces', 'filling, cheese, aur sauces', 'भरावन, चीज़, और सॉस']],
  [/bowl|platter|बाउल/i, 'bowl', ['the base like rice or quinoa, the protein, and the sauces', 'base jaise rice ya quinoa, protein, aur sauces', 'बेस जैसे चावल या क्विनोआ, प्रोटीन, और सॉस']],
  [/pasta|noodles|पास्ता/i, 'pasta', ['the sauce (red, white or pesto), cheese, and veggies or chicken', 'sauce (red, white ya pesto), cheese, aur veggies ya chicken', 'सॉस (रेड, व्हाइट या पेस्तो), चीज़, और सब्ज़ी या चिकन']],
  [/smoothie|shake|शेक/i, 'smoothie', ['milk or water, the fruits, sugar or honey, and protein powder', 'doodh ya paani, fruits, cheeni ya shahad, aur protein powder', 'दूध या पानी, फल, चीनी या शहद, और प्रोटीन पाउडर']],
  [/pizza|पिज़्ज़ा|पिज्जा/i, 'pizza', ['the size, the crust, and the toppings', 'size, crust, aur toppings', 'साइज़, क्रस्ट, और टॉपिंग']],
];
const DISH_WORD = /(?:^|\s)((?:[a-zA-Zऀ-ॿ]+\s+){0,2}?(?:salad|sandwich|sub|burger|wrap|roll|frankie|burrito|taco|bowl|platter|pasta|noodles|smoothie|shake|pizza|सलाद|सैंडविच|बर्गर|रोल|पास्ता|शेक|पिज़्ज़ा|पिज्जा))(?=\s|$)/i;
/** Ingredients already said ("salad with feta and olives", "lettuce, tomato, cheese wala salad"): no need to ask. */
const HAS_INGREDIENTS = /\b(with|having|wala|wali|jisme|jis mein|mein .+ (?:dala|daala|tha|thi))\b|के साथ|वाला|वाली|जिसमें|,.*,/i;
const STOP_WORDS = /^(?:i|want|to|eat|have|had|ate|a|an|one|ek|1|2|bowl|plate|my|some|the|for|lunch|dinner|breakfast|mein|me|khana|khani|hai|kha|khaya|khayi)\s+/i;

/** "Italian salad" in a food the app does not know, and no ingredients said yet -> the dish name to ask about. */
export function mixedDish(raw: string, said: string): string | null {
  if (!DISH_KINDS.some(([re]) => re.test(raw)) || HAS_INGREDIENTS.test(said)) return null;
  const name = raw.trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}
/** "I want to eat Italian salad" (no food logged, just a plan to eat) -> "Italian salad". */
export function mixedDishIn(text: string): string | null {
  const m = DISH_WORD.exec(plain(text));
  if (!m || HAS_INGREDIENTS.test(text)) return null;
  let name = m[1];
  for (let s = name.replace(STOP_WORDS, ''); s !== name; s = name.replace(STOP_WORDS, '')) name = s;
  return name.trim();
}
export function ingredientsQuestion(name: string, lang: Lang): string {
  const kind = DISH_KINDS.find(([re]) => re.test(name)) ?? DISH_KINDS[0];
  const [en, hl, hi] = kind[2];
  return t3(lang,
    `What's in your ${name}? For example ${en}. A ${kind[1]} can be anywhere from light to very heavy, so this helps me get the calories right.`,
    `Aapke ${name} mein kya kya hai? Jaise ${hl}. Isse calories sahi niklengi.`,
    `आपके ${name} में क्या क्या है? जैसे ${hi}। इससे कैलोरी सही निकलेंगी।`);
}
/** Answers that mean "just a normal one". */
export const DONT_KNOW = /(?:^|\s)(?:pata nahi|nahi pata|don'?t know|dunno|not sure|normal|regular|typical|usual|simple|kuch bhi|any|पता नहीं|नॉर्मल|सामान्य)(?=\s|$)/i;

/** What the voice reads for a meal: short, because a long reading is when the next "yes" gets missed. The full list stays on screen. */
export function confirmSpeech(p: Extract<Parsed, { intent: 'log_food' }>, lang: Lang): string {
  if (p.items.length <= 2) return confirmText(p, lang);
  const kcal = Math.round(p.items.reduce((s, i) => s + (i.kcal ?? 0), 0));
  const n = p.items.length;
  const meal = MEAL[lang][p.meal];
  return t3(lang,
    `${n} items, ${kcal} calories. Add to ${meal}? Yes or cancel.`,
    `${n} items, ${kcal} calories. ${meal} mein add kar du? Yes ya cancel.`,
    `${n} आइटम, ${kcal} कैलोरी। ${meal} में जोड़ दूँ? यस या कैंसल।`);
}
