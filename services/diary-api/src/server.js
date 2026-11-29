import express from 'express';
import crypto from 'node:crypto';
import { CATEGORIES, FOODS, FOOD_BY_ID, addCustomFood, removeCustomFood, customFoodDefs, loadCustomFoods } from './foods.js';
import { llmConfigured, llmEstimateFood, llmParse } from './llm.js';
import { chunkCovered, parseUtterance } from './parser.js';
import { seedDemo, tagDemoWeights } from './seed.js';
import { Store } from './store.js';
import { VOICES, paceFor, speakerFor } from './voices.js';

const PORT = Number(process.env.PORT) || 8787;
const SARVAM_KEY = process.env.SARVAM_API_KEY || '';
const store = new Store(process.env.DATA_FILE ?? './data/db.json') // empty string = in-memory only;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);
const dateOf = (v) => (DATE_RE.test(v) ? v : today());

loadCustomFoods(store.data.customFoods);

export const app = express();
app.use(express.json({ limit: '1mb' }));

// Wrap handlers so a thrown error becomes a 400 with a message instead of a crash.
const h = (fn) => async (req, res) => {
  try {
    res.json(await fn(req, res));
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
};

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Which optional features have keys. The UI shows "key not set" for the rest.
app.get('/api/status', (_req, res) => res.json({ sarvam: sarvamUp(), llm: llmConfigured(), ...(sarvamDown.issue && !sarvamUp() ? { sarvamIssue: sarvamDown.issue } : {}) }));

// The voices the picker offers, and which one is the default (empty = Sarvam's own default).
app.get('/api/voices', (_req, res) =>
  res.json({ voices: VOICES, default: VOICES.some((v) => v.id === process.env.SARVAM_SPEAKER) ? process.env.SARVAM_SPEAKER : '' }));

// What the coach has been told to remember about the user (diet, allergies, goals). The user can remove any.
app.get('/api/notes', h(() => ({ notes: store.data.notes })));
app.delete('/api/notes/:i', h((req) => ({ notes: store.removeNote(Number(req.params.i)) })));

// Chats: the current one, past ones, and appending messages. "Clear" is POST /api/chats (a new chat).
app.get('/api/chats', h(() => {
  const current = store.currentChat();
  return { current: current.id, chats: store.chatList() };
}));
app.post('/api/chats', h(() => ({ id: store.newChat().id })));
app.get('/api/chats/:id', h((req) => {
  const chat = store.chat(Number(req.params.id));
  if (!chat) throw Object.assign(new Error('no such chat'), { status: 404 });
  return chat;
}));
app.delete('/api/chats/:id', h((req) => {
  store.deleteChat(Number(req.params.id));
  return { chats: store.chatList() };
}));
app.post('/api/chats/:id/messages', h((req) => {
  const chat = store.addMessage(Number(req.params.id), req.body?.who, req.body?.text);
  if (!chat) throw new Error('could not save the message');
  return { ok: true, count: chat.messages.length };
}));

// Category names for the Foods screen's filter chips.
app.get('/api/foods/categories', h(() => CATEGORIES));

// A short fingerprint of the food list, so a reader (the coach) can ask "has it changed?" instead of downloading ~190 KB again.
app.get('/api/foods/version', h(() => ({ version: crypto.createHash('sha1').update(JSON.stringify(FOODS)).digest('hex').slice(0, 12), count: FOODS.length })));

// The food table. No query: every food (the app's list screen shows them all, ~50 built in plus your own).
app.get('/api/foods', h((req) => {
  const q = String(req.query.q || '').toLowerCase().trim();
  const hits = q
    ? FOODS.filter((f) => f.name.toLowerCase().includes(q) || f.aliases.some((a) => a.includes(q)))
    : FOODS;
  return req.query.all ? hits : hits.slice(0, 25);
}));

const keepCustom = () => { store.data.customFoods = customFoodDefs(); store.save(); };

// Add (or update) a custom food: values are per ONE serving, e.g. 1 piece of 90 g = 120 kcal.
app.post('/api/foods', h((req) => {
  const food = addCustomFood(req.body ?? {});
  keepCustom();
  return food;
}));

app.delete('/api/foods/:id', h((req) => {
  if (!removeCustomFood(req.params.id)) throw Object.assign(new Error('only custom foods can be removed'), { status: 404 });
  keepCustom();
  return { ok: true };
}));

// The AI's estimate for a food that is not in the table. Nothing is saved: the user confirms first.
app.post('/api/foods/estimate', h(async (req) => {
  if (!llmConfigured()) throw Object.assign(new Error('no AI key set: add the food by hand'), { status: 503 });
  const name = String(req.body?.name ?? '').trim();
  if (name.length < 2) throw new Error('say which food');
  const said = String(req.body?.said ?? '').trim();
  const est = await llmEstimateFood(name, { said }).catch(() => null);
  if (!est) throw Object.assign(new Error('could not estimate that food: add it by hand'), { status: 502 });
  return est;
}));

app.get('/api/diary', h((req) => store.diary(dateOf(req.query.date))));

// The LLM understands the sentence when a key is set; the rule parser is the fallback (no key, error,
// timeout, or an answer that does not check out), so the app always works.
app.post('/api/parse', h(async (req) => {
  const { text = '', hour, pending = null, history = [], date, chatId, lang, rulesOnly = false } = req.body ?? {};
  if (!pending && !rulesOnly) {
    const fast = fastRules(text, hour);
    if (fast) return fast;
  }
  // rulesOnly: a short phrase the app made itself ("2 tsp ghee") is read by the rules, which is instant and exact.
  if (llmConfigured() && !rulesOnly) {
    try {
      const parsed = await llmParse(text, { hour, pending, history, context: todaySummary(dateOf(date)), notes: store.data.notes, earlier: store.earlierMessages(Number(chatId)), lang: lang === 'en' ? 'en' : 'hi' });
      if (parsed) {
        if (parsed.remember) store.addNote(parsed.remember); // the coach said "noted": really keep it
        return parsed;
      }
    } catch (e) {
      console.warn('llm failed, using rules:', e.message);
    }
  }
  return { ...parseUtterance(text, { hour, pending }), source: 'rules' };
}));

// Fast path: a short, plain "I ate / drank / did" sentence that the rule parser understood completely does not need the
// AI (about 1.3 s). Anything with a question, a correction, a waiting meal, an unknown or ambiguous word, or a word the
// rules would drop goes to the AI as before. PARSE_FAST=0 turns this off.
const QUESTIONISH = /\?|(?:^|\s)(?:kya|kaun|kaunsa|kaunsi|kitna|kitni|kitne|kaise|kab|kyun|kyon|karun|karu|khaun|khau|chahiye|should|what|which|how|when|why|can|could|would|suggest|batao|bataiye|nahi|no|mat|cancel)(?=\s|$)|क्या|कितन|कैसे|कब|क्यों|चाहिए|नहीं|मत/i;
export function fastRules(text, hour) {
  if (process.env.PARSE_FAST === '0') return null;
  const words = String(text).trim().split(/\s+/);
  if (words.length > 12 || QUESTIONISH.test(text)) return null;
  const r = parseUtterance(text, { hour });
  if (r.intent === 'log_food') {
    return r.items.length && r.items.every((i) => i.foodId && i.confident && chunkCovered(i)) ? { ...r, source: 'rules' } : null;
  }
  if ((r.intent === 'log_water' || r.intent === 'log_exercise') && words.length <= 7) return { ...r, source: 'rules' };
  return null;
}

// One line of today's numbers for the model, so it can say what is left and advise on it.
function todaySummary(date) {
  const d = store.diary(date);
  const left = (k, unit) => `${Math.round(d.totals[k])} of ${d.goals[k]} ${unit} (${Math.round(d.remaining[k])} left)`;
  return `${left('kcal', 'kcal')}; protein ${left('protein', 'g')}; carbs ${left('carbs', 'g')}; fat ${left('fat', 'g')}; water ${d.water_ml} of ${d.goals.water} ml`;
}

// Write what /api/parse proposed. Food is only committed when every item resolved to a food.
app.post('/api/commit', h((req) => {
  const { date: d, parsed: p } = req.body ?? {};
  const date = dateOf(d);
  if (p?.intent === 'log_food') {
    const bad = p.items.find((i) => !FOOD_BY_ID[i.foodId]);
    if (bad) throw new Error(`could not match "${bad.raw}"`);
    p.items.forEach((i) => store.addFood({ date, meal: p.meal, foodId: i.foodId, qty: i.qty, unit: i.unit }));
  } else if (p?.intent === 'log_water') {
    store.addWater(date, p.ml);
  } else if (p?.intent === 'log_exercise') {
    const { intent, ...ex } = p;
    store.addExercise(date, ex);
  } else if (p?.intent === 'undo') {
    store.undoLast(date);
  } else {
    throw new Error('nothing to commit');
  }
  return store.diary(date);
}));

app.post('/api/diary/water', h((req) => {
  const date = dateOf(req.body?.date);
  store.addWater(date, Number(req.body?.ml));
  return store.diary(date);
}));

// Testing: empty one day (the app calls this for today on every load while setup-on-load is on).
app.delete('/api/day/:date', h((req) => {
  const date = dateOf(req.params.date);
  store.clearDay(date);
  return store.diary(date);
}));

app.delete('/api/entry/:id', h((req) => {
  const gone = store.remove(Number(req.params.id));
  if (!gone) throw Object.assign(new Error('no such entry'), { status: 404 });
  return store.diary(gone.entry.date);
}));

// Analytics: one row per day (oldest first) and the weights in range. ?days=30|60|90, default 90.
app.get('/api/history', h((req) => store.history(Number(req.query.days) || 90, today())));

// Log today's (or a given day's) body weight. One per day; a second one replaces the first.
app.post('/api/weight', h((req) => ({ weight: store.addWeight(dateOf(req.body?.date), req.body?.kg) })));

app.get('/api/goals', h(() => store.data.goals));
app.put('/api/goals', h((req) => store.setGoals(req.body ?? {})));

// ---- Sarvam proxies. Keys stay on the server and are never sent to the browser. ----
// Sarvam says "no credits" or "bad key": stop calling it for a few minutes (each call would fail anyway, and every failed
// call is a wasted round trip), report it in /api/status so the app switches to the browser's voice, then try again, so a
// topped-up account works without a restart.
const DOWN_MS = 5 * 60_000;
let sarvamDown = { until: 0, issue: null };
export const sarvamUp = () => Boolean(SARVAM_KEY) && Date.now() >= sarvamDown.until;
function noteSarvam(r) {
  const code = r?.body?.error?.code;
  if (r?.ok) sarvamDown = { until: 0, issue: null };
  else if (r?.status === 402 || code === 'insufficient_quota_error') sarvamDown = { until: Date.now() + DOWN_MS, issue: 'no_credits' };
  else if (r?.status === 401 || r?.status === 403) sarvamDown = { until: Date.now() + DOWN_MS, issue: 'bad_key' };
}
const needKey = (res) => {
  if (!SARVAM_KEY) {
    res.status(503).json({ error: 'key not set' });
    return true;
  }
  if (!sarvamUp()) {
    res.status(503).json({ error: 'sarvam unavailable', issue: sarvamDown.issue });
    return true;
  }
  return false;
};

// Newer, cheaper models first. If Sarvam rejects a model name (HTTP 400) the next one is tried, so
// the app keeps working if a name is retired. Override with SARVAM_TTS_MODEL / SARVAM_STT_MODEL.
const TTS_MODELS = [...new Set([process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash', 'bulbul:v3'])];
const STT_MODELS = [...new Set([process.env.SARVAM_STT_MODEL || 'saaras:v4', 'saarika:v2.5'])];

async function firstAccepted(models, call) {
  let last;
  for (const model of models) {
    last = { model, ...(await call(model)) };
    if (last.ok || last.status !== 400) break;
  }
  return last;
}

app.post('/api/tts', async (req, res) => {
  if (needKey(res)) return;
  try {
    const r = await firstAccepted(TTS_MODELS, async (model) => {
      const resp = await fetch('https://api.sarvam.ai/text-to-speech', {
        method: 'POST',
        headers: { 'api-subscription-key': SARVAM_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputs: [String(req.body?.text ?? '').slice(0, 500)],
          target_language_code: req.body?.lang || 'hi-IN',
          model,
          speaker: speakerFor(model, req.body?.speaker), // undefined is left out of the JSON
          pace: paceFor(req.body?.pace),
        }),
      });
      return { ok: resp.ok, status: resp.status, body: await resp.json().catch(() => ({})) };
    });
    noteSarvam(r);
    if (!r.ok) return res.status(502).json({ error: 'sarvam tts failed', detail: r.body });
    res.json({ audio: r.body.audios?.[0] ?? null, model: r.model });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.post('/api/stt', express.raw({ type: '*/*', limit: '10mb' }), async (req, res) => {
  if (needKey(res)) return;
  try {
    const type = req.get('content-type') || 'audio/wav';
    const r = await firstAccepted(STT_MODELS, async (model) => {
      const form = new FormData();
      form.append('file', new Blob([req.body], { type }), type.includes('wav') ? 'speech.wav' : 'speech.webm');
      form.append('model', model);
      // English mode: en-IN. Hinglish: hi-IN in code-mix mode (English words stay in Latin letters),
      // the best of the benchmarked options. No language given: let Sarvam detect it.
      const lang = req.query?.lang;
      form.append('language_code', lang === 'en' ? 'en-IN' : lang === 'hi' ? 'hi-IN' : 'unknown');
      if (lang === 'hi' && model === 'saaras:v4') form.append('mode', 'codemix');
      const resp = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': SARVAM_KEY },
        body: form,
      });
      return { ok: resp.ok, status: resp.status, body: await resp.json().catch(() => ({})) };
    });
    noteSarvam(r);
    if (!r.ok) return res.status(502).json({ error: 'sarvam stt failed', detail: r.body });
    res.json({ text: r.body.transcript ?? '', model: r.model });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  // A fresh install gets ~75 days of demo history once (DEMO_HISTORY=0 turns it off).
  if (seedDemo(store, today())) console.log('demo history: seeded the last 75 days');
  if (tagDemoWeights(store, today())) console.log('demo history: marked the sample weigh-ins');
  app.listen(PORT, '0.0.0.0', () => console.log(`api on :${PORT} (sarvam ${SARVAM_KEY ? 'on' : 'key not set'})`));
}
