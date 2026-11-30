import { useEffect, useRef, useState } from 'react';
import { useConversation } from '../engine/conversation';
import { fillDemoProfile } from '../shared/demo';
import { suggestGoalWeight } from '../shared/healthyWeight';
import { ACTIVITIES, GOALS } from '../shared/profile';
import { Icon, micLabel, Orb } from '../ui/kit';
import { go } from '../shell/App';
import PlanReveal from './PlanReveal';
import KeyNotice from '../shared/KeyNotice';
import { splitQuestion } from './onboardingText';

const STEPS = ['age', 'height_cm', 'weight_kg', 'goal_type', 'goal_weight_kg', 'activity', 'confirm'];
const STEP_LABEL: Record<string, string> = { age: 'Age', height_cm: 'Height', weight_kg: 'Weight', goal_type: 'Goal', goal_weight_kg: 'Goal weight', activity: 'Activity', confirm: 'Confirm', fix: 'Fix' };
const EXAMPLE: Record<string, string> = {
  age: '“28 years”', height_cm: '“5 foot 6” or “168 cm”', weight_kg: '“72 kilos”', goal_type: '“weight loss”, “muscle gain”, “recomposition” or “maintain”', goal_weight_kg: '“65 kilos”, or “calculate it for me”', activity: '“lightly active” or “very active”', confirm: '“yes” or “the weight is wrong”', fix: '“the weight is wrong”',
};

// Voice onboarding: 4 questions, the mic opens by itself after each one. Typing works too.
export default function Onboarding() {
  const c = useConversation();
  const [typed, setTyped] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const step = c.onboard.step ?? 'age';
  const idx = Math.max(0, STEPS.indexOf(step === 'fix' ? 'confirm' : step));
  const recent = c.log.slice(c.onboard.from ?? 0);
  const question = [...recent].reverse().find((m) => m.who === 'coach' && m.tag === 'setup')?.text;
  const lastAnswer = [...recent].reverse().find((m) => m.who === 'you')?.text;
  const hasCards = step === 'goal_type' || step === 'activity';
  const q = splitQuestion(question ?? '', hasCards);
  const status = micLabel(c.vstate, c.handsFree, c.thinking, c.notice);

  useEffect(() => {
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') (c.onboard.step === 'done' ? c.finishSetup() : c.cancelOnboarding()); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: React.FormEvent) => { e.preventDefault(); c.send(typed); setTyped(''); };
  // "Later" just closes setup. The demo profile (sample data for Today and Analytics) is an explicit link.
  const later = () => c.cancelOnboarding();
  const demo = () => { c.cancelOnboarding(); void fillDemoProfile(c.applyTargets); };
  const a = c.onboard.answers;
  const suggestion = step === 'goal_weight_kg' && a.height_cm && a.weight_kg
    ? suggestGoalWeight({ age: Number(a.age ?? 30), height_cm: Number(a.height_cm), weight_kg: Number(a.weight_kg) })
    : null;

  // First screen: pick the language you will speak in, on screen. Nothing is said until you choose.
  if (step === 'lang') {
    return (
      <div className="onb-wrap">
        <div className="onb" role="dialog" aria-modal="true" aria-labelledby="onb-lang" tabIndex={-1} ref={dialog}>
          <header className="onb-head">
            <span className="eyebrow" style={{ flex: 1 }}>Welcome to Bolo Fit</span>
            <button className="btn btn-ghost sm" onClick={later}>Later</button>
          </header>
          <div className="onb-body">
            <KeyNotice />
            <h2 id="onb-lang" className="onb-q">Which language will you speak in?</h2>
            <p className="onb-example">Your coach will listen and reply in this language. You can change it later in Profile.</p>
          </div>
          <div className="lang-pick">
            <button className="lang-opt" onClick={() => c.chooseLang('en')}>
              <b>English</b><span>“I had 2 rotis and dal”</span>
            </button>
            <button className="lang-opt" onClick={() => c.chooseLang('hi')}>
              <b>Hinglish</b><span>“2 roti aur dal khayi”</span>
            </button>
          </div>
          <button className="link demo-link" onClick={demo}>Just exploring? Use a demo profile</button>
        </div>
      </div>
    );
  }

  // Last screen: the plan, in plain words, and three ways to start.
  if (step === 'done' && c.onboard.targets) {
    const act = (a: 'log' | 'coach' | 'workout' | 'close') => {
      c.finishSetup();
      if (a === 'coach') go('coach');
      else if (a === 'workout') go('workout');
      else if (a === 'log') {
        go('aaj');
        if (c.caps?.recognition) c.toggleMic(); // "2 roti aur dal": the mic is already listening
      }
    };
    return (
      <div className="onb-wrap">
        <div className="onb onb-reveal" role="dialog" aria-modal="true" aria-labelledby="reveal-title" tabIndex={-1} ref={dialog}>
          <header className="onb-head">
            <span className="eyebrow" style={{ flex: 1 }}>Setup complete</span>
            <button className="icon-btn" onClick={() => act('close')} aria-label="Close">{Icon.close}</button>
          </header>
          <PlanReveal t={c.onboard.targets} weightKg={Number(c.onboard.answers.weight_kg)} onAction={act} />
        </div>
      </div>
    );
  }

  return (
    <div className="onb-wrap">
      <div className="onb" role="dialog" aria-modal="true" aria-labelledby="onb-q" tabIndex={-1} ref={dialog}>
        <header className="onb-head">
          <ol className="steps" aria-label={`Question ${Math.min(idx + 1, 6)} of 6`}>
            {STEPS.map((s, i) => <li key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''}><span>{STEP_LABEL[s]}</span></li>)}
          </ol>
          <button className="btn btn-ghost sm" onClick={later}>Later</button>
        </header>
        <div className="onb-body">
          <KeyNotice />
          {step === 'age' && !lastAnswer && (
            <div className="onb-welcome">
              <p className="onb-welcome-title">Welcome to Bolo Fit</p>
              <p className="onb-welcome-sub">All your fitness needs, served by voice.</p>
            </div>
          )}
          <p className="eyebrow">{STEP_LABEL[step] ?? 'Setup'}</p>
          {q.ack && <p className="onb-ack">{q.ack}</p>}
          <h2 id="onb-q" className="onb-q" aria-live="polite">{q.ask || 'One moment…'}</h2>
          {q.hint && <p className="onb-example">{q.hint}</p>}
          <p className="onb-example">{hasCards ? 'Tap one, or say it.' : <>Try saying: {EXAMPLE[step] ?? '“yes”'}</>}</p>
          {lastAnswer && <p className="onb-heard">You said: “{lastAnswer}”</p>}
          {hasCards && (
            <ul className="choices">
              {(step === 'goal_type' ? GOALS : ACTIVITIES).map((o, i) => (
                <li key={o.id}>
                  <button className="choice" onClick={() => c.send(String(i + 1))}>
                    <b>{o.label}</b><span>{o.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {suggestion && (
            <div className="goal-calc">
              <button className="btn btn-soft" onClick={c.calcGoal}>Calculate for me · {suggestion.kg} kg</button>
              <p className="muted small">{suggestion.reason}</p>
            </div>
          )}
        </div>
        <div className="onb-mic">
          <Orb state={c.vstate} active={c.handsFree} onClick={c.toggleMic} size={hasCards ? 'lg' : 'xl'} disabled={c.caps ? !c.caps.recognition : false} label={status} />
          <p className="onb-status" aria-live="polite">{status}</p>
        </div>
        {c.error && <p className="alert" role="alert">{c.error}</p>}
        <form className="typebar" onSubmit={submit}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type here…" aria-label="Type your answer" maxLength={200} />
          <button className="btn btn-primary" disabled={!typed.trim()}>Send</button>
        </form>
      </div>
    </div>
  );
}
