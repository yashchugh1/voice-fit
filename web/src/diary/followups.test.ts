import { describe, expect, it } from 'vitest';
import type { ParsedItem } from './api';
import { gheePhrase, isExerciseWithoutMinutes, isMealOnly, mealIn, plan, readChoice, readMeal, readGhee, vagueAmountPhrase, wantsAutoGhee, type FoodPending } from './followups';
import { isYes, leftoverWords } from './replies';

const item = (o: Partial<ParsedItem>): ParsedItem => ({ raw: 'x', foodId: 'x', name: 'X', qty: 1, unit: 'piece', kcal: 100, confident: true, hadAmount: true, alternatives: [], ...o });
const meal = (...items: ParsedItem[]): FoodPending => ({ intent: 'log_food', meal: 'lunch', items });

describe('plan: which questions are worth asking', () => {
  it('asks nothing when the amounts are said and nothing is unclear', () => {
    expect(plan(meal(item({ foodId: 'dal', unit: 'katori' })), 'lunch mein ek katori dal')).toEqual([]);
  });
  it('asks "how much" once for several foods whose amount was not said', () => {
    const p = meal(item({ foodId: 'dal', hadAmount: false }), item({ foodId: 'rice', hadAmount: false }));
    expect(plan(p, 'lunch mein dal chawal khaya')).toEqual([{ kind: 'amount', idx: [0, 1] }]);
  });
  it('does not bother about small items', () => {
    expect(plan(meal(item({ foodId: 'ketchup', hadAmount: false, kcal: 17 })), 'ketchup at dinner')).toEqual([]);
  });
  it('asks which one for two close foods, with the choice first', () => {
    const dosa = item({ foodId: 'dosa', confident: false, hadAmount: false, alternatives: [{ id: 'dosa', name: 'Plain Dosa', kcal: 134 }, { id: 'masala-dosa', name: 'Masala Dosa', kcal: 350 }] });
    expect(plan(meal(dosa), 'nashte mein dosa khaya')).toEqual([{ kind: 'choice', idx: 0 }, { kind: 'amount', idx: [0] }]);
  });
  it('asks about ghee on roti only when it was not said and no habit is remembered', () => {
    const roti = item({ foodId: 'roti', qty: 2 });
    expect(plan(meal(roti), 'raat ko 2 roti')).toEqual([{ kind: 'ghee' }]);
    expect(plan(meal(roti), 'raat ko 2 roti bina ghee')).toEqual([]);
    expect(plan(meal(roti), 'raat ko 2 roti', 'ghee')).toEqual([]);
    expect(plan(meal(roti, item({ foodId: 'ghee' })), 'raat ko 2 roti')).toEqual([]);
  });
  it('never asks more than two questions', () => {
    const p = meal(item({ foodId: 'roti', hadAmount: false }), item({ foodId: 'dal', confident: false, alternatives: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }));
    expect(plan(p, 'lunch roti dal').length).toBe(2);
  });
  it('applies a remembered ghee habit quietly', () => {
    expect(wantsAutoGhee(meal(item({ foodId: 'roti' })), 'raat ko 2 roti', 'ghee')).toBe(true);
    expect(wantsAutoGhee(meal(item({ foodId: 'roti' })), '2 roti', 'dry')).toBe(false);
    expect(wantsAutoGhee(meal(item({ foodId: 'roti' })), '2 roti bina ghee', 'ghee')).toBe(false);
  });
});

describe('reading the answers', () => {
  it('readChoice: ordinals and words from the names', () => {
    const alts = [{ name: 'Plain Dosa' }, { name: 'Masala Dosa' }];
    expect(readChoice('masala', alts)).toBe(1);
    expect(readChoice('plain wala', alts)).toBe(0);
    expect(readChoice('pehla', alts)).toBe(0);
    expect(readChoice('2', alts)).toBe(1);
    expect(readChoice('hmm', alts)).toBeNull();
  });
  it('readGhee', () => {
    expect(readGhee('ghee ke saath')).toBe('ghee');
    expect(readGhee('thoda ghee')).toBe('ghee');
    expect(readGhee('haan')).toBe('ghee');
    expect(readGhee('bina ghee')).toBe('dry');
    expect(readGhee('ghee nahi')).toBe('dry');
    expect(readGhee('sukhi')).toBe('dry');
    expect(readGhee('pata nahi')).toBe('skip');
    expect(readGhee('banana')).toBeNull();
  });
  it('gheePhrase: half a teaspoon a roti, less or more when asked, an exact amount when given', () => {
    expect(gheePhrase('ghee ke saath', 2)).toBe('1 tsp ghee');
    expect(gheePhrase('thoda ghee', 4)).toBe('1 tsp ghee');
    expect(gheePhrase('zyada ghee', 2)).toBe('2 tsp ghee');
    expect(gheePhrase('1 spoon ghee', 2)).toBe('1 spoon ghee');
    expect(gheePhrase('ghee', 1)).toBe('0.5 tsp ghee');
  });
  it('vagueAmountPhrase: "thodi" and "zyada" become real amounts', () => {
    expect(vagueAmountPhrase('thodi si', item({ unit: 'katori', name: 'Dal' }))).toBe('0.5 katori Dal');
    expect(vagueAmountPhrase('zyada', item({ unit: 'katori', name: 'Dal' }))).toBe('2 katori Dal');
    expect(vagueAmountPhrase('2', item({ unit: 'katori' }))).toBeNull();
  });
});

describe('isExerciseWithoutMinutes', () => {
  it('flags a done walk with no duration only', () => {
    expect(isExerciseWithoutMinutes('walk kiya')).toBe(true);
    expect(isExerciseWithoutMinutes('aaj gym gaya tha')).toBe(true);
    expect(isExerciseWithoutMinutes('30 minute walk kiya')).toBe(false);
    expect(isExerciseWithoutMinutes('kitna walk karun?')).toBe(false);
    expect(isExerciseWithoutMinutes('2 roti khayi')).toBe(false);
  });
});

describe('isYes: the words people really say to confirm', () => {
  it.each(['haan', 'हाँ।', 'de do', 'दे दो।', 'jod do', 'daal do', 'add kar do', 'ok add it', 'lagao', 'yes please', 'confirm', 'go ahead', 'जोड़ दो', 'कर दो'])('%s is a yes', (t) => {
    expect(isYes(t.replace(/[।.]/g, ''))).toBe(true);
  });
  it('allows the waiting meal as a filler, but another meal is a correction', () => {
    expect(isYes('yes add it to lunch', 'lunch')).toBe(true);
    expect(isYes('yes add it to dinner', 'lunch')).toBe(false);
  });
  it.each(['nahi', 'no cancel', 'add one more roti and a dal', 'dal bhi add karo please wait', 'yes add it to lunch with dal', 'kitna bacha hai'])('%s is not a yes', (t) => {
    expect(isYes(t)).toBe(false);
  });
});

describe('leftoverWords: what is left of a yes once the yes-words are removed', () => {
  it('finds the stray word speech-to-text added, and the food in a new request', () => {
    expect(leftoverWords('hand add kar do')).toEqual(['hand']);
    expect(leftoverWords('dal bhi add karo')).toEqual(['dal', 'bhi']);
    expect(leftoverWords('haan add kar do')).toEqual([]);
  });
});

describe('which meal', () => {
  it('asks the meal first when the sentence does not name one, on top of the other questions', () => {
    const roti = item({ foodId: 'roti', qty: 4, unit: 'piece' });
    expect(plan(meal(item({ foodId: 'dal', unit: 'katori' })), 'ek katori dal')).toEqual([{ kind: 'meal' }]);
    expect(plan(meal(roti), 'maine 4 aloo parathe khaye')[0]).toEqual({ kind: 'meal' });
    expect(plan(meal(roti), 'maine 4 aloo parathe khaye').length).toBe(2); // meal + ghee
  });
  it('reads the meal from a sentence or an answer', () => {
    expect(readMeal('raat ko 2 roti')).toBe('dinner');
    expect(readMeal('lunch')).toBe('lunch');
    expect(readMeal('नाश्ते में')).toBe('breakfast');
    expect(readMeal('shaam ko')).toBe('snacks');
    expect(readMeal('4')).toBe('dinner');
    expect(readMeal('4 aloo parathe')).toBe(null);
  });
});

describe('the meal you named is not asked again', () => {
  it('reads the spellings speech-to-text produces, and puts evening snacks with snacks', () => {
    for (const t of ['breakfast me soya chunks add karde', 'ब्रेक फास्ट में', 'brekfast me add karde', 'ब्रेकफस्ट में', 'break fast mein', 'नाश्ते मे सोया चंक्स']) expect(mealIn(t), t).toBe('breakfast');
    for (const t of ['शाम के नाश्ते में', 'morning snack me', 'स्नेक्स में', 'evening chai ke saath']) expect(mealIn(t), t).toBe('snacks');
    expect(mealIn('raat ke khane me')).toBe('dinner');
    expect(mealIn('4')).toBeNull(); // a bare number is only an answer to the meal question
  });
  it('does not ask which meal when one was named a moment ago', () => {
    const p = meal(item({ foodId: 'soya-chunks', unit: 'g', qty: 50 }));
    expect(plan(p, 'soya chunks')[0]).toEqual({ kind: 'meal' });
    expect(plan(p, 'soya chunks', undefined, 'breakfast')).toEqual([]);
  });
  it('a sentence with only the meal and "add" asks for the food', () => {
    expect(isMealOnly('breakfast me add karde')).toBe(true);
    expect(isMealOnly('ब्रेकफास्ट में ऐड कर दो')).toBe(true);
    expect(isMealOnly('breakfast me 2 roti add karde')).toBe(false);
    expect(isMealOnly('breakfast mein kya khaun?')).toBe(false);
    expect(isMealOnly('add soya chunks')).toBe(false);
  });
});
