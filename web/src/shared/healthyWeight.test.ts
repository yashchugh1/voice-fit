import { describe, expect, it } from 'vitest';
import { CALC_GOAL, wantsCalc, suggestGoalWeight } from './healthyWeight';

describe('suggestGoalWeight', () => {
  it('aims for BMI 23 when overweight', () => {
    expect(suggestGoalWeight({ age: 28, height_cm: 172, weight_kg: 80 }).kg).toBe(68); // 23 × 1.72² = 68.0
  });
  it('keeps a healthy weight as it is', () => {
    expect(suggestGoalWeight({ age: 30, height_cm: 170, weight_kg: 65 }).kg).toBe(65);
  });
  it('never asks for more than 15% loss in one plan', () => {
    expect(suggestGoalWeight({ age: 40, height_cm: 165, weight_kg: 110 }).kg).toBe(93.5);
  });
  it('raises an underweight goal to BMI 20', () => {
    expect(suggestGoalWeight({ age: 22, height_cm: 175, weight_kg: 52 }).kg).toBe(61.5);
  });
  it('allows a higher range from 65', () => {
    expect(suggestGoalWeight({ age: 70, height_cm: 160, weight_kg: 68 }).kg).toBe(68); // BMI 26.6 is fine at 70
  });
  it('spots "calculate it for me" in English and Hinglish', () => {
    for (const t of ['calculate it for me', 'you decide', 'aap hi bata do', 'pata nahi', 'आप ही बता दो']) expect(CALC_GOAL.test(t)).toBe(true);
    expect(CALC_GOAL.test('65 kilo')).toBe(false);
  });

  it('a plain yes to "shall I calculate it?" means calculate, a number does not', () => {
    for (const t of ['haan', 'yes please', 'ji haan', 'okay', 'हाँ', 'haan bataiye']) expect(wantsCalc(t)).toBe(true);
    for (const t of ['65 kilos', 'haan 65', 'nahi, 70 kg']) expect(wantsCalc(t)).toBe(false);
  });
});
