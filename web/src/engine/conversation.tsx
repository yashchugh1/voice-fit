// One conversation for the whole app. Every sentence (spoken or typed) goes through here:
//  1. onboarding answers go to the coach's onboarding flow (age, height, weight, target weight);
//  2. a pending meal waits for "haan" / "nahi" / a correction;
//  3. the coach's instant safety check (emergency, off-topic, adult...) runs before anything else;
//  4. the diary brain decides: log food / water / exercise, undo, read the diary;
//  5. questions and chat go to the AI coach, which sees the real diary and the user's targets.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api as diaryApi, MEALS, type Diary, type Meal, type FoodEstimate, type History, type Parsed } from '../diary/api';
import { askAgainText, bodyFatSavedText, confirmSpeech, confirmText, isYes, leftoverWords, YES, estimateOfferText, foodSkippedText, correctionOf, diaryText, langOf, loggedText, NO, PHRASE, plain, remainingText, skippedText, undoneText, DONT_KNOW, ingredientsQuestion, mixedDish, mixedDishIn, NO_AI_KEY, noKeyDishText, noKeyFoodText, type Lang } from '../diary/replies';
import { CANCEL, SKIP, gheePhrase, isExerciseWithoutMinutes, isMealOnly, mealIn, mealNotedText, minutesQuestion, getRotiGhee, plan, questionText, readChoice, readMeal, readGhee, retryText, rotiCount, setRotiGhee, stillWaitingText, vagueAmountPhrase, wantsAutoGhee, wantsDefault, type FoodPending as AskPending, type Step } from '../diary/followups';
import { coachApi, localISO, type CoachMeal } from '../coach/api';
import { coachProfile, getProfile, goalsFrom, setProfile, useProfile, type Activity, type GoalType, type Targets } from '../shared/profile';
import { voice, type VoiceState } from '../voice';
import { suggestGoalWeight, wantsCalc } from '../shared/healthyWeight';
import { bodyFatOf } from '../shared/bodyFat';

export type Who = 'you' | 'coach';
export interface LogLine { who: Who; text: string; tag?: string }
type FoodPending = Extract<Parsed, { intent: 'log_food' }>;

export const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const today = () => iso(new Date());

/** "I want to eat / I'll have / order kar raha hoon": a plan to eat something (not yet a log). */
const EAT_PLAN = /\b(eat|eating|have|having|order|ordering|grab|try|khana|khani|khaunga|khaungi|khane|kha raha|kha rahi|lunga|lungi|le raha|le rahi|mangwa)\b|खाना|खाने|खाऊँगा|खाऊंगी|लूँगा|लूंगी/i;
/** A question about past days, not today ("how was my last week", "pichle hafte"). */
const PAST_DAYS = /\b(week|weeks|weekly|month|months|last \d+ days|past \d+ days|yesterday|hafte|hafta|hafton|mahine|mahina|pichle|pichhle|trend|progress)\b|हफ्त|हफ़्त|महीन|पिछल|कल/i;
const QUESTION = /\?|\b(kya|kaun|kaunsa|kaunsi|kitna|kitni|kitne|kaise|kab|kyun|kyon|karun|karu|khaun|khau|chahiye|should|what|which|how|when|why|can i|suggest|batao|bataiye)\b|क्या|कितन|कैसे|कब|क्यों|चाहिए/i;
const SLOT_TIME: Record<string, string> = { breakfast: '08:30', lunch: '13:30', snacks: '17:00', dinner: '20:30' };

/** The diary's meals in the coach's format, with the time each meal was logged. */
function coachMeals(d: Diary | null): CoachMeal[] {
  if (!d) return [];
  return MEALS.filter((m) => d.meals[m].length).map((m) => {
    const items = d.meals[m];
    const stamps = items.map((e) => e.at).filter(Boolean).sort() as string[];
    const time = stamps.length ? localISO(new Date(stamps[stamps.length - 1])) : `${d.date}T${SLOT_TIME[m]}:00`;
    return {
      id: `${d.date}-${m}`,
      time,
      meal_type: m === 'snacks' ? 'snack' : m,
      items: items.map((e) => ({ food_id: e.foodId, name: e.name, qty: e.qty, unit: e.unit, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat })),
    };
  });
}

interface Onboard {
  active: boolean; step: string | null; answers: Record<string, number | string>;
  /** log length when setup began, so old chat is not shown as an answer */ from?: number;
  /** step "done": the plan to reveal, and the plain summary line */ targets?: Targets; result?: string;
}

interface ConversationValue {
  date: string;
  setDate: (d: string) => void;
  diary: Diary | null;
  refreshDiary: () => Promise<void>;
  setDiary: (d: Diary) => void;
  log: LogLine[];
  pending: FoodPending | null;
  confirmPending: () => Promise<void>;
  cancelPending: () => void;
  vstate: VoiceState;
  handsFree: boolean;
  thinking: boolean;
  notice: string;
  error: string;
  caps: { sarvam: boolean; recognition: boolean } | null;
  toggleMic: () => void;
  stopAll: () => void;
  /** Workout tab: the coach's mic and voice pause (the workout has its own). Leaving it turns listening back on. */
  pauseVoice: (paused: boolean) => void;
  send: (text: string) => void;
  clearChat: () => Promise<void>;
  chatId: number;
  notes: string[];
  removeNote: (i: number) => Promise<void>;
  onboard: Onboard;
  startOnboarding: () => void;
  cancelOnboarding: () => void;
  /** Close the plan reveal at the end of setup. */
  finishSetup: () => void;
  /** Open setup at the language choice (shown on every page load while testing). */
  openSetup: () => void;
  /** Language picked on the setup screen: save it, then start the 4 questions. */
  chooseLang: (l: 'en' | 'hi') => void;
  /** "Calculate for me" on the goal-weight question. */
  calcGoal: () => void;
  applyTargets: (t: Targets, weightKg: number) => Promise<void>;
}

const Ctx = createContext<ConversationValue | null>(null);

export function useConversation() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useConversation outside ConversationProvider');
  return v;
}

/** `fresh`: start with a new, empty chat instead of reopening the last one (testing: every load starts clean). */
export function ConversationProvider({ children, fresh = false }: { children: ReactNode; fresh?: boolean }) {
  const [date, setDateState] = useState(today());
  const [diary, setDiaryState] = useState<Diary | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [pending, setPendingState] = useState<FoodPending | null>(null);
  const [vstate, setVstate] = useState<VoiceState>('idle');
  const [handsFree, setHandsFreeState] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [caps, setCaps] = useState<{ sarvam: boolean; recognition: boolean } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [onboard, setOnboardState] = useState<Onboard>({ active: false, step: null, answers: {} });
  const [chatId, setChatId] = useState(0);
  // The voice listens and speaks in the coach language chosen in Profile (English by default).
  const coachLang = useProfile().lang;
  useEffect(() => { voice.setLang(coachLang); }, [coachLang]);

  // Voice callbacks are registered once, so they read live values through refs.
  const dateRef = useRef(date); dateRef.current = date;
  const diaryRef = useRef<Diary | null>(null);
  const pendingRef = useRef<FoodPending | null>(null);
  const handsFreeRef = useRef(false);
  const logRef = useRef<LogLine[]>([]);
  const chatIdRef = useRef(0);
  const notesRef = useRef<string[]>([]); notesRef.current = notes;
  const onboardRef = useRef(onboard); onboardRef.current = onboard;
  const idleRounds = useRef(0);
  const pausedRef = useRef(false); // the workout tab has the mic
  // Follow-up questions about the meal being logged (which one, how much, ghee), asked one at a time before the confirmation.
  const askRef = useRef<{ base: AskPending; steps: Step[]; tries: number; at: number; text: string } | null>(null);
  // "30 minute walk": the walk was said without a duration, so we asked for it.
  const askMinutesRef = useRef<{ text: string; at: number } | null>(null);
  const lastCommitAt = useRef(0);
  // The meal the user named in a recent sentence ("breakfast mein add karde"), kept for a few minutes so the next sentence
  // ("soya chunks") does not ask which meal again.
  const mealMemory = useRef<{ meal: Meal; at: number } | null>(null);
  const recentMeal = (): Meal | null => (mealMemory.current && Date.now() - mealMemory.current.at < 180_000 ? mealMemory.current.meal : null);
  // A food the AI estimated, waiting for "haan" / "nahi".
  const pendingFoodRef = useRef<{ def: FoodEstimate; text: string } | null>(null);
  // A mixed dish ("Italian salad") waiting for what is in it, before it is estimated.
  const pendingDishRef = useRef<{ name: string; text: string } | null>(null);

  const setDiary = useCallback((d: Diary) => { diaryRef.current = d; setDiaryState(d); }, []);
  const setPending = (p: FoodPending | null) => { pendingRef.current = p; setPendingState(p); };
  const setHandsFree = (v: boolean) => { handsFreeRef.current = v; setHandsFreeState(v); };
  const setOnboard = (o: Onboard) => { onboardRef.current = o; setOnboardState(o); };

  const addLog = (who: Who, text: string, tag?: string) => {
    logRef.current = [...logRef.current.slice(-39), { who, text, tag }];
    setLog(logRef.current);
    if (chatIdRef.current) void diaryApi.addMessage(chatIdRef.current, who, text).catch(() => { /* not saved; chat still works */ });
  };

  // The text appears the moment the voice starts, so what you read matches what you hear.
  const reply = async (text: string, spoken?: string, tag?: string) => {
    setThinking(false);
    let shown = false;
    await voice.say(spoken ?? text, () => { shown = true; addLog('coach', text, tag); });
    if (!shown) addLog('coach', text, tag); // voice off or failed: still show it
  };
  // Without a real Hindi voice, Devanagari replies are spoken in Latin Hinglish instead.
  // `spoken`: a shorter wording for the voice (a long reading is when the next "yes" gets missed); the text stays complete.
  const say2 = (f: (l: Lang) => string, lang: Lang, tag?: string, spoken?: (l: Lang) => string) => {
    const vl: Lang = lang === 'hi' && !voice.speaksHindi() ? 'hl' : lang;
    return reply(f(lang), spoken ? spoken(vl) : lang === 'hi' && !voice.speaksHindi() ? f('hl') : undefined, tag);
  };
  /** Reply language: English unless the user picked Hinglish, then the script they used. */
  const replyLang = (text: string): Lang => (getProfile().lang === 'en' ? 'en' : langOf(text));

  const refreshDiary = useCallback(async () => {
    try { setDiary(await diaryApi.diary(dateRef.current)); setError(''); } catch (e) { setError(offlineMessage(e)); }
  }, [setDiary]);

  useEffect(() => { void refreshDiary(); }, [date, refreshDiary]);

  useEffect(() => {
    void voice.init().then(setCaps);
    diaryApi.notes().then((r) => setNotes(r.notes)).catch(() => setNotes([]));
    if (fresh) {
      void diaryApi.newChat().then(({ id }) => { chatIdRef.current = id; setChatId(id); }).catch(() => { /* not saved; chat still works */ });
      return;
    }
    diaryApi.chats()
      .then(async (r) => {
        chatIdRef.current = r.current; setChatId(r.current);
        const chat = await diaryApi.chat(r.current);
        logRef.current = chat.messages.slice(-30).map((m) => ({ who: m.who, text: m.text }));
        setLog(logRef.current);
      })
      .catch(() => { /* no saved chat yet */ });
  }, []);

  // ------------------------------------------------------------ targets → diary goals
  const applyTargets = useCallback(async (t: Targets, weightKg: number) => {
    setProfile({ targets: t });
    try { await diaryApi.setGoals(goalsFrom(t, weightKg)); await refreshDiary(); } catch { /* diary offline: goals sync next time */ }
    // The weight given in setup or Profile is today's weigh-in, so the weight chart ends where the user is.
    if (weightKg >= 25 && weightKg <= 250) diaryApi.addWeight(today(), weightKg).catch(() => {});
  }, [refreshDiary]);

  // ------------------------------------------------------------ onboarding
  /** Said once, before the first setup question. */
  const WELCOME = {
    en: 'Welcome to Bolo Fit! All your fitness needs, served by voice.',
    hi: 'Bolo Fit mein aapka swagat hai! Fitness ki har zaroorat, bas bol ke.',
  };
  async function onboardTurn(step: string | null, answer: string) {
    const o = onboardRef.current;
    // Goal weight: "calculate it for me" becomes a healthy target from the answers so far.
    if (step === 'goal_weight_kg' && wantsCalc(answer) && o.answers.height_cm && o.answers.weight_kg) {
      answer = `${suggestGoalWeight({ age: Number(o.answers.age ?? 30), height_cm: Number(o.answers.height_cm), weight_kg: Number(o.answers.weight_kg) }).kg} kg`;
    }
    const lang = getProfile().lang;
    setThinking(true);
    try {
      const r = await coachApi.onboard(step, answer, o.answers, lang);
      if (r.prefetch?.length) voice.prefetch(r.prefetch); // the next questions play without a wait
      if (r.done) {
        const answers = r.profile;
        // Stay open on the plan reveal; the user leaves it with one of its buttons.
        setOnboard({ active: true, step: 'done', answers, from: o.from, targets: r.targets, result: r.text });
        setProfile({ age: Number(answers.age), height_cm: Number(answers.height_cm), weight_kg: Number(answers.weight_kg), goal_weight_kg: Number(answers.goal_weight_kg), goal_type: answers.goal_type as GoalType, activity: answers.activity as Activity });
        if (r.targets) await applyTargets(r.targets, Number(answers.weight_kg));
        setHandsFree(false); // setup is done: the main screen is tap-to-talk (it still listens while the plan is read out)
        voice.stopListening();
        await reply(r.text, r.speak, 'setup');
        return;
      }
      setOnboard({ active: true, step: r.step, answers: r.profile, from: o.from });
      // The first question starts with a welcome (spoken; the card shows it as its own line).
      const first = step === null ? `${WELCOME[lang === 'en' ? 'en' : 'hi']} ` : '';
      await reply(r.text, first ? first + (r.speak ?? r.text) : r.speak, 'setup');
    } catch (e) {
      setHandsFree(false);
      setError(offlineMessage(e));
      setThinking(false);
    }
  }

  const startOnboarding = () => {
    voice.stopSpeaking();
    setPending(null);
    setError('');
    setOnboard({ active: true, step: null, answers: {}, from: logRef.current.length });
    setHandsFree(true); // answer by voice; the mic opens after each question
    void onboardTurn(null, '').finally(() => resumeListening());
  };

  const openSetup = () => {
    voice.stopSpeaking();
    voice.stopListening(); // the language screen is answered with a tap
    setPending(null);
    setError('');
    setHandsFree(false);
    setOnboard({ active: true, step: 'lang', answers: {} });
  };

  const chooseLang = (l: 'en' | 'hi') => {
    setProfile({ lang: l, langChosen: true });
    voice.setLang(l);
    startOnboarding(); // the click is a user gesture, so the mic may open right away
  };

  const calcGoal = () => {
    const o = onboardRef.current;
    if (o.step !== 'goal_weight_kg' || !o.answers.height_cm || !o.answers.weight_kg) return;
    const kg = suggestGoalWeight({ age: Number(o.answers.age ?? 30), height_cm: Number(o.answers.height_cm), weight_kg: Number(o.answers.weight_kg) }).kg;
    void handleUtteranceRef.current(`${kg} kg`);
  };

  const finishSetup = () => {
    setOnboard({ active: false, step: null, answers: {} });
  };

  const cancelOnboarding = () => {
    setOnboard({ active: false, step: null, answers: {} });
    setHandsFree(false); // setup skipped: back to tap-to-talk
    voice.stopListening();
    voice.stopSpeaking();
  };

  // ------------------------------------------------------------ the main path
  async function commitPending() {
    const p = pendingRef.current;
    if (!p) return;
    setPending(null);
    let d: Diary;
    try {
      d = await diaryApi.commit(dateRef.current, p);
    } catch (e) {
      setPending(p); // not saved: keep the meal so "yes" or the button can try again
      throw e;
    }
    setDiary(d);
    lastCommitAt.current = Date.now();
    await say2((l) => loggedText(p, d, l), replyLang(logRef.current.at(-1)?.text ?? ''), 'diary');
  }

  // ---- follow-up questions while logging food
  const rulesParse = (t: string) => diaryApi.parse(t, null, { rulesOnly: true, lang: getProfile().lang }).catch(() => ({ intent: 'unknown', text: t } as Parsed));
  // Only items the parser is sure of replace what we have: a half-understood answer must not overwrite a good guess.
  const foodsOf = (r: Parsed) => (r.intent === 'log_food' ? r.items.filter((i) => i.foodId && i.confident) : []);

  /** Your remembered habit (ghee on roti), priced from the final roti count and listed in the confirmation. */
  async function withHabit(base: AskPending, text: string): Promise<AskPending> {
    if (!wantsAutoGhee(base, text, getRotiGhee())) return base;
    const g = foodsOf(await rulesParse(gheePhrase('', rotiCount(base.items))))[0];
    return g?.foodId === 'ghee' ? { ...base, items: [...base.items, { ...g, hadAmount: true }] } : base;
  }

  /** The meal is complete: wait for yes / no (short reading, full list on screen). */
  async function confirmMeal(meal: AskPending, lang: Lang, text: string, extraTag = 'diary') {
    askRef.current = null;
    const base = await withHabit(meal, text);
    setPending(base);
    await say2((l) => confirmText(base, l), lang, extraTag, (l) => confirmSpeech(base, l));
  }

  async function askNext(lang: Lang) {
    const a = askRef.current;
    if (!a) return;
    if (!a.steps.length) return await confirmMeal(a.base, lang, a.text);
    await say2((l) => questionText(a.steps[0], a.base.items, l), lang, 'diary');
  }

  /** One answer to the question asked. Unclear twice in a row: keep the default and move on. */
  async function answerAsk(text: string, lang: Lang) {
    const a = askRef.current!;
    const said = plain(text);
    if (CANCEL.test(said)) { askRef.current = null; return await say2((l) => PHRASE.cancel[l], lang); }
    if (SKIP.test(said)) return await confirmMeal(a.base, lang, a.text);
    const step = a.steps[0];
    let items = [...a.base.items];
    let ok = false;

    let meal = a.base.meal;
    if (step.kind === 'meal') {
      const m = readMeal(said);
      if (m) { meal = m; ok = true; }
      else if (wantsDefault(said)) ok = true; // "you pick": keep the guess from the time of day
    } else if (step.kind === 'choice') {
      const i = items[step.idx];
      const alts = (i.alternatives ?? []).slice(0, 2);
      const pick = wantsDefault(said) ? -1 : readChoice(said, alts);
      if (pick === -1) ok = true; // keep the best guess
      else if (pick !== null) {
        const amount = i.hadAmount === false ? '' : `${i.qty} ${i.unit ?? ''} `;
        const got = foodsOf(await rulesParse(`${amount}${alts[pick].name}`))[0];
        if (got) { items[step.idx] = { ...got, hadAmount: i.hadAmount }; ok = true; }
      }
    } else if (step.kind === 'amount') {
      if (wantsDefault(said)) ok = true;
      else if (step.idx.length === 1) {
        const i = items[step.idx[0]];
        const vague = vagueAmountPhrase(said, i);
        // The answer may name the food itself ("masala dosa", "2 roti"): take it, even when it is a different dosa than we guessed.
        const direct = vague ? null : foodsOf(await rulesParse(text))[0];
        const got = direct ?? foodsOf(await rulesParse(vague ?? `${text} ${i.name}`)).find((x) => x.foodId === i.foodId);
        if (got) { items[step.idx[0]] = { ...got, hadAmount: true }; ok = true; }
      } else {
        for (const got of foodsOf(await rulesParse(text))) { // the original text: commas and "aur" separate the foods
          const at = step.idx.find((n) => items[n].foodId === got.foodId && items[n].hadAmount === false);
          if (at !== undefined) { items[at] = { ...got, hadAmount: true }; ok = true; }
        }
      }
    } else {
      const r = readGhee(said);
      if (r === 'skip') ok = true;
      else if (r === 'dry') { setRotiGhee('dry'); ok = true; }
      else if (r === 'ghee') {
        const got = foodsOf(await rulesParse(gheePhrase(said, rotiCount(items))))[0];
        if (got?.foodId === 'ghee') { items = [...items, { ...got, hadAmount: true }]; setRotiGhee('ghee'); ok = true; }
      }
    }

    if (!ok && a.tries < 1) {
      a.tries += 1;
      return await say2((l) => retryText(step, l), lang, 'diary');
    }
    askRef.current = { ...a, base: { ...a.base, meal, items }, steps: a.steps.slice(1), tries: 0, at: Date.now() };
    return await askNext(lang);
  }

  // Recent days and weigh-ins for questions like "am I on track?" (cached for a minute).
  const historyCache = useRef<{ at: number; data: History | null }>({ at: 0, data: null });
  async function recentHistory(): Promise<History | null> {
    if (Date.now() - historyCache.current.at < 60_000) return historyCache.current.data;
    const data = await diaryApi.history(30).catch(() => null);
    historyCache.current = { at: Date.now(), data };
    return data;
  }

  async function saveBodyFat(bf: number, lang: Lang) {
    const prof = { ...getProfile(), body_fat_pct: bf };
    let t: Targets | null = null;
    if (prof.age && prof.height_cm && prof.weight_kg) {
      const r = await coachApi.targets(coachProfile(prof));
      if ('complete' in r && r.complete) t = r;
    }
    setProfile({ body_fat_pct: bf });
    if (t) await applyTargets(t, prof.weight_kg as number);
    return await say2((l) => bodyFatSavedText(bf, t, l), lang, 'diary');
  }

  async function askCoach(text: string, lang: Lang) {
    const d = diaryRef.current;
    const h = await recentHistory();
    const p = getProfile();
    const history = logRef.current.slice(-7, -1).map((m) => ({ role: m.who === 'you' ? 'user' as const : 'assistant' as const, text: m.text }));
    return coachApi.chat({
      message: text,
      lang: p.lang === 'en' && lang === 'en' ? 'en' : 'hi',
      profile: { ...coachProfile(p), notes: notesRef.current },
      meals: coachMeals(d),
      now: localISO(),
      history,
      burned: d?.burned ?? 0,
      water_ml: d?.water_ml ?? 0,
      water_goal_ml: d?.goals.water ?? 0,
      days: (h?.days ?? []).slice(-15) as unknown as Record<string, unknown>[],
      weights: h?.weights ?? [],
    });
  }

  async function handleUtterance(text: string, replay = false) {
    idleRounds.current = 0;
    setNotice('');
    setError('');
    if (!replay) addLog('you', text);
    const lang = replyLang(text);
    const namedMeal = mealIn(text);
    if (namedMeal) mealMemory.current = { meal: namedMeal, at: Date.now() };
    try {
      // Talking on the plan reveal closes it; the sentence is then handled like any other.
      if (onboardRef.current.active && onboardRef.current.step === 'done') setOnboard({ active: false, step: null, answers: {} });
      if (onboardRef.current.active) return await onboardTurn(onboardRef.current.step, text);
      setThinking(true);

      // An AI-estimated food is waiting for an answer: yes adds it to the food list, then the sentence is run again.
      const food = pendingFoodRef.current;
      if (food) {
        pendingFoodRef.current = null;
        const said = plain(text);
        if (isYes(said)) {
          await diaryApi.addFood(food.def);
          return await handleUtterance(food.text, true);
        }
        if (NO.test(said)) return await say2((l) => foodSkippedText(l), lang);
      }

      // We asked what is in a mixed dish: estimate it from the answer ("pata nahi" = a typical one), then offer to add it.
      const dish = pendingDishRef.current;
      // A question instead of an answer ("kitna bacha hai?") drops the dish and is handled as usual.
      if (dish && QUESTION.test(text)) pendingDishRef.current = null;
      else if (dish) {
        pendingDishRef.current = null;
        const said = plain(text);
        if (NO.test(said) && !correctionOf(said) && !DONT_KNOW.test(said)) return await say2((l) => PHRASE.cancel[l], lang);
        const detail = DONT_KNOW.test(said) ? `${dish.name}, a typical one` : `${dish.name} made with: ${text}`;
        let noKey = false;
        const est = await diaryApi.estimateFood(dish.name, detail).catch((e: Error) => { noKey = NO_AI_KEY.test(e.message); return null; });
        if (!est) return await say2((l) => (noKey ? noKeyDishText(dish.name, l) : PHRASE.error[l]), lang, 'diary');
        pendingFoodRef.current = { def: est, text: dish.text };
        return await say2((l) => estimateOfferText(est, l, DONT_KNOW.test(said) ? 'typical' : 'thanks'), lang, 'diary');
      }

      // A question about the meal is open (which one / how much / ghee): this sentence is the answer, unless it is a new question.
      const open = askRef.current;
      if (open && Date.now() - open.at > 120_000) askRef.current = null; // stale: forget it
      if (askRef.current) {
        if (QUESTION.test(text) && !/\d/.test(text)) askRef.current = null;
        else return await answerAsk(text, lang);
      }

      // "kitne minute?" was asked for a walk or run said without a duration.
      const mins = askMinutesRef.current;
      if (mins && Date.now() - mins.at < 120_000) {
        askMinutesRef.current = null;
        const said = plain(text);
        if (CANCEL.test(said) || SKIP.test(said)) return await say2((l) => PHRASE.cancel[l], lang);
        const unit = /min|ghant|hour|घंट|मिनट/i.test(said) ? '' : ' minute';
        const r = await rulesParse(`${said}${unit} ${mins.text}`);
        if (r.intent === 'log_exercise') {
          const d = await diaryApi.commit(dateRef.current, r);
          setDiary(d);
          return await say2((l) => loggedText(r, d, l), lang, 'diary');
        }
      } else askMinutesRef.current = null;

      const cur = pendingRef.current;
      if (cur) {
        const said = plain(text);
        if (isYes(said, cur.meal)) return await commitPending();
        // Speech-to-text garbles short words ("haan" can come back as "ना", "hand add kar do" has a stray word): a bare "na"
        // is not a cancel, and a yes with one or two stray words that are not a food is still a yes.
        if (/^(?:ना|na|naa|nah)$/i.test(said)) return await say2((l) => stillWaitingText(cur, l), lang);
        if (YES.test(said) && !NO.test(said)) {
          const stray = leftoverWords(said, cur.meal);
          if (stray.length <= 2 && (await rulesParse(stray.join(' '))).intent === 'unknown') return await commitPending();
        }
        if (NO.test(said) && !correctionOf(said)) { setPending(null); return await say2((l) => PHRASE.cancel[l], lang); }
        // Anything else (a correction, a new request, something unclear): the diary brain decides, and the meal is
        // only dropped if it is replaced. It used to be dropped here, so an unrecognised "yes" lost the whole meal.
      } else if (isYes(plain(text))) {
        // A "yes" with no meal waiting: a second one for a meal just saved, or one with nothing behind it. Either way the AI is
        // not asked (it once turned "yes please add it" into a pizza).
        return await say2((l) => (Date.now() - lastCommitAt.current < 8000 ? PHRASE.added[l] : PHRASE.nothingWaiting[l]), lang);
      }

      // "breakfast mein add karde" and nothing else: note the meal and ask for the food.
      if (namedMeal && isMealOnly(text)) return await say2((l) => mealNotedText(namedMeal, l), lang, 'diary');

      // Body fat said anywhere ("my body fat is 17%", or "17%" right after the coach asked): save it and refresh the numbers.
      const bf = bodyFatOf(text, [...logRef.current].reverse().find((m) => m.who === 'coach')?.text ?? '');
      if (bf !== null) return await saveBodyFat(bf, lang);

      // Safety first, on everything (rules only, instant).
      const guard = await coachApi.guard(text, getProfile().lang).catch(() => ({ blocked: false } as const));
      if (guard.blocked && guard.text) return await reply(guard.text, guard.speak, 'safety');

      // Questions start the coach right away, in parallel with the diary brain, to save a second.
      const early = QUESTION.test(text) ? askCoach(text, lang).catch(() => null) : null;
      // The re-run after "yes" stands alone: earlier lines (like the ingredients just listed) are not new foods.
      const history = replay ? [] : logRef.current.slice(-9, -1).map((m) => ({ who: m.who, text: m.text }));
      const p = await diaryApi
        .parse(text, cur ? { meal: cur.meal, items: cur.items } : null, { history, date: dateRef.current, chatId: chatIdRef.current, lang: getProfile().lang })
        .catch(() => ({ intent: 'unknown', text } as Parsed));
      const coach = async () => {
        const r = await (early ?? askCoach(text, lang).catch(() => null));
        if (r?.text) return reply(r.text, r.speak, 'coach');
        if (cur && pendingRef.current) return say2((l) => stillWaitingText(cur, l), lang); // still waiting for yes / no
        return say2((l) => PHRASE.unknown[l], lang);
      };
      // A new food request replaces the waiting meal below; water, exercise, questions and undo supersede it here.
      // A chat reply or something not understood leaves the meal waiting.
      if (cur && !['log_food', 'chat', 'unknown'].includes(p.intent)) setPending(null);

      // The rule parser (used when the AI is busy) can mistake a question for a log ("am I drinking enough water?").
      // A question it turned into a log goes to the coach instead.
      if ((p as { source?: string }).source === 'rules' && QUESTION.test(text) && ['log_food', 'log_water', 'log_exercise'].includes(p.intent)) {
        return await coach();
      }

      switch (p.intent) {
        case 'log_food': {
          // Foods we know, even when two sound alike (a question settles that); weak single guesses count as unknown.
          const weak = (i: (typeof p.items)[number]) => !!i.foodId && !i.confident && (i.alternatives?.length ?? 0) < 2;
          const resolved = p.items.filter((i) => i.foodId && !weak(i));
          const bad = p.items.filter((i) => !i.foodId || weak(i));
          // A food that is not in the list: let the AI estimate one serving and offer to add it (nothing saved until "yes").
          const unknown = bad.find((i) => !i.foodId);
          let noKey = false;
          // On the re-run right after "yes" (replay) the food was just saved: never ask or offer again, so no loop.
          if (unknown && !replay) {
            // "Mexican salad khaya": what is in it decides the calories, so ask first.
            // What they said in the last few messages counts too ("cucumber, feta, olive oil" told to the coach, then "add it").
            const recent = logRef.current.slice(-7, -1).filter((m) => m.who === 'you').map((m) => m.text).join('. ');
            const dishName = mixedDish(unknown.raw, `${text}. ${recent}`);
            if (dishName) {
              pendingDishRef.current = { name: dishName, text };
              return await say2((l) => ingredientsQuestion(dishName, l), lang, 'diary');
            }
            const est = await diaryApi.estimateFood(unknown.raw, recent ? `${text} (earlier: ${recent})`.slice(0, 400) : text)
              .catch((e: Error) => { noKey = NO_AI_KEY.test(e.message); return null; });
            if (est) {
              // "add it to dinner" means nothing without the chat before it, so the re-run after "yes" names the food.
              const rerun = text.toLowerCase().includes(unknown.raw.toLowerCase()) ? text : readMeal(text) ? `add ${est.name} to ${p.meal}` : `add ${est.name}`;
              pendingFoodRef.current = { def: est, text: rerun };
              return await say2((l) => estimateOfferText(est, l), lang, 'diary');
            }
          }
          if (!resolved.length) return await say2((l) => (noKey && unknown ? noKeyFoodText(unknown.raw, l) : askAgainText(bad[0], l)), lang);
          let next = { ...p, items: resolved };
          // Questions only for a fresh sentence (not the re-run after a food was just saved), and only when worth asking.
          // The re-run after a food was just saved still asks the meal when none was said.
          // The meal the user named (now or a moment ago) wins over the guess from the time of day.
          const stated = mealIn(text) ?? recentMeal();
          if (stated) next = { ...next, meal: stated };
          if (replay && !readMeal(text) && !recentMeal()) {
            askRef.current = { base: next, steps: [{ kind: 'meal' }], tries: 0, at: Date.now(), text };
            return await say2((l) => questionText({ kind: 'meal' }, next.items, l), lang, 'diary');
          }
          if (!replay) {
            const steps = plan(next, text, getRotiGhee(), recentMeal());
            if (steps.length) {
              askRef.current = { base: next, steps, tries: 0, at: Date.now(), text };
              const skipped = bad.length ? (l: Lang) => `${skippedText(bad, l)} ` : () => '';
              return await say2((l) => `${skipped(l)}${questionText(steps[0], next.items, l)}`, lang, 'diary');
            }
            next = await withHabit(next, text);
          }
          setPending(next);
          await say2((l) => `${bad.length ? `${skippedText(bad, l)} ` : ''}${confirmText(next, l)}`, lang, 'diary',
            (l) => `${bad.length ? `${skippedText(bad, l)} ` : ''}${confirmSpeech(next, l)}`);
          // "2 roti khayi, ab kya exercise karun?": log the food AND answer the question.
          if (early) {
            const r = await early;
            if (r?.text && r.source !== 'guardrail') await reply(r.text, r.speak, 'coach');
          }
          return;
        }
        case 'log_water':
        case 'log_exercise': {
          const d = await diaryApi.commit(dateRef.current, p);
          setDiary(d);
          return await say2((l) => loggedText(p, d, l), lang, 'diary');
        }
        case 'undo':
          // "remove it" while a meal is waiting for yes/no means drop that meal: it was never saved, so nothing else is deleted.
          if (cur) return await say2((l) => PHRASE.cancel[l], lang);
          {
            const before = diaryRef.current;
            const after = await diaryApi.commit(dateRef.current, p);
            setDiary(after);
            return await say2((l) => undoneText(before, after, l), lang, 'diary');
          }
        case 'query_remaining': {
          // "Am I drinking enough water?" is about water, not calories: the coach knows the water goal.
          if (/paani|pani|water|पानी/i.test(text)) return await coach();
          const d = await diaryApi.diary(dateRef.current);
          setDiary(d);
          return await say2((l) => remainingText(d, l), lang, 'diary');
        }
        case 'query_diary': {
          // "How was my last week?" is about past days: the coach has the history, today's diary does not.
          if (PAST_DAYS.test(text)) return await coach();
          const d = await diaryApi.diary(dateRef.current);
          setDiary(d);
          return await say2((l) => diaryText(d, p.meal, l), lang, 'diary');
        }
        case 'end_chat':
          setHandsFree(false);
          return await say2((l) => PHRASE.bye[l], lang);
        case 'chat':
          if (p.remember) {
            void diaryApi.notes().then((r) => setNotes(r.notes));
            // A question or request that also mentioned a diet: the note is saved, the coach answers the question.
            if (early) {
              const r = await early;
              if (r?.text) return await reply(r.text, r.speak, 'coach');
            }
            return await reply(p.reply, voice.speaksHindi() || getProfile().lang === 'en' ? undefined : p.speak, 'yaad rakha');
          }
          {
            // "I want to eat Italian salad": ask what is in it, then estimate and offer to log it.
            const dishName = !QUESTION.test(text) && EAT_PLAN.test(text) ? mixedDishIn(text) : null;
            if (dishName) {
              pendingDishRef.current = { name: dishName, text: `add ${dishName}` };
              return await say2((l) => ingredientsQuestion(dishName, l), lang, 'diary');
            }
          }
          if (!cur && isExerciseWithoutMinutes(text)) {
            askMinutesRef.current = { text, at: Date.now() };
            return await say2((l) => minutesQuestion(l), lang, 'diary');
          }
          return await coach();
        default:
          if (!cur && isExerciseWithoutMinutes(text)) {
            askMinutesRef.current = { text, at: Date.now() };
            return await say2((l) => minutesQuestion(l), lang, 'diary');
          }
          return await coach();
      }
    } catch (e) {
      setHandsFree(false); // stop listening on a failure, or the mic hears the apology and loops
      setError(offlineMessage(e));
      await say2((l) => PHRASE.error[l], lang);
    } finally {
      setThinking(false);
      resumeListening();
    }
  }

  function resumeListening() {
    // Short pause so the mic does not catch the tail of our own voice.
    // Setup answers are short and expected, so the mic reopens sooner there.
    const wait = onboardRef.current.active ? 300 : 700;
    if (handsFreeRef.current) setTimeout(() => handsFreeRef.current && !voice.isSpeaking() && voice.startListening('conversation'), wait);
  }

  const latest = useRef(handleUtterance);
  latest.current = handleUtterance;
  const handleUtteranceRef = latest;
  useEffect(() => {
    voice.onUtterance((t) => void latest.current(t));
    voice.onState(setVstate);
    voice.onEnded(() => {
      if (!handsFreeRef.current || voice.isSpeaking()) return;
      if (++idleRounds.current >= 3) {
        setHandsFree(false);
        setNotice("Didn't hear anything, so the mic is off. Tap to speak again.");
        return;
      }
      setTimeout(() => handsFreeRef.current && voice.startListening('conversation'), 400);
    });
    voice.onNotice(setNotice);
    voice.onError((m) => { setError(m); setHandsFree(false); });
    return () => voice.stopListening();
  }, []);

  const pauseVoice = useCallback((paused: boolean) => {
    if (paused === pausedRef.current) return;
    pausedRef.current = paused;
    voice.setListenWhileSpeaking(!paused); // the workout has its own voice and mic
    if (paused) { setHandsFree(false); voice.stopListening(); voice.stopSpeaking(); }
  }, []);
  // Main screen: the mic is on after a tap on it, and while the app is talking (to answer or interrupt).
  useEffect(() => { voice.setListenWhileSpeaking(true); }, []);

  const toggleMic = useCallback(() => {
    if (voice.isSpeaking()) {
      voice.stopSpeaking(); // talking over the coach cuts it off
      setError('');
      setHandsFree(true);
      voice.startListening('conversation');
      return;
    }
    if (handsFreeRef.current) {
      setHandsFree(false);
      voice.stopListening();
    } else {
      setError(''); setNotice('');
      idleRounds.current = 0;
      setHandsFree(true);
      voice.startListening('conversation');
    }
  }, []);

  const stopAll = useCallback(() => {
    setHandsFree(false);
    voice.stopListening();
    voice.stopSpeaking();
  }, []);

  const send = useCallback((text: string) => {
    const t = text.trim();
    if (t) void latest.current(t);
  }, []);

  const clearChat = useCallback(async () => {
    voice.stopSpeaking();
    setPending(null);
    const { id } = await diaryApi.newChat();
    chatIdRef.current = id; setChatId(id);
    logRef.current = [];
    setLog([]);
  }, []);

  const removeNote = useCallback(async (i: number) => {
    const r = await diaryApi.removeNote(i);
    setNotes(r.notes);
  }, []);

  const value = useMemo<ConversationValue>(() => ({
    date, setDate: setDateState, diary, refreshDiary, setDiary, log, pending,
    confirmPending: () => commitPending().catch((e) => setError(offlineMessage(e))),
    cancelPending: () => setPending(null),
    vstate, handsFree, thinking, notice, error, caps, toggleMic, stopAll, pauseVoice, send, clearChat, chatId, notes, removeNote,
    onboard, startOnboarding, cancelOnboarding, finishSetup, openSetup, chooseLang, calcGoal, applyTargets,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [date, diary, log, pending, vstate, handsFree, thinking, notice, error, caps, chatId, notes, onboard]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function offlineMessage(e: unknown) {
  return e instanceof TypeError ? "Can't reach the server. Is the app running (docker compose up)?" : (e as Error).message;
}
