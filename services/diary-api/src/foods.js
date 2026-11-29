// The food list. One data file (src/data/foods.tsv) is the single source: this module reads it at startup, and the
// parser, the AI prompt, the diary, the Foods screen and the coach all use what is built here (the coach reads it
// through the API). Values are ESTIMATES per 100 g written for this project from typical published ranges (IFCT 2017,
// USDA); they are not lab data, and every food says so with `verified: false`.
//
// One row per food, pipe-separated, "#" starts a comment:
//   id | name | Hindi name | Latin aliases | Devanagari aliases | category |
//   kcal | carbs | fat | protein | fibre | sodium mg | sugar | servings (unit:grams;unit:grams, first = default) | flags
// flags: staple (shown to the AI in every request), raw (an uncooked ingredient, shown to the AI only when the user
//   talks about raw or weighed ingredients), sweet, and what it contains: dairy egg meat fish
//   ("meat" is stored as `chicken`, the category the diet rules use for all meat; shellfish counts as fish).
import fs from 'node:fs';

export const CATEGORIES = {
  bread: 'Breads & rotis', rice: 'Rice & grains', dal: 'Dal & legumes', veg: 'Vegetable dishes', paneer: 'Paneer dishes',
  dairy: 'Dairy', egg: 'Egg dishes', meat: 'Chicken & meat', fish: 'Fish & seafood', south: 'South Indian', snack: 'Snacks & street food',
  sweet: 'Sweets & desserts', fruit: 'Fruits', nuts: 'Nuts & seeds', drink: 'Drinks', western: 'Fast food & western',
  packaged: 'Packaged & bakery', fitness: 'Fitness & protein', condiment: 'Fats, chutneys & sides', salad: 'Salads & raw', breakfast: 'Breakfast',
};
const UNIT_ALLOWED = new Set(['piece', 'katori', 'glass', 'cup', 'plate', 'tbsp', 'tsp', 'scoop', 'handful', 'bottle']);
const CONTAINS_FLAGS = { dairy: 'dairy', egg: 'egg', meat: 'chicken', fish: 'fish' };

const UNIT_G = { g: 1, ml: 1, l: 1000 };

function parseRow(line, n) {
  const c = line.split('|').map((x) => x.trim());
  if (c.length !== 15) throw new Error(`foods.tsv line ${n}: expected 15 columns, got ${c.length}`);
  const [id, name, nameHi, aliases, hiAliases, category, kcal, carbs, fat, protein, fibre, sodium, sugar, servings, flags] = c;
  const num = (v, what) => { const x = Number(v); if (!Number.isFinite(x) || x < 0) throw new Error(`foods.tsv line ${n} (${id}): bad ${what} "${v}"`); return x; };
  if (!(category in CATEGORIES)) throw new Error(`foods.tsv line ${n} (${id}): unknown category "${category}"`);
  const sv = Object.fromEntries(servings.split(';').filter(Boolean).map((p) => {
    const [u, g] = p.split(':');
    if (!UNIT_ALLOWED.has(u) || !(Number(g) > 0)) throw new Error(`foods.tsv line ${n} (${id}): bad serving "${p}"`);
    return [u, Number(g)];
  }));
  if (!Object.keys(sv).length) throw new Error(`foods.tsv line ${n} (${id}): no servings`);
  const f = new Set(flags.split(/\s+/).filter(Boolean));
  const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  return {
    id, name, nameHi: nameHi || name, category,
    contains: Object.keys(CONTAINS_FLAGS).filter((k) => f.has(k)).map((k) => CONTAINS_FLAGS[k]),
    // The plain English name counts as an alias too (not names with a slash or brackets: "Roti / Chapati" lists its own).
    aliases: [...new Set([...(/[/(]/.test(name) ? [] : [name.toLowerCase()]), ...split(aliases), ...split(hiAliases)])],
    sweet: f.has('sweet'), staple: f.has('staple'), raw: f.has('raw'),
    servings: sv,
    per100: { kcal: num(kcal, 'kcal'), carbs: num(carbs, 'carbs'), fat: num(fat, 'fat'), protein: num(protein, 'protein'), fibre: num(fibre, 'fibre'), sodium: num(sodium, 'sodium'), sugar: num(sugar, 'sugar') },
    verified: false,
    custom: false,
  };
}

export function parseFoods(text) {
  return text.split('\n').map((l, i) => [l, i + 1]).filter(([l]) => l.trim() && !l.trim().startsWith('#')).map(([l, n]) => parseRow(l, n));
}

export const FOODS = parseFoods(fs.readFileSync(new URL('./data/foods.tsv', import.meta.url), 'utf8'));

export const FOOD_BY_ID = Object.fromEntries(FOODS.map((f) => [f.id, f]));

export function defaultUnit(food) {
  return Object.keys(food.servings)[0];
}

/** Grams for `qty` of `unit`, or null if this food has no such unit. */
export function toGrams(food, qty, unit) {
  const per = UNIT_G[unit] ?? food.servings[unit];
  return per == null ? null : qty * per;
}

export function nutrientsFor(food, grams) {
  const k = grams / 100;
  const out = {};
  for (const [key, v] of Object.entries(food.per100)) out[key] = Math.round(v * k * 10) / 10;
  out.kcal = Math.round(out.kcal);
  return out;
}

// ---- Custom foods: added by the user (by hand, or after the AI estimated the macros). Kept in the store file
// and loaded into this same table at startup, so the parser, the AI prompt and the diary all see them.
export const CUSTOM_UNITS = ['piece', 'katori', 'glass', 'cup', 'plate', 'tbsp', 'tsp', 'scoop', 'handful', 'bottle'];
export const MAX_CUSTOM = 300;

/** Bumps on every custom-food change, so caches built from the table (aliases, the AI prompt) know to rebuild. */
export let foodsVersion = 0;

const num = (v, lo, hi, what) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${what} must be between ${lo} and ${hi}`);
  return n;
};

/** Validate a custom food and turn "values per serving" into the table's per-100 g shape. Throws on bad input. */
export function buildCustomFood(def) {
  const name = String(def?.name ?? '').trim().slice(0, 60);
  if (name.length < 2) throw new Error('give the food a name');
  const unit = CUSTOM_UNITS.includes(def.unit) ? def.unit : 'piece';
  const grams = num(def.grams, 1, 2000, 'serving size in grams');
  const k = 100 / grams;
  const kcal = num(def.kcal, 0, 3000, 'calories');
  const protein = num(def.protein ?? 0, 0, 300, 'protein');
  const carbs = num(def.carbs ?? 0, 0, 500, 'carbs');
  const fat = num(def.fat ?? 0, 0, 300, 'fat');
  // Atwater check: 4/4/9 kcal per gram of protein/carbs/fat. A wild mismatch is almost certainly a typo.
  const implied = protein * 4 + carbs * 4 + fat * 9;
  if (kcal > 20 && Math.abs(implied - kcal) > Math.max(60, kcal * 0.5)) {
    throw new Error(`calories (${kcal}) do not match the macros (about ${Math.round(implied)} kcal); check the numbers`);
  }
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, '-').replace(/^-|-$/g, '') || 'food'}`;
  const aliases = [...new Set([name.toLowerCase(), ...(Array.isArray(def.aliases) ? def.aliases : String(def.aliases ?? '').split(','))
    .map((a) => String(a).toLowerCase().trim()).filter((a) => a.length >= 2 && a.length <= 40)])].slice(0, 10);
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    id, name, nameHi: String(def.nameHi || name), contains: [], aliases, servings: { [unit]: grams },
    per100: { kcal: r1(kcal * k), carbs: r1(carbs * k), fat: r1(fat * k), protein: r1(protein * k), sodium: 0, sugar: 0 },
    verified: false, custom: true,
  };
}

export function addCustomFood(def) {
  const food = buildCustomFood(def);
  if (FOOD_BY_ID[food.id] && !FOOD_BY_ID[food.id].custom) throw new Error(`"${food.name}" is already in the built-in list`);
  const old = FOODS.findIndex((f) => f.id === food.id);
  if (old >= 0) FOODS[old] = food; // same name again: update it
  else {
    if (FOODS.filter((f) => f.custom).length >= MAX_CUSTOM) throw new Error('too many custom foods');
    FOODS.push(food);
  }
  FOOD_BY_ID[food.id] = food;
  foodsVersion++;
  return food;
}

export function removeCustomFood(id) {
  const i = FOODS.findIndex((f) => f.id === id && f.custom);
  if (i < 0) return false;
  FOODS.splice(i, 1);
  delete FOOD_BY_ID[id];
  foodsVersion++;
  return true;
}

/** The custom foods, in the shape the store keeps (they are rebuilt through addCustomFood at startup). */
export const customFoodDefs = () => FOODS.filter((f) => f.custom).map((f) => ({ ...f }));

/** Startup: put the saved custom foods back into the table. */
export function loadCustomFoods(list) {
  for (const f of Array.isArray(list) ? list : []) {
    if (f?.id && f.per100 && f.servings && !FOOD_BY_ID[f.id]) {
      const food = { ...f, custom: true };
      FOODS.push(food);
      FOOD_BY_ID[food.id] = food;
    }
  }
  foodsVersion++;
}
