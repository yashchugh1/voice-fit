import type { GoalType } from './profile';

// How the Analytics screen reads weight progress for each goal. Losing weight is only "on track" for a
// weight-loss plan: a muscle-gain plan wants a slow rise, recomposition a near-flat weight, maintain a flat one.

export type Weigh = { date: string; kg: number; demo?: boolean };

const r1 = (x: number) => Math.round(x * 10) / 10;

/** The user's goal, from the profile; older profiles without one are read from current vs goal weight. */
export function goalOf(p: { goal_type?: GoalType; weight_kg?: number; goal_weight_kg?: number }): GoalType {
  if (p.goal_type) return p.goal_type;
  if (p.weight_kg && p.goal_weight_kg) {
    if (p.goal_weight_kg < p.weight_kg - 1) return 'lose';
    if (p.goal_weight_kg > p.weight_kg + 1) return 'gain';
  }
  return 'maintain';
}

/** Goals that move towards a target weight (and so have a goal line, kilos to go and a date). */
export const hasTargetWeight = (g: GoalType) => g === 'lose' || g === 'gain';

// How strongly the demo trend (a steady 4–5 kg loss) is kept for each goal: 1 keeps it, a negative value
// turns it into a gain, a small one flattens it.
const DEMO_SHAPE: Record<GoalType, number> = { lose: 1, gain: -0.5, recomp: 0.35, maintain: 0.12 };

/**
 * Fit the sample weigh-ins (rows marked `demo`) to this user, so a new install shows a believable history:
 * they end at the user's own weight (their first real weigh-in after the samples, else the profile weight)
 * and follow their goal. The user's own weigh-ins are never changed.
 */
export function fitDemoWeights(ws: Weigh[], goal: GoalType, profileKg?: number): Weigh[] {
  const demo = ws.filter((w) => w.demo);
  if (!demo.length) return ws;
  const lastDemo = demo.at(-1)!;
  const anchor = ws.find((w) => !w.demo && w.date > lastDemo.date)?.kg ?? profileKg;
  if (!anchor) return ws;
  const k = DEMO_SHAPE[goal];
  return ws.map((w) => (w.demo ? { ...w, kg: r1(anchor + k * (w.kg - lastDemo.kg)) } : w));
}

export type Tone = 'on' | 'fast' | 'slow' | 'off';
export interface Verdict { tone: Tone; tag: string; title: string; text: string }

/**
 * Is the weight trend right for this goal? `rate` is kg a week, negative when losing.
 * Ranges: loss 0.25–1 kg a week; lean gain 0.1–0.5 kg a week; recomposition within about 0.35 kg a week of flat
 * (a small deficit); maintain within 0.15 kg a week of flat.
 */
export function verdictFor(goal: GoalType, rate: number): Verdict {
  const losing = -rate;
  const kg = (x: number) => `${r1(Math.abs(x))} kg a week`;
  if (goal === 'lose') {
    if (losing > 1) return { tone: 'fast', tag: 'Faster than planned', title: `Losing ${kg(rate)}`, text: 'That is faster than the safe 1 kg a week. Eat a little more, especially protein, so you do not lose muscle.' };
    if (losing >= 0.25) return { tone: 'on', tag: 'On track', title: `Losing ${kg(rate)}`, text: 'That is inside the safe range of 0.25 to 1 kg a week, so you keep muscle and energy while the fat comes off.' };
    return { tone: 'slow', tag: 'Slower than planned', title: losing > 0.05 ? `Losing ${kg(rate)}` : 'Weight is holding steady', text: 'That is below the 0.25 kg a week the plan expects. Check weekend calories and portion sizes.' };
  }
  if (goal === 'gain') {
    if (rate > 0.5) return { tone: 'fast', tag: 'Faster than planned', title: `Gaining ${kg(rate)}`, text: 'Above 0.5 kg a week, more of the gain is fat. Trim a little from snacks and keep protein high.' };
    if (rate >= 0.1) return { tone: 'on', tag: 'On track', title: `Gaining ${kg(rate)}`, text: 'A steady 0.1 to 0.5 kg a week, the pace for building muscle with little fat. Keep training and hitting protein.' };
    return { tone: 'slow', tag: 'Slower than planned', title: rate < -0.05 ? `Losing ${kg(rate)}` : 'Weight is holding steady', text: 'A muscle-gain plan needs a small surplus. Add a snack such as curd, peanuts or a banana shake.' };
  }
  if (goal === 'recomp') {
    if (losing > 0.35) return { tone: 'fast', tag: 'Losing too fast', title: `Losing ${kg(rate)}`, text: 'Recomposition keeps weight almost flat. At this pace you may lose muscle: eat a little more and keep protein high.' };
    if (rate > 0.15) return { tone: 'off', tag: 'Drifting up', title: `Gaining ${kg(rate)}`, text: 'Recomposition needs a small deficit. Check portions and weekend meals, and keep training.' };
    return { tone: 'on', tag: 'On track', title: losing > 0.05 ? `Losing ${kg(rate)}` : 'Weight is holding steady', text: 'A near-flat weight with high protein and training: fat goes down while muscle goes up, even when the scale barely moves.' };
  }
  if (Math.abs(rate) <= 0.15) return { tone: 'on', tag: 'On track', title: 'Weight is holding steady', text: 'Within 0.15 kg a week of flat, exactly what a maintenance plan aims for.' };
  return { tone: 'off', tag: rate > 0 ? 'Drifting up' : 'Drifting down', title: `${rate > 0 ? 'Gaining' : 'Losing'} ${kg(rate)}`, text: rate > 0 ? 'A little above maintenance. Trim snacks or add a walk to hold steady.' : 'A little below maintenance. Add a snack so your weight holds steady.' };
}
