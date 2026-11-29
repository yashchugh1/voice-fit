import test from 'node:test';
import assert from 'node:assert/strict';
import { FOODS, CATEGORIES, parseFoods } from '../src/foods.js';

const norm = (a) => a.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const ALCOHOL = new Set(['whisky', 'wine']); // calories not in the three macros

test('the list is big and covers every category', () => {
  assert.ok(FOODS.length >= 500, `only ${FOODS.length} foods`);
  for (const c of Object.keys(CATEGORIES)) {
    assert.ok(FOODS.filter((f) => f.category === c).length >= 3, `category ${c} is nearly empty`);
  }
});

test('ids are unique, lower-case and hyphenated', () => {
  const ids = FOODS.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, id);
});

test('every food has a Hindi name, sane numbers, and calories that match the macros', () => {
  for (const f of FOODS) {
    const p = f.per100;
    assert.match(f.nameHi, /[ऀ-ॿ]/, `${f.id}: Hindi name`);
    assert.ok(p.kcal >= 0 && p.kcal <= 900, `${f.id}: kcal ${p.kcal}`);
    assert.ok(p.carbs + p.fat + p.protein <= 101, `${f.id}: macros add up to more than 100 g`);
    assert.ok(p.fibre <= p.carbs + 0.5, `${f.id}: more fibre than carbs`);
    assert.ok(p.sugar <= p.carbs + 0.5, `${f.id}: more sugar than carbs`);
    if (!ALCOHOL.has(f.id) && p.kcal > 20) {
      const implied = 4 * p.protein + 4 * (p.carbs - p.fibre * 0.5) + 9 * p.fat;
      assert.ok(Math.abs(implied - p.kcal) <= Math.max(40, p.kcal * 0.28), `${f.id}: ${p.kcal} kcal but macros say about ${Math.round(implied)}`);
    }
    for (const g of Object.values(f.servings)) assert.ok(g > 0 && g <= 2000, `${f.id}: serving ${g} g`);
  }
});

test('no two foods share a spelling (it would make the parser unsure which one was meant)', () => {
  const seen = new Map();
  const clashes = [];
  for (const f of FOODS) {
    for (const a of f.aliases) {
      const k = norm(a);
      if (k && seen.has(k) && seen.get(k) !== f.id) clashes.push(`"${k}": ${seen.get(k)} and ${f.id}`);
      seen.set(k, f.id);
    }
  }
  assert.deepEqual(clashes, []);
});

test('what a food contains is flagged, for the diet and allergy checks', () => {
  const by = (id) => FOODS.find((f) => f.id === id);
  assert.deepEqual(by('butter-chicken').contains.sort(), ['chicken', 'dairy']);
  assert.deepEqual(by('prawn-curry').contains, ['fish']);
  assert.deepEqual(by('egg-biryani').contains, ['egg']);
  assert.deepEqual(by('mutton-curry').contains, ['chicken']); // all land meat uses the "chicken" label the diet rules know
  assert.deepEqual(by('kaju-katli').contains, ['dairy']);
  assert.deepEqual(by('dal-fry').contains, []);
});

test('a bad row is rejected with the line number', () => {
  assert.throws(() => parseFoods('x|X|एक|a||nosuchcategory|1|1|1|1|1|1|1|piece:10|'), /line 1.*category/);
  assert.throws(() => parseFoods('x|X|एक|a||bread|1|1|1|1|1|1|1|bag:10|'), /serving/);
  assert.throws(() => parseFoods('x|X|एक|a||bread|1|1|1|1|1|1|1'), /15 columns/);
});

test('everyday foods are still found, and similar names stay apart', async () => {
  const { parseUtterance } = await import('../src/parser.js');
  const id = (t) => parseUtterance(t, { hour: 13 }).items?.[0]?.foodId;
  assert.equal(id('2 butter naan'), 'butter-naan');
  assert.equal(id('ek naan'), 'naan');
  assert.equal(id('ek katori toor dal'), 'toor-dal');
  assert.equal(id('ek katori dal'), 'dal');
  assert.equal(id('ek plate pani puri'), 'pani-puri');
  assert.equal(id('ek glass mango lassi'), 'mango-lassi');
  assert.equal(id('ek katori gajar halwa'), 'gajar-halwa');
  assert.equal(id('ek gulab jamun'), 'gulab-jamun');
});

test('a food with "pani" in its name is a food, not water', async () => {
  const { parseUtterance } = await import('../src/parser.js');
  assert.equal(parseUtterance('ek glass nimbu pani', { hour: 13 }).items?.[0]?.foodId, 'nimbu-pani');
  assert.equal(parseUtterance('ek glass paani piya', { hour: 13 }).intent, 'log_water');
  assert.equal(parseUtterance('500 ml water', { hour: 13 }).intent, 'log_water');
});

test('soya chunks means the dry chunks, not the curry', async () => {
  const { parseUtterance } = await import('../src/parser.js');
  const one = (t) => parseUtterance(t, { hour: 9 }).items?.[0];
  assert.equal(one('soya chunks').foodId, 'soya-chunks');
  const fifty = one('50 gram soya chunks');
  assert.equal(fifty.foodId, 'soya-chunks');
  assert.equal(fifty.kcal, 173); // 50 g dry: about 26 g protein, not a bowl of curry
  assert.ok(fifty.protein > 25);
  assert.equal(one('soya chunks ki sabzi').foodId, 'soya-chunks-curry');
  assert.equal(one('ek katori soya chunks sabzi').foodId, 'soya-chunks-curry');
  assert.equal(one('boiled soya chunks').foodId, 'soya-chunks-boiled');
  assert.equal(one('सोया चंक्स').foodId, 'soya-chunks');
});
