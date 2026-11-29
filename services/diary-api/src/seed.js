// Demo history: about 75 days of a believable user, so a fresh install looks like an app in real use.
// Deterministic (seeded random numbers), written once, and only the days BEFORE today: today stays live.
// Turn it off with DEMO_HISTORY=0.
import { FOOD_BY_ID, nutrientsFor, toGrams } from './foods.js';

export const DEMO = {
  days: 75,
  startKg: 79.0,
  endKg: 74.4,
  // Matches what the coach calculates for the demo profile (28 y, 172 cm, 74 kg, goal 68 kg).
  goals: { kcal: 1540, protein: 82, carbs: 207, fat: 43, water: 2500 },
};

/** Small seeded random number generator (mulberry32): same seed, same history. */
export function rng(seed = 20261129) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Meal options: [foodId, qty, unit]. Realistic Indian home food, a little heavier at weekends.
const BREAKFAST = [
  [['poha', 1, 'plate'], ['chai', 1, 'cup']],
  [['idli', 3, 'piece'], ['sambar', 1, 'katori'], ['chai', 1, 'cup']],
  [['oats', 1, 'katori'], ['milk', 1, 'cup'], ['banana', 1, 'piece']],
  [['egg', 2, 'piece'], ['bread', 1, 'piece'], ['chai', 1, 'cup']],
  [['upma', 1, 'katori'], ['chai', 1, 'cup']],
  [['omelette', 1, 'piece'], ['bread', 2, 'piece'], ['milk', 1, 'cup']],
];
const BREAKFAST_WEEKEND = [
  [['aloo-paratha', 2, 'piece'], ['curd', 1, 'katori'], ['chai', 1, 'cup']],
  [['dosa', 2, 'piece'], ['sambar', 1, 'katori'], ['chai', 1, 'cup']],
  [['paneer-paratha', 2, 'piece'], ['chai', 1, 'cup']],
];
const LUNCH = [
  [['roti', 2, 'piece'], ['dal', 1, 'katori'], ['sabzi', 1, 'katori'], ['curd', 1, 'katori']],
  [['rice', 1, 'katori'], ['rajma', 1, 'katori'], ['curd', 1, 'katori']],
  [['roti', 1, 'piece'], ['chole', 1, 'katori'], ['rice', 1, 'katori']],
  [['roti', 2, 'piece'], ['palak-paneer', 1, 'katori'], ['chaas', 1, 'glass']],
  [['rice', 1, 'katori'], ['dal', 1, 'katori'], ['bhindi', 1, 'katori'], ['chaas', 1, 'glass']],
  [['roti', 2, 'piece'], ['chicken-curry', 1, 'katori'], ['sabzi', 1, 'katori']],
];
const LUNCH_WEEKEND = [
  [['biryani', 1, 'plate'], ['curd', 1, 'katori']],
  [['roti', 3, 'piece'], ['paneer-bhurji', 1, 'katori'], ['dal', 1, 'katori'], ['lassi', 1, 'glass']],
  [['rice', 1, 'plate'], ['chole', 1, 'katori'], ['curd', 1, 'katori']],
];
const SNACKS = [
  [['chai', 1, 'cup'], ['almonds', 1, 'handful']],
  [['apple', 1, 'piece']],
  [['banana', 1, 'piece'], ['chai', 1, 'cup']],
  [['whey', 1, 'scoop']],
  [['chaas', 1, 'glass'], ['almonds', 1, 'handful']],
  [['coconut-water', 1, 'glass'], ['apple', 1, 'piece']],
];
const SNACKS_TREAT = [
  [['samosa', 1, 'piece'], ['chai', 1, 'cup']],
  [['pakora', 1, 'handful'], ['chai', 1, 'cup']],
  [['vada-pav', 1, 'piece'], ['chai', 1, 'cup']],
];
const DINNER = [
  [['roti', 2, 'piece'], ['paneer-bhurji', 1, 'katori']],
  [['khichdi', 1, 'katori'], ['curd', 1, 'katori']],
  [['roti', 2, 'piece'], ['chicken-curry', 1, 'katori'], ['sabzi', 1, 'katori']],
  [['roti', 2, 'piece'], ['dal', 1, 'katori'], ['sabzi', 1, 'katori']],
  [['chicken-breast', 1, 'piece'], ['sabzi', 1, 'katori'], ['roti', 1, 'piece']],
  [['roti', 2, 'piece'], ['fish-curry', 1, 'katori'], ['bhindi', 1, 'katori']],
];
const DESSERT = [[['gulab-jamun', 2, 'piece']], [['lassi', 1, 'glass']]];

// Workouts: about 4 days a week. Cardio uses MET x 74 kg x hours; camera sets use their own estimate.
const CARDIO = [['walk', 3.5, 30, 45], ['brisk walk', 4.3, 25, 40], ['running', 9.8, 18, 28], ['yoga', 2.5, 30, 40], ['cycling', 7.5, 25, 35]];
const CAMERA = [['Squats (camera)', 12, 18, 0.5], ['Lunges (camera)', 10, 16, 0.55], ['Push-ups (camera)', 8, 14, 0.45], ['Jumping jacks (camera)', 30, 45, 0.2]];

const pick = (r, list) => list[Math.floor(r() * list.length)];
const iso = (d) => d.toISOString().slice(0, 10);

/** The demo rows for the `DEMO.days` days before `today` (YYYY-MM-DD). Pure: nothing is written. */
export function buildDemo(today, seed) {
  const r = rng(seed);
  const end = new Date(`${today}T12:00:00Z`);
  const foods = [];
  const water = [];
  const exercise = [];
  const weights = [];
  // About 6 days with nothing logged at all (busy days, travel).
  const missed = new Set();
  while (missed.size < 6) missed.add(2 + Math.floor(r() * (DEMO.days - 4)));

  for (let i = DEMO.days; i >= 1; i--) {
    const day = new Date(end.getTime() - i * 86400000);
    const date = iso(day);
    const dow = day.getUTCDay();
    const weekend = dow === 0 || dow === 6;
    const at = (h, m) => `${date}T${String(h - 5).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`; // IST to UTC

    // Weight: trends down (a little faster at first), daily noise, logged on most mornings.
    const t = (DEMO.days - i) / (DEMO.days - 1);
    const trend = DEMO.startKg - (DEMO.startKg - DEMO.endKg) * (0.82 * t + 0.18 * (1 - (1 - t) ** 2));
    const noise = (r() - 0.5) * 0.8 + (weekend ? 0.15 : 0);
    if (!missed.has(i) && r() < 0.86) weights.push({ date, kg: Math.round((trend + noise) * 10) / 10, at: at(7, 15), demo: true });

    if (missed.has(i)) continue;

    const add = (meal, items, h) => {
      for (const [foodId, qty, unit] of items) {
        const food = FOOD_BY_ID[foodId];
        if (!food) throw new Error(`demo food missing: ${foodId}`);
        const grams = toGrams(food, qty, unit);
        foods.push({ date, meal, foodId, name: food.name, nameHi: food.nameHi, qty, unit, grams, ...nutrientsFor(food, grams), at: at(h, Math.floor(r() * 50)) });
      }
    };
    add('breakfast', pick(r, weekend && r() < 0.7 ? BREAKFAST_WEEKEND : BREAKFAST), 8);
    add('lunch', pick(r, weekend && r() < 0.6 ? LUNCH_WEEKEND : LUNCH), 13);
    add('snacks', pick(r, (weekend ? r() < 0.55 : r() < 0.12) ? SNACKS_TREAT : SNACKS), 17);
    add('dinner', pick(r, DINNER), 20);
    if (weekend && r() < 0.45) add('dinner', pick(r, DESSERT), 21);

    // Water in 250-500 ml steps, 1.5 to 3.2 litres a day.
    let ml = 0;
    const goalMl = 1500 + Math.round(r() * 1700);
    for (let h = 8; ml < goalMl; h += 1 + Math.floor(r() * 2)) {
      const step = r() < 0.5 ? 250 : 500;
      water.push({ date, ml: step, at: at(Math.min(h, 22), Math.floor(r() * 59)) });
      ml += step;
    }

    // Exercise on about 4 days a week; Sunday is mostly a rest day.
    if (r() < (dow === 0 ? 0.3 : 0.74)) {
      if (r() < 0.6) {
        const [name, met, lo, hi] = pick(r, CARDIO);
        const minutes = lo + Math.floor(r() * (hi - lo + 1));
        exercise.push({ date, kind: 'cardio', name, minutes, kcal: Math.round((met * 74 * minutes) / 60), at: at(7, 0) });
      }
      if (r() < 0.55) {
        const sets = 2 + Math.floor(r() * 2);
        for (let s = 0; s < sets; s++) {
          const [name, lo, hi, perRep] = pick(r, CAMERA);
          const reps = lo + Math.floor(r() * (hi - lo + 1));
          exercise.push({ date, kind: 'strength', name, sets: 1, reps, weight: null, kcal: Math.max(3, Math.round(reps * perRep)), at: at(19, s * 4) });
        }
      }
    }
  }
  return { foods, water, exercise, weights };
}

/** Write the demo history into the store once. Returns true when it seeded. */
export function seedDemo(store, today, { env = process.env, seed } = {}) {
  if (env.DEMO_HISTORY === '0' || store.data.seeded) return false;
  const demo = buildDemo(today, seed);
  const withId = (rows) => rows.map((row) => ({ id: store.id(), ...row }));
  store.data.foods = [...withId(demo.foods), ...store.data.foods];
  store.data.water = [...withId(demo.water), ...store.data.water];
  store.data.exercise = [...withId(demo.exercise), ...store.data.exercise];
  const own = new Set((store.data.weights ?? []).map((w) => w.date));
  store.data.weights = [...withId(demo.weights.filter((w) => !own.has(w.date))), ...(store.data.weights ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  store.data.goals = { ...store.data.goals, ...DEMO.goals };
  store.data.seeded = true;
  store.data.demoTagged = true;
  store.save();
  return true;
}

/**
 * Stores seeded before sample weigh-ins were marked: mark them now (once), so the app can fit them to the
 * user's own weight. Every weigh-in before today in such a store is a sample: the app had no way to log weight.
 */
export function tagDemoWeights(store, today) {
  if (!store.data.seeded || store.data.demoTagged) return false;
  for (const w of store.data.weights ?? []) if (w.date < today) w.demo = true;
  store.data.demoTagged = true;
  store.save();
  return true;
}
