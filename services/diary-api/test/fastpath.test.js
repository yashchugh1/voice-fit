import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DATA_FILE = '';
delete process.env.PARSE_FAST;
const { fastRules } = await import('../src/server.js');

const foods = (r) => r.items.map((i) => `${i.qty}${i.foodId}`).join('+');

test('simple, fully understood sentences skip the AI', () => {
  assert.equal(foods(fastRules('do roti aur ek katori dal khayi', 13)), '2roti+1dal');
  assert.equal(foods(fastRules('aaj breakfast mein 2 aloo parantha aur ek glass doodh', 9)), '2aloo-paratha+1milk');
  assert.equal(fastRules('ek samosa aur chai', 17).source, 'rules');
  assert.equal(foods(fastRules('paneer khaya', 13)), '1paneer');
  assert.equal(fastRules('500 ml paani piya', 12).intent, 'log_water');
  assert.equal(fastRules('30 minute walk kiya', 12).intent, 'log_exercise');
});

test('anything unusual still goes to the AI', () => {
  assert.equal(fastRules('2 roti with ghee', 13), null);              // "ghee" would be dropped
  assert.equal(fastRules('roti dal chawal khaya', 13), null);          // rules only catch part of it
  assert.equal(fastRules('kitni calories bachi hai', 13), null);       // a question
  assert.equal(fastRules('can I eat a samosa', 13), null);
  assert.equal(fastRules('nahi, ek katori dal', 13), null);            // a correction
  assert.equal(fastRules('xyz abc', 13), null);                        // nothing recognised
  assert.equal(fastRules('ek do teen char paanch chhe saat aath nau das gyarah barah roti', 13), null); // long
});

test('PARSE_FAST=0 turns it off', () => {
  process.env.PARSE_FAST = '0';
  assert.equal(fastRules('do roti', 13), null);
  delete process.env.PARSE_FAST;
});
