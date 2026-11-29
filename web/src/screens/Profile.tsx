import { useEffect, useState } from 'react';
import { coachApi } from '../coach/api';
import { useConversation } from '../engine/conversation';
import { ACTIVITIES, coachProfile, FIELDS, GOALS, setProfile, useProfile, type Activity, type Field, type GoalType } from '../shared/profile';
import { Icon, nf } from '../ui/kit';
import VoicePicker from './VoicePicker';
import VolumeControl from './VolumeControl';

const LABEL: Record<Field, { label: string; unit: string; min: number; max: number; step: number }> = {
  age: { label: 'Age', unit: 'years', min: 10, max: 100, step: 1 },
  height_cm: { label: 'Height', unit: 'cm', min: 100, max: 230, step: 1 },
  weight_kg: { label: 'Current weight', unit: 'kg', min: 25, max: 250, step: 0.1 },
  goal_weight_kg: { label: 'Goal weight', unit: 'kg', min: 25, max: 250, step: 0.1 },
};
const NOTE_TEXT: Record<string, string> = {
  goal_below_healthy_bmi: 'Your goal weight was below a healthy BMI, so the goal is set to the healthy minimum.',
  no_deficit_safety: 'No calorie deficit is set, for safety (age, pregnancy or BMI). Please check with a doctor.',
  raised_to_floor: 'Your target is raised to the safe minimum.',
};

interface Status { coach?: { llm: boolean; model: string | null }; diary?: { sarvam: boolean; llm: boolean; sarvamIssue?: 'no_credits' | 'bad_key' }; workout?: { llm: boolean; sarvam: boolean } }

export default function Profile() {
  const p = useProfile();
  const c = useConversation();
  const [form, setForm] = useState<Record<Field, string>>(() => Object.fromEntries(FIELDS.map((f) => [f, p[f] != null ? String(p[f]) : ''])) as Record<Field, string>);
  const [goalType, setGoalType] = useState<GoalType | ''>(p.goal_type ?? '');
  const [activity, setActivity] = useState<Activity>(p.activity ?? 'sedentary');
  const [bodyFat, setBodyFat] = useState(p.body_fat_pct != null ? String(p.body_fat_pct) : '');
  const [sex, setSex] = useState<'' | 'male' | 'female'>(p.sex ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [status, setStatus] = useState<Status>({});
  const t = p.targets;

  useEffect(() => { setBodyFat(p.body_fat_pct != null ? String(p.body_fat_pct) : ''); setSex(p.sex ?? ''); }, [p.body_fat_pct, p.sex]);
  useEffect(() => { setGoalType(p.goal_type ?? ''); setActivity(p.activity ?? 'sedentary'); }, [p.goal_type, p.activity]);
  useEffect(() => { setForm(Object.fromEntries(FIELDS.map((f) => [f, p[f] != null ? String(p[f]) : ''])) as Record<Field, string>); }, [p.age, p.height_cm, p.weight_kg, p.goal_weight_kg]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const get = (u: string) => fetch(u).then((r) => r.json()).catch(() => undefined);
    void Promise.all([get('/api/coach/health'), get('/api/diary/status'), get('/api/workout/health')])
      .then(([coach, diary, workout]) => setStatus({ coach, diary, workout }));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const vals = Object.fromEntries(FIELDS.map((f) => [f, Number(form[f])])) as Record<Field, number>;
    const bad = FIELDS.find((f) => !(vals[f] >= LABEL[f].min && vals[f] <= LABEL[f].max));
    if (bad) { setMsg(`Enter a ${LABEL[bad].label.toLowerCase()} between ${LABEL[bad].min} and ${LABEL[bad].max} ${LABEL[bad].unit}.`); return; }
    const bf = bodyFat.trim() === '' ? undefined : Number(bodyFat);
    if (bf !== undefined && !(bf >= 3 && bf <= 60)) { setMsg('Enter a body fat between 3 and 60 %, or leave it empty.'); return; }
    setSaving(true); setMsg('');
    try {
      const extra = { goal_type: goalType || undefined, activity, body_fat_pct: bf, sex: sex || undefined };
      const r = await coachApi.targets({ ...coachProfile({ ...p, ...vals, ...extra }) });
      setProfile({ ...vals, ...extra });
      if (r.complete) { await c.applyTargets(r, vals.weight_kg); setMsg('Target updated, in your diary too.'); }
    } catch { setMsg("Can't reach the server. Try again in a moment."); }
    setSaving(false);
  }

  const toGoal = t && t.weeks_to_goal ? `${p.weight_kg} to ${t.goal_weight_kg} kg in about ${t.weeks_to_goal} weeks` : null;
  const goalLine = t && ({
    lose: toGoal ?? 'Weight loss',
    gain: toGoal ?? 'Muscle gain, no end date',
    recomp: 'Body recomposition',
    maintain: 'Maintain your current weight',
  }[t.mode]);
  const sgn = (n: number, d = 2) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}`;

  return (
    <div className="page profile">
      <header className="page-head">
        <span className="eyebrow">Your details and settings</span>
        <h1 className="display">Profile</h1>
      </header>

      <div className="profile-grid">
        <section className="hero targets" aria-label="Daily target">
          {t ? (
            <>
              <p className="hero-kicker">Daily target</p>
              <div className="targets-num"><span className="num">{nf.format(t.target_kcal)}</span><small>kcal</small></div>
              <div className="pills">
                <span><i style={{ background: 'var(--mehendi)' }} />{t.target_protein} g protein</span>
                <span><i style={{ background: 'var(--violet)' }} />{goalLine}</span>
              </div>
              {t.notes.map((n) => NOTE_TEXT[n] && <p key={n} className="targets-note">{NOTE_TEXT[n]}</p>)}
              <p className="targets-meta">BMR {nf.format(t.bmr)} · Maintenance {nf.format(t.tdee)} kcal · BMI {t.bmi}<br />Mifflin-St Jeor BMR × your activity level, then adjusted for your goal, never below a safe minimum.</p>
            </>
          ) : (
            <>
              <p className="hero-kicker">No target set yet</p>
              <h2 className="hero-title">Answer a few quick questions</h2>
              <p className="hero-text">Fill them in below, or set up by voice.</p>
            </>
          )}
          <button className="btn btn-dark" onClick={c.startOnboarding}><span className="btn-mic">🎤</span> {t ? 'Redo setup by voice' : 'Set up by voice'}</button>
        </section>

        <section className="card">
          <h2 className="card-title">Your details</h2>
          <form className="fields" onSubmit={save}>
            {FIELDS.map((f) => (
              <label key={f} className="field">
                <span>{LABEL[f].label}</span>
                <div className="field-input">
                  <input type="number" inputMode="decimal" min={LABEL[f].min} max={LABEL[f].max} step={LABEL[f].step} value={form[f]}
                    onChange={(e) => setForm({ ...form, [f]: e.target.value })} required />
                  <em>{LABEL[f].unit}</em>
                </div>
              </label>
            ))}
            <label className="field field-select">
              <span>Goal</span>
              <select value={goalType} onChange={(e) => setGoalType(e.target.value as GoalType | '')}>
                <option value="">Decide from my goal weight</option>
                {GOALS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
              {goalType && <small className="muted">{GOALS.find((g) => g.id === goalType)?.text}</small>}
            </label>
            <label className="field field-select">
              <span>Activity level</span>
              <select value={activity} onChange={(e) => setActivity(e.target.value as Activity)}>
                {ACTIVITIES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
              <ul className="opt-list">
                {ACTIVITIES.map((a) => <li key={a.id} className={a.id === activity ? 'on' : ''}><b>{a.label}</b> (× {a.factor}): {a.text}</li>)}
              </ul>
            </label>
            <label className="field">
              <span>Body fat (optional)</span>
              <div className="field-input">
                <input type="number" inputMode="decimal" min={3} max={60} step={0.1} value={bodyFat} placeholder="Estimated"
                  onChange={(e) => setBodyFat(e.target.value)} />
                <em>%</em>
              </div>
            </label>
            <label className="field">
              <span>Sex (optional)</span>
              <select value={sex} onChange={(e) => setSex(e.target.value as '' | 'male' | 'female')}>
                <option value="">Not specified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </label>
            <div className="fields-foot">
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Calculating…' : 'Calculate target'}</button>
              {msg && <p className="muted" role="status">{msg}</p>}
            </div>
          </form>
        </section>

        {t && (
          <section className="card" aria-label="Your plan">
            <h2 className="card-title">Your plan</h2>
            <dl className="stat-grid">
              <div><dt>{t.adjustment_kcal < 0 ? 'Daily deficit' : t.adjustment_kcal > 0 ? 'Daily surplus' : 'Vs maintenance'}</dt><dd className="num">{nf.format(Math.abs(t.adjustment_kcal))}<small>kcal</small></dd></div>
              <div><dt>Weight change</dt><dd className="num">{sgn(t.weekly_change_kg)}<small>kg / week</small></dd></div>
              <div><dt>Of body weight</dt><dd className="num">{sgn(t.weekly_change_pct)}<small>% / week</small></dd></div>
              <div className={t.bf_estimated ? 'est' : ''}><dt>Body fat change</dt><dd className="num">{sgn(t.bf_change_per_week)}<small>% pts / week</small></dd></div>
              {t.weeks_to_goal && <div><dt>Time to goal</dt><dd className="num">~{t.weeks_to_goal}<small>weeks</small></dd></div>}
            </dl>
            <p className="muted small">Weight rate = daily gap × 7 ÷ 7,700 kcal per kg. Body fat change assumes {t.mode === 'gain' ? 'about half' : t.mode === 'lose' ? 'about 80 %' : 'most'} of the change is fat{t.bf_estimated ? ', starting from an estimated body fat' : ''}.</p>
          </section>
        )}

        {t && (
          <section className="card" aria-label="Body metrics">
            <h2 className="card-title">Body metrics</h2>
            <dl className="stat-grid">
              <div><dt>BMI</dt><dd className="num">{t.bmi}</dd></div>
              <div><dt>BMR</dt><dd className="num">{nf.format(t.bmr)}<small>kcal</small></dd></div>
              <div><dt>TDEE (× {t.activity_factor})</dt><dd className="num">{nf.format(t.tdee)}<small>kcal</small></dd></div>
              <div className={t.bf_estimated ? 'est' : ''}><dt>Body fat</dt><dd className="num">{t.bf_pct}<small>%</small></dd></div>
              <div className={t.bf_estimated ? 'est' : ''}><dt>Lean mass</dt><dd className="num">{t.lean_mass_kg}<small>kg</small></dd></div>
              <div className={t.bf_estimated ? 'est' : ''}><dt>Fat mass</dt><dd className="num">{t.fat_mass_kg}<small>kg</small></dd></div>
              <div className={t.bf_estimated ? 'est' : ''}><dt>FFMI</dt><dd className="num">{t.ffmi}<small>normalised {t.ffmi_normalized}</small></dd></div>
            </dl>
            <p className="muted small">
              {t.bf_estimated
                ? 'Body fat is a rough guess from BMI, age and sex, often off by 5 to 8 points, so everything marked ~est. is a ballpark. Enter a measured body fat above to firm it up.'
                : 'Body fat is the value you entered.'}
            </p>
          </section>
        )}

        <section className="card">
          <h2 className="card-title">Coach language</h2>
          <div className="seg" role="group" aria-label="Coach language">
            <button className={p.lang === 'en' ? 'on' : ''} onClick={() => setProfile({ lang: 'en', langChosen: true })}>English</button>
            <button className={p.lang === 'hi' ? 'on' : ''} onClick={() => setProfile({ lang: 'hi', langChosen: true })}>Hinglish</button>
          </div>
          <p className="muted small">
            {p.lang === 'en'
              ? 'You talk to the coach and log food in English. The coach listens and replies in English, with an English voice.'
              : 'You talk to the coach and log food in Hinglish. The coach listens and replies in Hinglish, with a Hinglish voice.'}
          </p>
        </section>

        <section className="card">
          <h2 className="card-title">Coach voice</h2>
          <VolumeControl />
          {c.caps?.sarvam ? <VoicePicker /> : <p className="muted">No Sarvam key is set, so the browser's own voice is used.</p>}
        </section>

        <section className="card">
          <h2 className="card-title">What the coach remembers</h2>
          {c.notes.length === 0 && <p className="muted">Say “I'm vegetarian and don't eat eggs” and the coach will remember it. Suggestions will follow it.</p>}
          <div className="notes">
            {c.notes.map((n, i) => (
              <span className="note" key={`${n}-${i}`}>{n}<button onClick={() => void c.removeNote(i)} aria-label={`Forget: ${n}`}>{Icon.close}</button></span>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="card-title">Services</h2>
          <ul className="status">
            <li><span className={`dot ${status.coach?.llm ? 'on' : ''}`} />AI coach {status.coach?.llm ? `(${status.coach.model})` : '— rules mode'}</li>
            <li><span className={`dot ${status.diary?.llm ? 'on' : ''}`} />Diary brain {status.diary?.llm ? 'AI' : '— phrase rules'}</li>
            <li><span className={`dot ${status.diary?.sarvam ? 'on' : ''}`} />Sarvam voice {status.diary?.sarvam ? 'on' : status.diary?.sarvamIssue === 'no_credits' ? '— out of credits, using the browser voice' : status.diary?.sarvamIssue === 'bad_key' ? '— key rejected, using the browser voice' : '— browser voice'}</li>
            <li><span className={`dot ${status.workout?.llm ? 'on' : ''}`} />Workout planner {status.workout?.llm ? 'AI' : '— offline planner'}</li>
          </ul>
          <p className="muted small">Diet and fitness guidance only, not medical advice. If you have allergies, always read the label.</p>
        </section>
      </div>
    </div>
  );
}
