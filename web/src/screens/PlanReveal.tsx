import { useEffect, useRef, useState } from 'react';
import { goalsFrom, type Targets } from '../shared/profile';
import { nf } from '../ui/kit';

const GOAL_LINE: Record<string, string> = {
  lose: 'Lose fat, steadily',
  gain: 'Build muscle, steadily',
  recomp: 'Lose fat and build muscle together',
  maintain: 'Keep your weight steady',
};

const NOTE: Record<string, string> = {
  goal_below_healthy_bmi: 'Your target was below a healthy weight, so the plan uses the healthy minimum instead.',
  no_deficit_safety: 'For safety there is no weight-loss deficit in this plan. Please check with a doctor.',
  raised_to_floor: 'Calories are kept at a safe minimum.',
};

/** Count up to the number once, quickly (skipped when the user prefers reduced motion). */
function useCountUp(target: number, ms = 900) {
  const [n, setN] = useState(target);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setN(target); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setN(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return n;
}

export default function PlanReveal({ t, weightKg, onAction }: {
  t: Targets;
  weightKg: number;
  onAction: (a: 'log' | 'coach' | 'workout' | 'close') => void;
}) {
  const kcal = useCountUp(t.target_kcal);
  const water = goalsFrom(t, weightKg).water;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);

  const moving = (t.mode === 'lose' || t.mode === 'gain') && t.weeks_to_goal;
  const perWeek = Math.abs(t.weekly_change_kg);
  const adj = Math.abs(t.adjustment_kcal);
  const adjLine = t.adjustment_kcal < 0 ? `${nf.format(adj)} kcal less than you burn` : t.adjustment_kcal > 0 ? `${nf.format(adj)} kcal more than you burn` : 'the same as you burn';

  return (
    <div className="reveal" aria-labelledby="reveal-title">
      <p className="eyebrow reveal-eyebrow">Your plan is ready</p>
      <h2 id="reveal-title" className="reveal-kcal"><span className="num">{nf.format(kcal)}</span><small>calories a day</small></h2>
      <p className="reveal-goal">{GOAL_LINE[t.mode] ?? 'Your daily plan'}</p>

      <div className="reveal-stats">
        <div><b className="num">{t.target_protein} g</b><span>protein</span></div>
        <div><b className="num">{(water / 1000).toFixed(1)} L</b><span>water</span></div>
        <div><b className="num">{moving ? `${t.weeks_to_goal} wk` : '—'}</b><span>{moving ? 'to your goal' : 'no deadline'}</span></div>
      </div>

      {moving ? (
        <div className="reveal-track" aria-label={`From ${weightKg} kg to ${t.goal_weight_kg} kg in about ${t.weeks_to_goal} weeks`}>
          <div className="reveal-track-ends">
            <span><b className="num">{weightKg}</b> kg now</span>
            <span><b className="num">{t.goal_weight_kg}</b> kg goal</span>
          </div>
          <div className="reveal-bar"><i /></div>
          <p className="muted small">About {perWeek.toFixed(1)} kg a week, a safe pace.</p>
        </div>
      ) : null}

      {t.notes.filter((n) => NOTE[n]).map((n) => <p key={n} className="reveal-note">{NOTE[n]}</p>)}

      <p className="muted small reveal-why">
        Your body uses about {nf.format(t.tdee)} kcal a day; this plan is {adjLine}. You can change anything in Profile.
      </p>

      <div className="reveal-actions">
        <button ref={first} className="btn btn-primary btn-lg" onClick={() => onAction('log')}>Log my first meal</button>
        <div className="reveal-secondary">
          <button className="btn btn-ghost" onClick={() => onAction('coach')}>Ask the coach</button>
          <button className="btn btn-ghost" onClick={() => onAction('workout')}>Start a workout</button>
        </div>
      </div>
    </div>
  );
}
