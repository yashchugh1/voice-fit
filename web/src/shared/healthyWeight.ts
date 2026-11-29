// "Calculate my goal weight for me": a healthy target from height, weight and age.
// Uses BMI bands (WHO): 18.5-24.9 is healthy. Adults 65+ do better slightly higher (about 23-27),
// so their upper bound is 27. Rules:
//  - already in the healthy band: keep the current weight (maintain);
//  - above it: aim for BMI 23 (24.5 for 65+), but never ask for more than 15% loss in one plan;
//  - below it: aim for BMI 20.
// Rounded to the nearest 0.5 kg.
export interface Body { age: number; height_cm: number; weight_kg: number }

const round05 = (x: number) => Math.round(x * 2) / 2;

export function suggestGoalWeight({ age, height_cm, weight_kg }: Body): { kg: number; reason: string } {
  const m = height_cm / 100;
  const bmi = weight_kg / (m * m);
  const older = age >= 65;
  const upper = older ? 27 : 24.9;
  if (bmi >= 18.5 && bmi <= upper) {
    return { kg: round05(weight_kg), reason: 'Your weight is already in the healthy range, so the plan keeps it there.' };
  }
  if (bmi > upper) {
    const target = (older ? 24.5 : 23) * m * m;
    const kg = round05(Math.max(target, weight_kg * 0.85));
    return { kg, reason: kg > round05(target) ? 'A first goal of about 15% less, a safe step towards a healthy BMI.' : 'A healthy BMI for your height.' };
  }
  return { kg: round05(20 * m * m), reason: 'A healthy BMI for your height.' };
}

/** "calculate it for me", "you decide", "aap hi bata do", "khud calculate karo"… */
export const CALC_GOAL = /\b(calculate|you decide|decide for me|suggest|recommend|for me|not sure|don'?t know|no idea|khud|aap hi|aap batao|tum batao|bata do|pata nahi|nahi pata)\b|आप ही|बता दो|पता नहीं|खुद/i;

/** Answer to "What's your target weight? Or shall I calculate it?": a plain "yes" (no number) means calculate. */
export function wantsCalc(answer: string): boolean {
  if (CALC_GOAL.test(answer)) return true;
  return !/\d/.test(answer) && /^\s*(haan|han|ha|ji|ji haan|yes|yeah|yep|sure|ok|okay|please|bataiye|batao|kar do|karo)\b|^\s*(हाँ|हां|जी|बताइए|बताओ)/i.test(answer);
}
