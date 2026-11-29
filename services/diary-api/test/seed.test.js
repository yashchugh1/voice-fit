import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDemo, DEMO, seedDemo } from '../src/seed.js';
import { Store } from '../src/store.js';

const TODAY = '2026-11-29';

test('demo history is deterministic and leaves today empty', () => {
  const a = buildDemo(TODAY);
  const b = buildDemo(TODAY);
  assert.deepEqual(a, b);
  const dates = new Set(a.foods.map((f) => f.date));
  assert.ok(!dates.has(TODAY));
  assert.ok(dates.size >= DEMO.days - 8 && dates.size <= DEMO.days - 4, `logged days ${dates.size}`);
  assert.ok(a.weights[0].kg > a.weights.at(-1).kg + 3, 'weight trends down');
  for (const f of a.foods) assert.ok(f.kcal > 0 && f.grams > 0);
});

test('seedDemo writes once, sets the goals, and can be turned off', () => {
  const off = new Store('');
  assert.equal(seedDemo(off, TODAY, { env: { DEMO_HISTORY: '0' } }), false);
  assert.equal(off.data.foods.length, 0);

  const s = new Store('');
  assert.equal(seedDemo(s, TODAY, { env: {} }), true);
  const n = s.data.foods.length;
  assert.equal(seedDemo(s, TODAY, { env: {} }), false);
  assert.equal(s.data.foods.length, n);
  assert.equal(s.data.goals.kcal, DEMO.goals.kcal);
  assert.equal(new Set(s.data.foods.map((f) => f.id)).size, n, 'ids are unique');
});

test('history() gives one row per day, oldest first, with weights', () => {
  const s = new Store('');
  seedDemo(s, TODAY, { env: {} });
  s.addWeight(TODAY, 74.1);
  const h = s.history(30, TODAY);
  assert.equal(h.days.length, 30);
  assert.equal(h.days.at(-1).date, TODAY);
  assert.equal(h.days[0].date, '2026-10-31');
  assert.equal(h.days.at(-1).logged, false);
  assert.ok(h.days.filter((d) => d.logged).length >= 25);
  assert.equal(h.weights.at(-1).kg, 74.1);
  assert.ok(h.days.every((d) => d.goal_kcal === DEMO.goals.kcal));
});

test('addWeight keeps one entry per day and checks the range', () => {
  const s = new Store('');
  s.addWeight(TODAY, 75);
  s.addWeight(TODAY, 74.6);
  assert.deepEqual(s.data.weights.map((w) => w.kg), [74.6]);
  assert.throws(() => s.addWeight(TODAY, 3));
});

test('sample weigh-ins are marked, and older stores get marked once', async () => {
  const { tagDemoWeights } = await import('../src/seed.js');
  const s = new Store(null);
  seedDemo(s, TODAY, { env: {} });
  assert.ok(s.data.weights.length > 0 && s.data.weights.every((w) => w.demo));
  assert.ok(s.history(90, TODAY).weights.every((w) => w.demo === true));
  const old = new Store(null);
  old.data.seeded = true;
  old.data.weights = [{ id: 1, date: '2026-10-01', kg: 79 }, { id: 2, date: TODAY, kg: 78 }];
  assert.equal(tagDemoWeights(old, TODAY), true);
  assert.deepEqual(old.data.weights.map((w) => !!w.demo), [true, false]);
  assert.equal(tagDemoWeights(old, TODAY), false);
});
