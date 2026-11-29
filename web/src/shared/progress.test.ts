import { describe, expect, it } from 'vitest';
import { fitDemoWeights, goalOf, verdictFor, type Weigh } from './progress';

const demo: Weigh[] = [
  { date: '2026-10-01', kg: 79, demo: true },
  { date: '2026-10-30', kg: 76.7, demo: true },
  { date: '2026-11-28', kg: 74.4, demo: true },
];

describe('goalOf', () => {
  it('uses the saved goal, else reads it from the weights', () => {
    expect(goalOf({ goal_type: 'recomp', weight_kg: 78, goal_weight_kg: 78 })).toBe('recomp');
    expect(goalOf({ weight_kg: 78, goal_weight_kg: 70 })).toBe('lose');
    expect(goalOf({ weight_kg: 60, goal_weight_kg: 66 })).toBe('gain');
    expect(goalOf({ weight_kg: 70, goal_weight_kg: 70 })).toBe('maintain');
  });
});

describe('fitDemoWeights', () => {
  it('ends the sample weigh-ins at the profile weight and keeps a loss for a loss goal', () => {
    const out = fitDemoWeights(demo, 'lose', 78);
    expect(out.at(-1)!.kg).toBe(78);
    expect(out[0].kg).toBe(82.6);
  });

  it('turns the samples into a slow rise for muscle gain', () => {
    const out = fitDemoWeights(demo, 'gain', 62);
    expect(out.at(-1)!.kg).toBe(62);
    expect(out[0].kg).toBeLessThan(62);
  });

  it('keeps recomposition and maintain nearly flat', () => {
    expect(78 - fitDemoWeights(demo, 'recomp', 78)[0].kg).toBeGreaterThan(-2);
    expect(Math.abs(fitDemoWeights(demo, 'maintain', 78)[0].kg - 78)).toBeLessThan(1);
  });

  it('lines up with the first real weigh-in and never changes real ones', () => {
    const ws: Weigh[] = [...demo, { date: '2026-11-29', kg: 80 }];
    const out = fitDemoWeights(ws, 'lose', 78);
    expect(out.at(-1)).toEqual({ date: '2026-11-29', kg: 80 });
    expect(out[2].kg).toBe(80);
  });

  it('leaves weights alone when none are samples', () => {
    const real = [{ date: '2026-11-01', kg: 70 }];
    expect(fitDemoWeights(real, 'lose', 75)).toBe(real);
  });
});

describe('verdictFor', () => {
  it('judges the trend by goal', () => {
    expect(verdictFor('lose', -0.5).tone).toBe('on');
    expect(verdictFor('lose', -1.4).tone).toBe('fast');
    expect(verdictFor('gain', -0.4).tone).toBe('slow');
    expect(verdictFor('gain', 0.3).tone).toBe('on');
    expect(verdictFor('recomp', -0.15).tone).toBe('on');
    expect(verdictFor('recomp', -0.6).tone).toBe('fast');
    expect(verdictFor('maintain', 0.05).title).toBe('Weight is holding steady');
    expect(verdictFor('maintain', -0.4).tag).toBe('Drifting down');
  });
});
