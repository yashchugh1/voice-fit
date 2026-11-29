import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DATA_FILE = '';
delete process.env.SARVAM_API_KEY;
delete process.env.LLM_API_KEY;
const { app } = await import('../src/server.js');
const { llmEstimateFood } = await import('../src/llm.js');

const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
test.after(() => server.close());

const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const THALI = { name: 'Jowar thalipeeth', aliases: 'thalipeeth', unit: 'piece', grams: 80, kcal: 120, protein: 7, carbs: 16, fat: 3 };

test('a custom food is stored per 100 g, listed, and understood by the parser', async () => {
  const r = await post('/foods', THALI);
  assert.equal(r.status, 200);
  const food = await r.json();
  assert.equal(food.id, 'custom-jowar-thalipeeth');
  assert.equal(food.custom, true);
  assert.equal(food.per100.kcal, 150); // 120 kcal in 80 g

  const all = await (await fetch(`${base}/foods?all=1`)).json();
  assert.ok(all.length > 25 && all.some((f) => f.id === food.id));

  const parsed = await (await post('/parse', { text: '2 jowar thalipeeth breakfast mein', hour: 9 })).json();
  const item = parsed.items.find((i) => i.foodId === food.id);
  assert.ok(item && item.confident && item.qty === 2 && item.kcal === 240);
});

test('adding the same name again updates it; delete removes it; built-ins cannot be removed', async () => {
  await post('/foods', { ...THALI, kcal: 130 });
  const all = await (await fetch(`${base}/foods?all=1`)).json();
  assert.equal(all.filter((f) => f.id === 'custom-jowar-thalipeeth').length, 1);
  assert.equal((await fetch(`${base}/foods/custom-jowar-thalipeeth`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/foods/custom-jowar-thalipeeth`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${base}/foods/roti`, { method: 'DELETE' })).status, 404);
});

test('bad numbers are rejected', async () => {
  assert.equal((await post('/foods', { ...THALI, name: 'x' })).status, 400);
  assert.equal((await post('/foods', { ...THALI, grams: 0 })).status, 400);
  assert.equal((await post('/foods', { ...THALI, kcal: 900 })).status, 400); // macros say ~150
  assert.equal((await post('/foods', { ...THALI, name: 'Roti / Chapati' })).status, 200); // different id from "roti"
});

test('estimate needs an AI key', async () => {
  assert.equal((await post('/foods/estimate', { name: 'chilla' })).status, 503);
});

test('llmEstimateFood returns checked numbers, and null for nonsense', async () => {
  const env = { LLM_BASE_URL: 'http://x/v1', LLM_API_KEY: 'k', LLM_MODEL: 'm' };
  const reply = (obj) => async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(obj) } }] }) });
  const good = await llmEstimateFood('besan chilla', { env, fetchImpl: reply({ name: 'Besan chilla', unit: 'piece', grams: 70, kcal: 110, protein: 6, carbs: 13, fat: 4, aliases: ['cheela'], note: '1 medium chilla' }) });
  assert.equal(good.kcal, 110);
  assert.ok(good.aliases.includes('besan chilla'));
  assert.equal(await llmEstimateFood('x food', { env, fetchImpl: reply({ name: 'X', unit: 'piece', grams: 50, kcal: 900, protein: 1, carbs: 1, fat: 1 }) }), null);
});

// Coach upgrade: everyday foods and the spellings people actually say.
import { parseUtterance as parseForSpellings } from '../src/parser.js';

test('moong dal chilla in the spellings speech-to-text produces', () => {
  for (const text of ['2 moong dal chilla', 'moong daal chila', 'moong dal cheela', 'मूंग दाल चीला']) {
    const r = parseForSpellings(text, { hour: 9 });
    assert.equal(r.intent, 'log_food', text);
    assert.equal(r.items[0].foodId, 'moong-dal-chilla', text);
  }
});

test('new everyday foods are understood', () => {
  for (const [text, id] of [['ek uttapam', 'uttapam'], ['2 piece dhokla', 'dhokla'], ['tandoori chicken', 'tandoori-chicken'], ['ek katori kadhi', 'kadhi'], ['ek glass shikanji', 'nimbu-pani']]) {
    assert.equal(parseForSpellings(text, { hour: 13 }).items[0]?.foodId, id, text);
  }
});

import { fixVariants } from '../src/llm.js';
test('a different variant of a table food is not logged as that food', () => {
  const momo = { intent: 'log_food', meal: 'lunch', items: [{ raw: 'Veg Momos', foodId: 'momos', confident: true }] };
  const r = fixVariants(momo, 'maine 1 plate chicken momos khaye');
  assert.equal(r.items[0].foodId, null);
  assert.equal(r.items[0].raw, 'chicken momos');
  const idli = { intent: 'log_food', meal: 'breakfast', items: [{ raw: 'Idli', foodId: 'idli', confident: true }] };
  assert.equal(fixVariants(idli, 'add 2 ragi idli').items[0].raw, 'ragi idli');
  // the same variant, or no modifier, is left alone
  const curry = { intent: 'log_food', meal: 'dinner', items: [{ raw: 'Chicken Curry', foodId: 'chicken-curry', confident: true }] };
  assert.equal(fixVariants(curry, 'chicken curry khaya').items[0].foodId, 'chicken-curry');
  assert.equal(fixVariants(momo, '6 momos khaye').items[0].foodId, 'momos');
  // an Italian or Mexican salad is not the plain cucumber-tomato salad (50 kcal)
  const salad = { intent: 'log_food', meal: 'dinner', items: [{ raw: 'Salad', foodId: 'salad', confident: true }] };
  assert.equal(fixVariants(salad, 'add 1 bowl italian salad to dinner').items[0].raw, 'italian salad');
  assert.equal(fixVariants(salad, 'ek plate salad khaya').items[0].foodId, 'salad');
});

import { matchKnown } from '../src/llm.js';
import { addCustomFood, removeCustomFood } from '../src/foods.js';
test('an unmatched item named exactly like a saved food is matched to it', () => {
  const food = addCustomFood({ name: 'Mexican Salad', unit: 'katori', grams: 180, kcal: 180, protein: 5, carbs: 18, fat: 10, aliases: ['mexican salad'] });
  try {
    const parsed = { intent: 'log_food', meal: 'lunch', items: [{ raw: 'mexican salad', foodId: null, confident: false, alternatives: [], hadAmount: true }] };
    const r = matchKnown(parsed, 'lunch mein mexican salad khaya', 13);
    assert.equal(r.items[0].foodId, food.id);
    // a different dish is not forced onto the plain salad
    const other = { ...parsed, items: [{ raw: 'italian salad', foodId: null, confident: false, alternatives: [], hadAmount: true }] };
    assert.equal(matchKnown(other, 'italian salad khaya', 13).items[0].foodId, null);
  } finally {
    removeCustomFood(food.id);
  }
});

test('rulesOnly parses a short phrase without the AI', async () => {
  const r = await (await post('/parse', { text: '0.5 tsp ghee', rulesOnly: true })).json();
  assert.equal(r.source, 'rules');
  assert.equal(r.items[0].foodId, 'ghee');
});
