// Tiny JSON-file store. No database: fine for a demo, one user, one process.
import fs from 'node:fs';
import path from 'node:path';
import { FOOD_BY_ID, nutrientsFor, toGrams } from './foods.js';

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
export const NUTRIENTS = ['kcal', 'carbs', 'fat', 'protein', 'sodium', 'sugar'];
const DEFAULT_GOALS = { kcal: 2000, carbs: 250, fat: 65, protein: 120, sodium: 2300, sugar: 50, water: 2500 };

export class Store {
  constructor(file) {
    this.file = file;
    this.data = { nextId: 1, foods: [], water: [], exercise: [], weights: [], notes: [], customFoods: [], chats: [], goals: { ...DEFAULT_GOALS }, seeded: false };
    try {
      this.data = { ...this.data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch {
      /* first run: start empty */
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data));
  }

  id() {
    return this.data.nextId++;
  }

  addFood({ date, meal, foodId, qty, unit }) {
    const food = FOOD_BY_ID[foodId];
    if (!food) throw new Error(`unknown food ${foodId}`);
    if (!MEALS.includes(meal)) throw new Error(`unknown meal ${meal}`);
    const grams = toGrams(food, qty, unit);
    if (grams == null || !(qty > 0)) throw new Error(`bad quantity ${qty} ${unit}`);
    const entry = { id: this.id(), date, meal, foodId, name: food.name, nameHi: food.nameHi, qty, unit, grams, ...nutrientsFor(food, grams), at: new Date().toISOString() };
    this.data.foods.push(entry);
    this.save();
    return entry;
  }

  addWater(date, ml) {
    if (!(ml > 0)) throw new Error('ml must be positive');
    const entry = { id: this.id(), date, ml, at: new Date().toISOString() };
    this.data.water.push(entry);
    this.save();
    return entry;
  }

  addExercise(date, ex) {
    const entry = { id: this.id(), date, ...ex, at: new Date().toISOString() };
    this.data.exercise.push(entry);
    this.save();
    return entry;
  }

  /** Remove a food, water or exercise entry by id. Returns what it removed, or null. */
  remove(id) {
    for (const key of ['foods', 'water', 'exercise']) {
      const i = this.data[key].findIndex((e) => e.id === id);
      if (i >= 0) {
        const [gone] = this.data[key].splice(i, 1);
        this.save();
        return { kind: key, entry: gone };
      }
    }
    return null;
  }

  /** Remove every food, water and exercise entry of one day (the app's "start today fresh" for testing). */
  clearDay(date) {
    let n = 0;
    for (const key of ['foods', 'water', 'exercise']) {
      const before = this.data[key].length;
      this.data[key] = this.data[key].filter((e) => e.date !== date);
      n += before - this.data[key].length;
    }
    if (n) this.save();
    return n;
  }

  /** Remove the most recently added entry of the day. */
  undoLast(date) {
    const all = ['foods', 'water', 'exercise'].flatMap((k) => this.data[k].filter((e) => e.date === date));
    if (!all.length) return null;
    return this.remove(Math.max(...all.map((e) => e.id)));
  }

  // ---- chats: every conversation is kept, so "Clear" starts a new one without losing the old ones ----

  /** The chat in progress: the newest one, or a fresh one if there is none. */
  currentChat() {
    const last = this.data.chats.at(-1);
    return last ?? this.newChat();
  }

  /** Start a new chat. If the newest chat is still empty, that one is reused instead of piling up empty chats. */
  newChat() {
    const last = this.data.chats.at(-1);
    if (last && last.messages.length === 0) return last;
    const chat = { id: this.id(), startedAt: new Date().toISOString(), messages: [] };
    this.data.chats = [...this.data.chats, chat].slice(-100);
    this.save();
    return chat;
  }

  chat(id) {
    return this.data.chats.find((c) => c.id === id) ?? null;
  }

  addMessage(chatId, who, text) {
    const chat = this.chat(chatId);
    const clean = String(text ?? '').trim().slice(0, 1000);
    if (!chat || !['you', 'coach'].includes(who) || !clean) return null;
    chat.messages = [...chat.messages, { who, text: clean, at: new Date().toISOString() }].slice(-200);
    this.save();
    return chat;
  }

  deleteChat(id) {
    this.data.chats = this.data.chats.filter((c) => c.id !== id);
    this.save();
  }

  /** Newest first, empty chats left out, each with a title taken from the first thing the user said. */
  chatList() {
    return [...this.data.chats]
      .reverse()
      .filter((c) => c.messages.length)
      .map((c) => ({
        id: c.id,
        startedAt: c.startedAt,
        count: c.messages.length,
        title: (c.messages.find((m) => m.who === 'you')?.text ?? c.messages[0].text).slice(0, 80),
      }));
  }

  /** The last `limit` messages from chats OTHER than this one, oldest first: what the coach recalls after a clear. */
  earlierMessages(chatId, limit = 12) {
    const out = [];
    for (const chat of [...this.data.chats].reverse()) {
      if (chat.id === chatId) continue;
      out.unshift(...chat.messages.slice(-limit));
      if (out.length >= limit) break;
    }
    return out.slice(-limit);
  }

  /** Remember a lasting fact about the user ("vegetarian, no eggs"). Repeats are ignored, a fuller note replaces the shorter ones it contains, and the newest 12 are kept. */
  addNote(text) {
    const note = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const lower = note.toLowerCase();
    if (!note || this.data.notes.some((n) => n.toLowerCase().includes(lower))) return this.data.notes; // already covered
    // a fuller note replaces the shorter ones it contains ("vegetarian" -> "vegetarian, no eggs")
    this.data.notes = [...this.data.notes.filter((n) => !lower.includes(n.toLowerCase())), note].slice(-12);
    this.save();
    return this.data.notes;
  }

  removeNote(i) {
    if (Number.isInteger(i) && i >= 0 && i < this.data.notes.length) {
      this.data.notes.splice(i, 1);
      this.save();
    }
    return this.data.notes;
  }

  /** Log the body weight for a day (one per day: a second entry replaces the first). */
  addWeight(date, kg) {
    const n = Math.round(Number(kg) * 10) / 10;
    if (!(n >= 25 && n <= 250)) throw new Error('weight must be between 25 and 250 kg');
    this.data.weights = this.data.weights.filter((w) => w.date !== date);
    const entry = { id: this.id(), date, kg: n, at: new Date().toISOString() };
    this.data.weights.push(entry);
    this.data.weights.sort((a, b) => a.date.localeCompare(b.date));
    this.save();
    return entry;
  }

  /**
   * One row per day for the `days` days ending on `today` (oldest first), plus the weights in that range.
   * Used by the Analytics screen: totals per day, what was burned, the goals, and whether anything was logged.
   */
  history(days, today) {
    const n = Math.min(400, Math.max(1, Math.round(Number(days) || 90)));
    const end = new Date(`${today}T12:00:00Z`);
    const dates = Array.from({ length: n }, (_, i) => new Date(end.getTime() - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
    const first = dates[0];
    const sumBy = (rows, key) => {
      const m = new Map();
      for (const r of rows) if (r.date >= first && r.date <= today) m.set(r.date, (m.get(r.date) ?? 0) + (r[key] ?? 0));
      return m;
    };
    const foods = this.data.foods.filter((e) => e.date >= first && e.date <= today);
    const per = Object.fromEntries(['kcal', 'protein', 'carbs', 'fat'].map((k) => [k, sumBy(foods, k)]));
    const count = sumBy(foods.map((e) => ({ date: e.date, one: 1 })), 'one');
    const water = sumBy(this.data.water, 'ml');
    const burned = sumBy(this.data.exercise, 'kcal');
    const workouts = sumBy(this.data.exercise.map((e) => ({ date: e.date, one: 1 })), 'one');
    const g = this.data.goals;
    const r1 = (v) => Math.round((v ?? 0) * 10) / 10;
    return {
      goals: g,
      days: dates.map((date) => ({
        date,
        kcal: Math.round(per.kcal.get(date) ?? 0),
        protein: r1(per.protein.get(date)),
        carbs: r1(per.carbs.get(date)),
        fat: r1(per.fat.get(date)),
        water_ml: water.get(date) ?? 0,
        burned: Math.round(burned.get(date) ?? 0),
        workouts: workouts.get(date) ?? 0,
        goal_kcal: g.kcal,
        goal_protein: g.protein,
        goal_water: g.water,
        logged: (count.get(date) ?? 0) > 0,
      })),
      weights: this.data.weights.filter((w) => w.date >= first && w.date <= today).map(({ date, kg, demo }) => (demo ? { date, kg, demo: true } : { date, kg })),
    };
  }

  setGoals(goals) {
    for (const k of Object.keys(DEFAULT_GOALS)) if (goals[k] > 0) this.data.goals[k] = Number(goals[k]);
    this.save();
    return this.data.goals;
  }

  diary(date) {
    const foods = this.data.foods.filter((e) => e.date === date);
    const totals = Object.fromEntries(NUTRIENTS.map((n) => [n, Math.round(foods.reduce((s, e) => s + e[n], 0) * 10) / 10]));
    const exercise = this.data.exercise.filter((e) => e.date === date);
    const burned = exercise.reduce((s, e) => s + (e.kcal ?? 0), 0);
    const goals = this.data.goals;
    const remaining = Object.fromEntries(NUTRIENTS.map((n) => [n, Math.round((goals[n] - totals[n] + (n === 'kcal' ? burned : 0)) * 10) / 10]));
    return {
      date,
      meals: Object.fromEntries(MEALS.map((m) => [m, foods.filter((e) => e.meal === m)])),
      totals,
      goals,
      remaining,
      burned,
      water_ml: this.data.water.filter((e) => e.date === date).reduce((s, e) => s + e.ml, 0),
      water: this.data.water.filter((e) => e.date === date), // each entry, so a wrong one can be removed
      exercise,
    };
  }
}
