import { describe, expect, it } from 'vitest';
import { correctionOf, ingredientsQuestion, mixedDish, mixedDishIn, undoneText, unitLabel } from './replies';
import type { Diary } from './api';

describe('correctionOf', () => {
  it('keeps a real correction', () => {
    expect(correctionOf('ek gram dal nahi ek katori dal')).toBe('ek katori dal');
  });
  it('filler after no / cancel is not a correction', () => {
    expect(correctionOf('no cancel it')).toBe('');
    expect(correctionOf('nahi rehne do')).toBe('');
    expect(correctionOf('no thanks')).toBe('');
  });
});

describe('unitLabel', () => {
  it('plurals pieces and plates, leaves katori and grams', () => {
    expect(unitLabel(3, 'piece')).toBe('pieces');
    expect(unitLabel(1, 'piece')).toBe('piece');
    expect(unitLabel(2, 'plate')).toBe('plates');
    expect(unitLabel(2, 'katori')).toBe('katori');
  });
});

describe('mixed dishes', () => {
  it('asks about an unknown salad unless the ingredients were said', () => {
    expect(mixedDish('mexican salad', 'lunch mein mexican salad khaya')).toBe('Mexican salad');
    expect(mixedDish('italian salad', 'italian salad with feta, olives and olive oil')).toBeNull();
    expect(mixedDish('sabudana vada', '1 plate sabudana vada')).toBeNull();
  });
  it('finds the dish in a plan to eat', () => {
    expect(mixedDishIn('I want to eat Italian salad')).toBe('Italian salad');
    expect(mixedDishIn('aaj dinner mein mexican salad khana hai')).toBe('mexican salad');
    expect(mixedDishIn('I want to eat 2 roti')).toBeNull();
  });
  it('asks what is in it, in each language', () => {
    expect(ingredientsQuestion('italian salad', 'en')).toMatch(/What's in your italian salad\? .*dressing/);
    expect(ingredientsQuestion('chicken sandwich', 'hl')).toMatch(/mein kya kya hai/);
  });
});

describe('undoneText', () => {
  const base = (): Diary => ({
    date: '2026-11-29', meals: { breakfast: [], lunch: [], dinner: [], snacks: [] },
    totals: {} as Diary['totals'], goals: {} as Diary['goals'], remaining: {} as Diary['remaining'],
    burned: 0, water_ml: 0, water: [], exercise: [],
  });
  it('names the food that was removed', () => {
    const before = base();
    before.meals.snacks = [{ id: 7, name: 'Sabudana Vada', kcal: 180 } as Diary['meals']['snacks'][number]];
    expect(undoneText(before, base(), 'en')).toBe('Removed Sabudana Vada (180 kcal).');
  });
  it('names an exercise or water', () => {
    const before = base();
    before.exercise = [{ id: 3, kind: 'cardio', name: 'walk', minutes: 30 }];
    expect(undoneText(before, base(), 'en')).toBe('Removed the walk.');
    const w = base(); w.water_ml = 250;
    expect(undoneText(w, base(), 'en')).toBe('Removed 250 ml of water.');
    expect(undoneText(w, base(), 'hi')).toBe('250 मिलीलीटर पानी हटा दिया।');
  });
  it('says when there was nothing to undo', () => {
    expect(undoneText(base(), base(), 'en')).toBe('There is nothing to undo today.');
  });
});
