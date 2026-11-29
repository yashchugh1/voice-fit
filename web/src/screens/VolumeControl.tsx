import { useEffect, useRef } from 'react';
import { setVolumeLevel, useVolumeLevel, VOLUME_STEPS } from '../shared/volume';
import { voice } from '../voice';

const SAMPLE = 'Is volume par main aise sunai dungi.';

/** − / + volume for every voice in the app. Each change plays a short sample so you can hear the level. */
export default function VolumeControl() {
  const level = useVolumeLevel();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (delta: number) => {
    const next = Math.max(0, Math.min(VOLUME_STEPS, level + delta));
    if (next === level) return;
    setVolumeLevel(next);
    // Wait for the taps to settle, then play one short sample at the new level.
    clearTimeout(timer.current);
    voice.stopSpeaking();
    if (next > 0) timer.current = setTimeout(() => void voice.say(SAMPLE), 500);
  };

  const pct = Math.round((level / VOLUME_STEPS) * 100);
  return (
    <div className="volume">
      <div className="volume-head">
        <span className="field-label">Volume</span>
        <span className="volume-value num" aria-live="polite">{level === 0 ? 'Muted' : `${pct}%`}</span>
      </div>
      <div className="volume-row">
        <button type="button" className="volume-btn" onClick={() => change(-1)} disabled={level === 0} aria-label="Volume down">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z" /><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 12h5" /></svg>
        </button>
        <div className="volume-meter" role="meter" aria-label="Volume" aria-valuemin={0} aria-valuemax={VOLUME_STEPS} aria-valuenow={level}>
          {Array.from({ length: VOLUME_STEPS }, (_, i) => (
            <span key={i} className={i < level ? 'on' : ''} style={{ height: `${30 + i * 7}%` }} />
          ))}
        </div>
        <button type="button" className="volume-btn" onClick={() => change(1)} disabled={level === VOLUME_STEPS} aria-label="Volume up">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z" /><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M15.5 12h6M18.5 9v6" /></svg>
        </button>
      </div>
      <p className="muted small">Applies to the coach, setup questions and workout cues. Starts at 40%.</p>
    </div>
  );
}
