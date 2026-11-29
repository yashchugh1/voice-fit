import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance } from '../src/parser.js';
import { Store } from '../src/store.js';

const at = (text, hour = 9) => parseUtterance(text, { hour });

test('hinglish breakfast with two items', () => {
  const r = at('aaj breakfast mein 2 aloo parantha aur ek glass doodh');
  assert.equal(r.intent, 'log_food');
  assert.equal(r.meal, 'breakfast');
  assert.equal(r.items.length, 2);
  assert.deepEqual([r.items[0].foodId, r.items[0].qty, r.items[0].unit], ['aloo-paratha', 2, 'piece']);
  assert.deepEqual([r.items[1].foodId, r.items[1].qty, r.items[1].unit], ['milk', 1, 'glass']);
  assert.equal(r.items[1].grams, 250);
  assert.ok(r.items.every((i) => i.confident));
});

test('number words, plurals and default meal by hour', () => {
  const r = at('maine teen roti aur ek katori dal khayi', 20);
  assert.equal(r.meal, 'dinner');
  assert.deepEqual(r.items.map((i) => [i.foodId, i.qty]), [['roti', 3], ['dal', 1]]);
  assert.equal(at('two eggs', 8).items[0].qty, 2);
  assert.equal(at('2 rotis', 13).meal, 'lunch');
});

test('grams, half and fractions', () => {
  assert.equal(at('200g paneer').items[0].grams, 200);
  assert.equal(at('aadha katori rice').items[0].grams, 75);
  assert.equal(at('1/2 glass chaas').items[0].grams, 125);
});

test('unknown food is flagged, not guessed', () => {
  const r = at('khaya ek zorgblat');
  assert.equal(r.intent, 'log_food');
  assert.equal(r.items[0].foodId, null);
  assert.equal(r.items[0].confident, false);
});

test('ambiguous name is not confident', () => {
  assert.equal(at('ek aloo').items[0].confident, false);
});

test('water, remaining, undo', () => {
  assert.deepEqual(at('500 ml paani add karo'), { intent: 'log_water', ml: 500 });
  assert.deepEqual(at('ek glass pani piya'), { intent: 'log_water', ml: 250 });
  assert.deepEqual(at('2 litre water'), { intent: 'log_water', ml: 2000 });
  assert.equal(at('aaj kitna bacha hai').intent, 'query_remaining');
  assert.equal(at('last wala hatao').intent, 'undo');
  assert.equal(at('coconut water').intent, 'log_food');
});

test('exercise', () => {
  const w = at('30 minute walk kiya');
  assert.deepEqual([w.intent, w.kind, w.name, w.minutes, w.kcal], ['log_exercise', 'cardio', 'walk', 30, 123]);
  const p = at('3 sets 10 pushups');
  assert.deepEqual([p.kind, p.name, p.sets, p.reps], ['strength', 'pushup', 3, 10]);
  assert.equal(at('20 pushups').reps, 20);
});

test('devanagari: what Chrome hi-IN actually returns', () => {
  const r = at('आज नाश्ते में 2 आलू पराठा और एक गिलास दूध');
  assert.equal(r.meal, 'breakfast');
  assert.deepEqual(r.items.map((i) => [i.foodId, i.qty, i.unit]), [['aloo-paratha', 2, 'piece'], ['milk', 1, 'glass']]);
  assert.ok(r.items.every((i) => i.confident));

  const d = at('मैंने दो रोटी और एक कटोरी दाल खाई', 13);
  assert.equal(d.meal, 'lunch');
  assert.deepEqual(d.items.map((i) => [i.foodId, i.qty, i.unit]), [['roti', 2, 'piece'], ['dal', 1, 'katori']]);

  assert.equal(at('३ अंडे').items[0].qty, 3);
  assert.equal(at('आधा कटोरी चावल').items[0].grams, 75);
  assert.equal(at('डेढ़ गिलास छाछ').items[0].grams, 375);
});

test('devanagari: water, remaining, undo, exercise', () => {
  assert.deepEqual(at('500 मिली पानी'), { intent: 'log_water', ml: 500 });
  assert.deepEqual(at('एक गिलास पानी पिया'), { intent: 'log_water', ml: 250 });
  assert.equal(at('आज कितना बचा है').intent, 'query_remaining');
  assert.equal(at('आखिरी वाला हटाओ').intent, 'undo');
  assert.equal(at('नारियल पानी').intent, 'log_food');
  const w = at('30 मिनट वॉक किया');
  assert.deepEqual([w.kind, w.name, w.minutes], ['cardio', 'walk', 30]);
  const p = at('3 सेट 10 पुशअप');
  assert.deepEqual([p.kind, p.name, p.sets, p.reps], ['strength', 'pushup', 3, 10]);
});

test('calorie question about named foods shows them (then asks to log), not "remaining"', () => {
  const r = at('भाई दो रोटी और एक कटोरी दाल खाई है कितनी कैलोरी होगी बता दे', 13);
  assert.equal(r.intent, 'log_food');
  assert.deepEqual(r.items.map((i) => [i.foodId, i.qty, i.unit, i.confident]), [['roti', 2, 'piece', true], ['dal', 1, 'katori', true]]);
  assert.equal(at('bhai 2 roti kitni calorie hogi').items[0].foodId, 'roti');
  assert.equal(at('how many calories').intent, 'query_remaining');
  assert.equal(at('कितनी कैलोरी बची है').intent, 'query_remaining');
});

test('amount is the number next to the unit, not the first number said', () => {
  const r = at('भाई दो रोटी और एक मूंग दाल 200 ग्राम खाई है कितनी कैलोरी हुई बताओ', 13);
  assert.deepEqual(r.items.map((i) => [i.foodId, i.qty, i.unit, i.grams]), [['roti', 2, 'piece', 80], ['moong-dal', 200, 'g', 200]]);
  assert.equal(at('ek moong dal 150 gram').items[0].grams, 150);
  assert.equal(at('1 katori dal').items[0].grams, 180);
});

test('chatter is "unknown", never a guessed food', () => {
  assert.equal(at('आई लव दिस टाइम').intent, 'unknown');
  assert.equal(at('अभी कौन सी अंग्रेजी भाषा इंग्लिश भाषा का मिक्स करके बोल रही है भाई').intent, 'unknown');
  assert.equal(at('kya haal hai').intent, 'unknown');
  // an amount means they did mean a food we do not have
  assert.equal(at('2 zorgblat').items[0].foodId, null);
});

test('hindi food names come back for hindi replies', () => {
  assert.equal(at('2 roti').items[0].nameHi, 'रोटी');
  assert.equal(at('एक गिलास दूध').items[0].nameHi, 'दूध');
  assert.equal(at('rice').items[0].nameHi, 'चावल');
});

test('"what did I eat" is a diary question, not "what is left"', () => {
  assert.deepEqual(at('भाई मैंने ब्रेकफास्ट में क्या खाया था?'), { intent: 'query_diary', meal: 'breakfast' });
  assert.deepEqual(at('aaj maine lunch mein kya khaya tha'), { intent: 'query_diary', meal: 'lunch' });
  assert.deepEqual(at('what did I eat today'), { intent: 'query_diary' });
  assert.deepEqual(at('आज मैंने क्या खाया'), { intent: 'query_diary' });
  assert.equal(at('aaj kitna bacha hai').intent, 'query_remaining'); // still what is left
  assert.equal(at('maine roti khayi').intent, 'log_food'); // "khayi" alone is still a meal
});

test('thanks and goodbye end the chat, even when speech-to-text mishears "bhai"', () => {
  for (const t of ['Thanks, Wayne.', 'thanks bhai', 'Thank you', 'shukriya', 'धन्यवाद भाई', 'थैंक यू', 'ok bye']) {
    assert.equal(at(t).intent, 'end_chat', t);
  }
  // ambiguous words are NOT decided by keyword: the model judges them from the conversation
  for (const t of ['bas', 'bas ho gaya', 'ho gaya', "that's all", 'बस', 'bas itna hi']) assert.notEqual(at(t).intent, 'end_chat', t);
  // not goodbyes
  assert.equal(at('bas 2 roti').intent, 'log_food');
  assert.equal(at('thanks, ab 2 roti aur dal log karo').intent, 'log_food');
  assert.notEqual(at('thanks for the advice, what about paneer for dinner tonight').intent, 'end_chat');
});

test('empty input', () => {
  assert.equal(at('   ').intent, 'unknown');
});

test('store: totals, remaining with burned kcal, undo', () => {
  const s = new Store(null);
  s.addFood({ date: 'd', meal: 'lunch', foodId: 'roti', qty: 2, unit: 'piece' });
  s.addWater('d', 250);
  s.addExercise('d', { kind: 'cardio', name: 'walk', minutes: 30, kcal: 100 });
  let d = s.diary('d');
  assert.equal(d.totals.kcal, 238);
  assert.equal(d.remaining.kcal, 2000 - 238 + 100);
  assert.equal(d.water_ml, 250);
  assert.equal(s.undoLast('d').kind, 'exercise');
  assert.equal(s.undoLast('d').kind, 'water');
  assert.equal(s.undoLast('d').kind, 'foods');
  assert.equal(s.undoLast('d'), null);
  d = s.diary('d');
  assert.equal(d.totals.kcal, 0);
  assert.throws(() => s.addFood({ date: 'd', meal: 'lunch', foodId: 'roti', qty: 1, unit: 'katori' }));
});

test('store: a fuller note replaces the shorter ones it contains', () => {
  const s = new Store(null);
  s.addNote('vegetarian');
  s.addNote('no eggs');
  s.addNote('vegetarian, no eggs');
  assert.deepEqual(s.data.notes, ['vegetarian, no eggs']);
  s.addNote('vegetarian, no eggs, dairy allergy');
  assert.deepEqual(s.data.notes, ['vegetarian, no eggs, dairy allergy']);
  s.addNote('no eggs'); // already covered by a fuller note
  assert.deepEqual(s.data.notes, ['vegetarian, no eggs, dairy allergy']);
  s.addNote('likes dal');
  assert.deepEqual(s.data.notes, ['vegetarian, no eggs, dairy allergy', 'likes dal']);
});

test('store: remembered notes are trimmed, de-duplicated, capped at 12, and removable', () => {
  const s = new Store(null);
  s.addNote('  vegetarian,   no eggs ');
  s.addNote('VEGETARIAN, no eggs');
  s.addNote('');
  s.addNote(null);
  assert.deepEqual(s.data.notes, ['vegetarian, no eggs']);
  for (let i = 0; i < 15; i++) s.addNote(`diet ${'abcdefghijklmno'[i]}`);
  assert.equal(s.data.notes.length, 12);
  assert.equal(s.data.notes[0], 'diet d');
  assert.equal(s.data.notes.at(-1), 'diet o');
  s.removeNote(0);
  assert.equal(s.data.notes[0], 'diet e');
  s.removeNote(-1);
  s.removeNote(99);
  assert.equal(s.data.notes.length, 11);
  assert.equal(s.addNote('x'.repeat(500)).at(-1).length, 140);
});

test('alternatives carry the calories of one serving, and the amount flag says what was not said', () => {
  const dosa = at('dosa khaya').items[0];
  assert.equal(dosa.hadAmount, false);
  assert.ok(dosa.alternatives.every((a) => typeof a.kcal === 'number' && a.kcal > 0));
  assert.equal(at('2 dosa khaye').items[0].hadAmount, true);
});
