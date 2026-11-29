import { useEffect, useMemo, useState } from 'react';
import { api as diaryApi, type History, type HistoryDay } from '../diary/api';
import { useProfile, type Profile } from '../shared/profile';
import { fitDemoWeights, goalOf, hasTargetWeight, verdictFor } from '../shared/progress';
import { nf } from '../ui/kit';
import '../styles/analytics.css';

// Progress over time, from the diary's daily history: weight trend, calories against the target,
// whether the user is on track, macros, water, workouts and consistency. All charts are plain SVG.

const PERIODS = [30, 60, 90] as const;
type Period = (typeof PERIODS)[number];

const DAY = 86400000;
const toDate = (iso: string) => new Date(`${iso}T12:00:00`);
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => toDate(iso).toLocaleDateString('en-IN', opts);
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A day counts as "on track" when something was logged and net calories (eaten minus burned) stayed within 5 % of the target. */
const onTrack = (d: HistoryDay) => d.logged && d.kcal - d.burned <= d.goal_kcal * 1.05;

/** Least-squares slope of weight against time, in kg per week (negative = losing). */
function slopePerWeek(ws: { date: string; kg: number }[]) {
  if (ws.length < 4) return 0;
  const t0 = toDate(ws[0].date).getTime();
  const xs = ws.map((w) => (toDate(w.date).getTime() - t0) / DAY);
  const mx = avg(xs);
  const my = avg(ws.map((w) => w.kg));
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ws[i].kg - my), 0);
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return den ? (num / den) * 7 : 0;
}

/** 7-day moving average of the weights (by calendar days, not by entries). */
function movingAvg(ws: { date: string; kg: number }[]) {
  return ws.map((w) => {
    const t = toDate(w.date).getTime();
    const win = ws.filter((x) => { const dt = t - toDate(x.date).getTime(); return dt >= 0 && dt < 7 * DAY; });
    return { date: w.date, kg: avg(win.map((x) => x.kg)) };
  });
}

export default function Analytics() {
  const profile = useProfile();
  const [hist, setHist] = useState<History | null>(null);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState<Period>(60);

  useEffect(() => {
    diaryApi.history(91).then(setHist).catch(() => setError('Could not load your history. Check that the diary service is running.'));
  }, []);

  const m = useMemo(() => (hist ? compute(hist, period, profile) : null), [hist, period, profile]);

  return (
    <div className="page analytics">
      <header className="page-head row">
        <div>
          <span className="eyebrow">Your progress</span>
          <h1 className="display">Analytics</h1>
        </div>
        <div className="seg" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>{p} days</button>
          ))}
        </div>
      </header>

      {error && <p className="alert" role="alert">{error}</p>}
      {!m && !error && <div className="loading">Loading your progress…</div>}
      {m && !m.logged.length && (
        <section className="card"><p className="muted">Nothing logged in this period yet. Log a meal or your weight and your trends appear here.</p></section>
      )}
      {m && m.logged.length > 0 && <Body m={m} period={period} />}
    </div>
  );
}

type Metrics = ReturnType<typeof compute>;

function compute(h: History, period: Period, p: Profile) {
  const goalType = goalOf(p);
  const days = h.days.slice(-period);
  const first = days[0].date;
  const logged = days.filter((d) => d.logged);
  // Sample weigh-ins are fitted to this user's weight and goal; their own weigh-ins stay as they are.
  const weightsAll = fitDemoWeights(h.weights, goalType, p.weight_kg);
  const weights = weightsAll.filter((w) => w.date >= first);
  const startKg = weightsAll[0]?.kg ?? 0;
  const currentKg = weightsAll.at(-1)?.kg ?? 0;
  const periodStartKg = weights[0]?.kg ?? currentKg;
  const recent = weightsAll.filter((w) => toDate(w.date).getTime() >= toDate(days.at(-1)!.date).getTime() - 28 * DAY);
  const rate = slopePerWeek(recent.length >= 4 ? recent : weightsAll); // kg / week, negative = losing
  const goalKg = hasTargetWeight(goalType) ? (p.goal_weight_kg ?? currentKg) : currentKg;
  const toGo = goalType === 'lose' ? Math.max(0, currentKg - goalKg) : goalType === 'gain' ? Math.max(0, goalKg - currentKg) : 0;
  const pace = goalType === 'gain' ? rate : -rate; // kg a week towards the goal
  const weeksLeft = hasTargetWeight(goalType) && toGo > 0.1 && pace > 0.05 ? toGo / pace : null;
  const etaIso = weeksLeft != null ? isoOf(new Date(Date.now() + weeksLeft * 7 * DAY)) : null;

  const goal = days.at(-1)!.goal_kcal;
  const avgKcal = avg(logged.map((d) => d.kcal));
  const onTrackDays = logged.filter(onTrack).length;

  // Streak: consecutive logged days ending today (or yesterday, if today is still empty).
  let streak = 0;
  const all = h.days;
  for (let i = all.length - (all.at(-1)!.logged ? 1 : 2); i >= 0 && all[i].logged; i--) streak++;

  const avgProtein = avg(logged.map((d) => d.protein));
  const proteinGoal = days.at(-1)!.goal_protein;
  const proteinHit = logged.filter((d) => d.protein >= proteinGoal * 0.9).length;

  const monthKey = days.at(-1)!.date.slice(0, 7);
  const monthDays = all.filter((d) => d.date.startsWith(monthKey));
  const workoutDaysMonth = monthDays.filter((d) => d.workouts > 0).length;
  const burnedMonth = monthDays.reduce((s, d) => s + d.burned, 0);

  // Macro split by calories: protein and carbs 4 kcal/g, fat 9 kcal/g.
  const pK = avg(logged.map((d) => d.protein * 4));
  const cK = avg(logged.map((d) => d.carbs * 4));
  const fK = avg(logged.map((d) => d.fat * 9));
  const mTot = pK + cK + fK || 1;
  const macros = { protein: pK / mTot, carbs: cK / mTot, fat: fK / mTot, grams: { p: avg(logged.map((d) => d.protein)), c: avg(logged.map((d) => d.carbs)), f: avg(logged.map((d) => d.fat)) } };

  const waterGoal = days.at(-1)!.goal_water;
  const waterDays = logged.filter((d) => d.water_ml >= waterGoal).length;
  const avgWater = avg(logged.map((d) => d.water_ml));

  // Weeks (Monday start) inside the period, for the workout chart.
  const weeks: { start: string; sessions: number; burned: number }[] = [];
  for (const d of days) {
    const dt = toDate(d.date);
    const monday = isoOf(new Date(dt.getTime() - ((dt.getDay() + 6) % 7) * DAY));
    let w = weeks.at(-1);
    if (!w || w.start !== monday) { w = { start: monday, sessions: 0, burned: 0 }; weeks.push(w); }
    w.sessions += d.workouts > 0 ? 1 : 0;
    w.burned += d.burned;
  }

  // Insights, from the numbers above.
  const isWeekend = (d: HistoryDay) => [0, 6].includes(toDate(d.date).getDay());
  const we = avg(logged.filter(isWeekend).map((d) => d.kcal));
  const wd = avg(logged.filter((d) => !isWeekend(d)).map((d) => d.kcal));
  const workoutNet = avg(logged.filter((d) => d.workouts > 0).map((d) => d.kcal - d.burned));
  const restNet = avg(logged.filter((d) => d.workouts === 0).map((d) => d.kcal - d.burned));
  const insights: string[] = [];
  if (we && wd && Math.abs(we - wd) >= 100) insights.push(`Weekends average ${nf.format(Math.round(Math.abs(we - wd)))} kcal ${we > wd ? 'more' : 'less'} than weekdays. ${we > wd ? 'Planning Saturday and Sunday meals is the easiest win.' : ''}`.trim());
  insights.push(`You reached at least 90% of your protein goal on ${proteinHit} of ${logged.length} logged days.${proteinHit / logged.length < 0.5 ? ' Add dal, paneer, eggs or curd to one more meal.' : ''}`);
  if (workoutNet && restNet) insights.push(`On workout days your net intake is ${nf.format(Math.round(Math.abs(restNet - workoutNet)))} kcal ${workoutNet < restNet ? 'lower' : 'higher'} than on rest days.`);

  return {
    goalType, days, logged, weights, weightsAll, startKg, currentKg, periodStartKg, rate, toGo, etaIso, goalKg, goal,
    avgKcal, onTrackDays, streak, avgProtein, proteinGoal, workoutDaysMonth, burnedMonth, monthKey,
    macros, waterGoal, waterDays, avgWater, weeks, heat: h.days.slice(-91), insights,
  };
}

function Body({ m, period }: { m: Metrics; period: Period }) {
  const change = r1(m.currentKg - m.startKg); // negative = lost
  const pct = Math.round((m.onTrackDays / m.logged.length) * 100);
  const v = verdictFor(m.goalType, m.rate);
  const target = hasTargetWeight(m.goalType);
  const moved = Math.abs(change);
  const span = Math.max(0.1, Math.abs(m.goalKg - m.startKg));
  const weightKpi = m.goalType === 'lose'
    ? { label: 'Weight lost', value: `${r1(Math.max(0, -change))}`, sub: m.toGo > 0.1 ? `${r1(m.toGo)} kg to your ${m.goalKg} kg goal` : `Goal of ${m.goalKg} kg reached` }
    : m.goalType === 'gain'
      ? { label: 'Weight gained', value: `${r1(Math.max(0, change))}`, sub: m.toGo > 0.1 ? `${r1(m.toGo)} kg to your ${m.goalKg} kg goal` : `Goal of ${m.goalKg} kg reached` }
      : { label: 'Weight change', value: `${change > 0 ? '+' : ''}${change}`, sub: m.goalType === 'recomp' ? 'Recomposition: near flat is right' : 'Maintain: aim to hold steady' };
  const monthName = toDate(`${m.monthKey}-15`).toLocaleDateString('en-IN', { month: 'long' });

  return (
    <>
      <section className="kpis" aria-label="Key numbers">
        <Kpi label={weightKpi.label} value={weightKpi.value} unit="kg" sub={weightKpi.sub} tone={v.tone === 'on' ? 'good' : 'warn'} />
        <Kpi label="Avg calories" value={nf.format(Math.round(m.avgKcal))} unit="kcal" sub={`Target ${nf.format(m.goal)} kcal a day`} tone={m.avgKcal <= m.goal * 1.05 ? 'good' : 'warn'} />
        <Kpi label="Days on track" value={`${pct}`} unit="%" sub={`${m.onTrackDays} of ${m.logged.length} logged days`} tone={pct >= 60 ? 'good' : 'warn'} />
        <Kpi label="Logging streak" value={`${m.streak}`} unit={m.streak === 1 ? 'day' : 'days'} sub={`${m.logged.length} of ${period} days logged`} />
        <Kpi label="Avg protein" value={`${Math.round(m.avgProtein)}`} unit="g" sub={`Goal ${m.proteinGoal} g a day`} tone={m.avgProtein >= m.proteinGoal * 0.9 ? 'good' : 'warn'} />
        <Kpi label={`Workouts in ${monthName}`} value={`${m.workoutDaysMonth}`} unit="days" sub={`${nf.format(m.burnedMonth)} kcal burned`} />
      </section>

      <div className="an-grid">
        <section className={`card verdict ${v.tone === 'on' ? 'on' : v.tone === 'fast' ? 'fast' : 'slow'}`} aria-label="Are you on track">
          <span className="tag">{v.tag}</span>
          <h2 className="verdict-title">{v.title}</h2>
          <p className="muted">{v.text}</p>
          {m.etaIso && <p className="verdict-eta">At this pace you reach <b>{m.goalKg} kg</b> around <b>{fmt(m.etaIso, { day: 'numeric', month: 'long', year: 'numeric' })}</b>.</p>}
          {target && (
            <div className="verdict-bar" aria-hidden="true">
              <span style={{ width: `${Math.min(100, Math.max(4, (moved / span) * 100))}%` }} />
            </div>
          )}
          <p className="small muted num">
            {target ? `${m.startKg} kg start · ${m.currentKg} kg now · ${m.goalKg} kg goal` : `${m.startKg} kg start · ${m.currentKg} kg now · goal: ${m.goalType === 'recomp' ? 'lose fat, build muscle' : 'hold steady'}`}
          </p>
        </section>

        <section className="card wide" aria-label="Weight trend">
          <div className="card-head"><h2 className="card-title">Weight</h2><span className="muted small num">{m.weights.length} weigh-ins</span></div>
          <WeightChart m={m} />
          <div className="legend"><span><i className="dot-raw" />Daily weigh-in</span><span><i className="dot-avg" />7-day average</span></div>
        </section>

        <section className="card wide" aria-label="Daily calories">
          <div className="card-head"><h2 className="card-title">Calories</h2><span className="muted small">Net of exercise, target {nf.format(m.goal)} kcal</span></div>
          <CalorieChart m={m} />
          <div className="legend"><span><i style={{ background: 'var(--haldi)' }} />On target</span><span><i style={{ background: 'var(--chili)' }} />Over target</span><span><i className="dot-miss" />Not logged</span></div>
        </section>

        <section className="card" aria-label="Macro split">
          <h2 className="card-title">Macro split</h2>
          <div className="macro-stack" aria-hidden="true">
            <span style={{ width: `${m.macros.protein * 100}%`, background: 'var(--mehendi)' }} />
            <span style={{ width: `${m.macros.carbs * 100}%`, background: 'var(--kesar)' }} />
            <span style={{ width: `${m.macros.fat * 100}%`, background: 'var(--gulabi)' }} />
          </div>
          <ul className="macro-list">
            <li><i style={{ background: 'var(--mehendi)' }} />Protein<b className="num">{Math.round(m.macros.protein * 100)}%</b><span className="num">{Math.round(m.macros.grams.p)} g</span></li>
            <li><i style={{ background: 'var(--kesar)' }} />Carbs<b className="num">{Math.round(m.macros.carbs * 100)}%</b><span className="num">{Math.round(m.macros.grams.c)} g</span></li>
            <li><i style={{ background: 'var(--gulabi)' }} />Fat<b className="num">{Math.round(m.macros.fat * 100)}%</b><span className="num">{Math.round(m.macros.grams.f)} g</span></li>
          </ul>
          <p className="small muted">Average per logged day, share of calories.</p>
        </section>

        <section className="card" aria-label="Water">
          <h2 className="card-title">Water</h2>
          <div className="big-stat"><b className="num">{r1(m.avgWater / 1000)}</b><span>L a day on average</span></div>
          <WaterBars m={m} />
          <p className="small muted num">Goal of {r1(m.waterGoal / 1000)} L reached on {m.waterDays} of {m.logged.length} days.</p>
        </section>

        <section className="card" aria-label="Workouts per week">
          <h2 className="card-title">Workouts</h2>
          <WorkoutBars m={m} />
          <p className="small muted">Workout days per week (inside each bar) and kcal burned (above it).</p>
        </section>

        <section className="card" aria-label="Consistency, last 13 weeks">
          <h2 className="card-title">Consistency</h2>
          <Heatmap days={m.heat} />
          <div className="legend"><span><i style={{ background: 'var(--haldi)' }} />On track</span><span><i style={{ background: 'var(--kesar)' }} />Over</span><span><i className="dot-miss" />Not logged</span></div>
        </section>

        <section className="card wide insights" aria-label="Insights">
          <h2 className="card-title">What the data says</h2>
          <ul>{m.insights.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
      </div>
      <p className="disclaimer">Diet and fitness guidance only, not medical advice. Calorie values are estimates.</p>
    </>
  );
}

function Kpi({ label, value, unit, sub, tone }: { label: string; value: string; unit: string; sub: string; tone?: 'good' | 'warn' }) {
  return (
    <div className={`card kpi ${tone ?? ''}`}>
      <span className="eyebrow">{label}</span>
      <div className="kpi-value"><b className="num">{value}</b><small>{unit}</small></div>
      <span className="kpi-sub">{sub}</span>
    </div>
  );
}

// ---------------------------------------------------------------- charts (SVG, drawn to scale)

const W = 640;
const H = 220;
const PAD = { l: 40, r: 12, t: 12, b: 26 };

function xScale(days: HistoryDay[]) {
  const t0 = toDate(days[0].date).getTime();
  const span = Math.max(1, (toDate(days.at(-1)!.date).getTime() - t0) / DAY);
  return (iso: string) => PAD.l + ((toDate(iso).getTime() - t0) / DAY / span) * (W - PAD.l - PAD.r);
}
function xTicks(days: HistoryDay[], n = 4) {
  return Array.from({ length: n }, (_, i) => days[Math.round((i * (days.length - 1)) / (n - 1))].date);
}

function WeightChart({ m }: { m: Metrics }) {
  if (m.weights.length < 2) return <p className="muted">Log your weight a few mornings to see the trend.</p>;
  const x = xScale(m.days);
  const kgs = m.weights.map((w) => w.kg);
  const lo = Math.floor(Math.min(...kgs) - 0.5);
  const hi = Math.ceil(Math.max(...kgs) + 0.5);
  const y = (kg: number) => PAD.t + ((hi - kg) / (hi - lo)) * (H - PAD.t - PAD.b);
  const step = hi - lo > 6 ? 2 : 1;
  const yTicks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const ma = movingAvg(m.weightsAll).filter((p) => p.date >= m.days[0].date);
  const line = ma.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
  const area = `${line} L${x(ma.at(-1)!.date).toFixed(1)},${H - PAD.b} L${x(ma[0].date).toFixed(1)},${H - PAD.b} Z`;
  const showGoal = hasTargetWeight(m.goalType);
  const goalIn = showGoal && m.goalKg >= lo && m.goalKg <= hi;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight from ${m.periodStartKg} to ${m.currentKg} kg`}>
      <defs>
        <linearGradient id="wfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5ee7ff" stopOpacity="0.28" /><stop offset="1" stopColor="#5ee7ff" stopOpacity="0" /></linearGradient>
        <linearGradient id="wline" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#5ee7ff" /><stop offset="1" stopColor="#7b61ff" /></linearGradient>
      </defs>
      {yTicks.map((t) => (
        <g key={t}><line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} /><text className="axis" x={PAD.l - 8} y={y(t) + 4} textAnchor="end">{t}</text></g>
      ))}
      {xTicks(m.days).map((d) => <text key={d} className="axis" x={x(d)} y={H - 6} textAnchor="middle">{fmt(d)}</text>)}
      {goalIn && <g><line className="goal" x1={PAD.l} x2={W - PAD.r} y1={y(m.goalKg)} y2={y(m.goalKg)} /><text className="axis goal-label" x={W - PAD.r} y={y(m.goalKg) - 5} textAnchor="end">Goal {m.goalKg} kg</text></g>}
      <path d={area} fill="url(#wfill)" />
      {m.weights.map((w) => <circle key={w.date} className="pt" cx={x(w.date)} cy={y(w.kg)} r="2.6" />)}
      <path d={line} fill="none" stroke="url(#wline)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle className="pt-end" cx={x(ma.at(-1)!.date)} cy={y(ma.at(-1)!.kg)} r="5" />
      <text className="axis end-label" x={x(ma.at(-1)!.date) - 8} y={y(ma.at(-1)!.kg) - 10} textAnchor="end">{r1(ma.at(-1)!.kg)} kg</text>
      {showGoal && !goalIn && <text className="axis goal-label" x={W - PAD.r} y={H - PAD.b - 6} textAnchor="end">Goal {m.goalKg} kg is {m.goalKg < lo ? 'below' : 'above'} this range</text>}
    </svg>
  );
}

function CalorieChart({ m }: { m: Metrics }) {
  const n = m.days.length;
  const max = Math.max(m.goal * 1.4, ...m.days.map((d) => d.kcal - d.burned));
  const top = Math.ceil(max / 500) * 500;
  const y = (v: number) => PAD.t + ((top - v) / top) * (H - PAD.t - PAD.b);
  const bw = (W - PAD.l - PAD.r) / n;
  const yTicks = Array.from({ length: top / 500 + 1 }, (_, i) => i * 500);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Daily net calories against a target of ${m.goal} kcal`}>
      {yTicks.map((t) => (
        <g key={t}><line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} /><text className="axis" x={PAD.l - 8} y={y(t) + 4} textAnchor="end">{t ? `${t / 1000}k` : '0'}</text></g>
      ))}
      {m.days.map((d, i) => {
        const net = Math.max(0, d.kcal - d.burned);
        const x0 = PAD.l + i * bw + bw * 0.18;
        if (!d.logged) return <rect key={d.date} className="bar-miss" x={x0} y={y(0) - 3} width={bw * 0.64} height={3} rx="1.5" />;
        return <rect key={d.date} x={x0} y={y(net)} width={bw * 0.64} height={y(0) - y(net)} rx={Math.min(3, bw * 0.3)} className={onTrack(d) ? 'bar-on' : 'bar-over'}><title>{`${fmt(d.date)}: ${nf.format(net)} kcal`}</title></rect>;
      })}
      <line className="goal" x1={PAD.l} x2={W - PAD.r} y1={y(m.goal)} y2={y(m.goal)} />
      <text className="axis goal-label" x={W - PAD.r} y={y(m.goal) - 5} textAnchor="end">Target {nf.format(m.goal)}</text>
      {xTicks(m.days).map((d) => <text key={d} className="axis" x={PAD.l + (m.days.findIndex((x) => x.date === d) + 0.5) * bw} y={H - 6} textAnchor="middle">{fmt(d)}</text>)}
    </svg>
  );
}

function WaterBars({ m }: { m: Metrics }) {
  const days = m.days.slice(-30);
  const w = 300;
  const h = 64;
  const top = Math.max(m.waterGoal * 1.3, ...days.map((d) => d.water_ml));
  const bw = w / days.length;
  const y = (v: number) => h - (v / top) * h;
  return (
    <svg className="chart mini" viewBox={`0 0 ${w} ${h + 4}`} role="img" aria-label="Water per day, last 30 days">
      {days.map((d, i) => d.logged
        ? <rect key={d.date} x={i * bw + bw * 0.15} y={y(d.water_ml)} width={bw * 0.7} height={h - y(d.water_ml)} rx="1.5" className={d.water_ml >= m.waterGoal ? 'bar-water' : 'bar-water low'} />
        : <rect key={d.date} x={i * bw + bw * 0.15} y={h - 2} width={bw * 0.7} height={2} className="bar-miss" />)}
      <line className="goal" x1="0" x2={w} y1={y(m.waterGoal)} y2={y(m.waterGoal)} />
    </svg>
  );
}

function WorkoutBars({ m }: { m: Metrics }) {
  const weeks = m.weeks.slice(-9);
  // A wide viewBox keeps the labels near their real size on laptop and tablet widths.
  const w = 540;
  const h = 170;
  const bw = w / weeks.length;
  const y = (v: number) => 24 + ((7 - v) / 7) * (h - 48);
  return (
    <svg className="chart mini" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Workout days per week">
      {weeks.map((wk, i) => (
        <g key={wk.start}>
          <rect x={i * bw + bw * 0.2} y={y(wk.sessions)} width={bw * 0.6} height={Math.max(2, y(0) - y(wk.sessions))} rx="4" className="bar-work" />
          <text className="axis" x={i * bw + bw / 2} y={y(wk.sessions) - 5} textAnchor="middle">{wk.burned ? nf.format(Math.round(wk.burned)) : ''}</text>
          {y(0) - y(wk.sessions) >= 18 && <text className="axis on-bar" x={i * bw + bw / 2} y={y(0) - 6} textAnchor="middle">{wk.sessions}</text>}
          <text className="axis" x={i * bw + bw / 2} y={h - 6} textAnchor="middle">{fmt(wk.start, { day: 'numeric', month: 'short' })}</text>
        </g>
      ))}
    </svg>
  );
}

function Heatmap({ days }: { days: HistoryDay[] }) {
  // Columns are weeks (Monday at the top), the last column is this week.
  const lead = (toDate(days[0].date).getDay() + 6) % 7;
  const cells = [...Array(lead).fill(null), ...days] as (HistoryDay | null)[];
  const cols = Math.ceil(cells.length / 7);
  const s = 15;
  const g = 3;
  const lx = 20;
  return (
    <svg className="chart heat" viewBox={`0 0 ${lx + cols * (s + g)} ${7 * (s + g) + 16}`} role="img" aria-label="Logging and target, one square per day, last 13 weeks">
      {['M', '', 'W', '', 'F', '', 'S'].map((d, i) => d && <text key={i} className="axis" x="0" y={i * (s + g) + s - 3}>{d}</text>)}
      {cells.map((d, i) => {
        if (!d) return null;
        const col = Math.floor(i / 7);
        const row = i % 7;
        const cls = !d.logged ? 'hm-miss' : onTrack(d) ? 'hm-on' : 'hm-over';
        return <rect key={d.date} x={lx + col * (s + g)} y={row * (s + g)} width={s} height={s} rx="4" className={cls}><title>{`${fmt(d.date)}: ${d.logged ? `${nf.format(d.kcal - d.burned)} kcal net` : 'not logged'}`}</title></rect>;
      })}
      {Array.from({ length: cols }, (_, c) => c).filter((c) => c % 4 === 0).map((c) => {
        const d = cells[c * 7] ?? cells[c * 7 + lead];
        return d ? <text key={c} className="axis" x={lx + c * (s + g)} y={7 * (s + g) + 12}>{fmt(d.date)}</text> : null;
      })}
    </svg>
  );
}
