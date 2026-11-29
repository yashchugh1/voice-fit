import { useEffect, useState } from 'react';
import { api } from '../diary/api';
import { useProfile } from '../shared/profile';
import { DEFAULT_TRAINER_VOICE, getTrainerVoice, setTrainerVoice } from '../features/workout/voice/trainerVoice';
import { getVolume } from '../shared/volume';
import { voice } from '../voice';

// Hinglish samples are unchanged from before; English has its own.
const SAMPLE_HI = 'नमस्ते! मैं आपकी बोलो फिट कोच हूँ। आज आपने दो रोटी और एक कटोरी दाल खाई, कुल तीन सौ चालीस कैलोरी।';
const SAMPLE_MIX = 'Namaste! Main aapki Bolo Fit coach hoon. Aaj aapne do roti aur ek katori dal khayi, total 340 calories.';
const SAMPLE_EN = "Hi! I'm your Bolo Fit coach. Today you had two rotis and a bowl of dal, 340 calories in total.";
const SAMPLE_TRAINER = 'नमस्ते! मैं आपका बोलो फ़िट ट्रेनर हूँ। चलो, आज दस स्क्वाट्स से शुरू करते हैं, मैं हर रेप देख रहा हूँ।';
const SPEEDS = [['1', 'Normal'], ['1.2', 'A bit faster'], ['1.4', 'Fast']] as const;
/** Each coach language starts with Ritu. */
const DEFAULT_VOICE = { en: 'ritu_en_medical', hi: 'ritu_hi_conversation' } as const;

type VoiceOption = { id: string; label: string; description: string; lang?: 'en' | 'hi' };

// Choose the Sarvam voice, speed and (Hinglish only) how numbers are read, for the current coach language.
// Each change plays a short sample.
export default function VoicePicker() {
  const lang = useProfile().lang;
  const [all, setAll] = useState<VoiceOption[]>([]);
  const [speaker, setSpeaker] = useState('');
  const [pace, setPace] = useState(String(voice.getPace()));
  const [numbers, setNumbers] = useState(voice.getNumbers());
  const [engine, setEngine] = useState(voice.getEngine());
  const voices = all.filter((v) => (v.lang ?? 'hi') === lang);
  const trainerVoices = all.filter((v) => (v.lang ?? 'hi') === 'hi');
  const [trainer, setTrainer] = useState(getTrainerVoice());

  /** Play the trainer sample through the workout's own voice route, as a workout would. */
  const previewTrainer = async (id = trainer) => {
    voice.stopSpeaking();
    try {
      const r = await fetch('/api/workout/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: SAMPLE_TRAINER, lang: 'hi', speaker: id }) });
      if (!r.ok) return;
      const a = new Audio(URL.createObjectURL(await r.blob()));
      a.volume = getVolume();
      void a.play();
    } catch { /* no sample; the choice is still saved */ }
  };

  useEffect(() => { api.voices().then((r) => setAll(r.voices as VoiceOption[])).catch(() => setAll([])); }, []);

  // Pick up the saved voice for this language, or Ritu.
  useEffect(() => {
    if (!voices.length) return;
    const saved = voice.getSpeaker(lang);
    const cur = voices.some((v) => v.id === saved) ? saved : voices.find((v) => v.id === DEFAULT_VOICE[lang])?.id ?? voices[0].id;
    setSpeaker(cur);
    if (cur !== saved) voice.setSpeaker(cur, lang);
  }, [lang, all]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = (id = speaker) => {
    voice.stopSpeaking();
    void voice.say(lang === 'en' ? SAMPLE_EN : id.includes('enhi') ? SAMPLE_MIX : SAMPLE_HI);
  };

  if (!voices.length) return <p className="muted">Loading voices…</p>;
  return (
    <div className="voicepick">
      <label className="field">
        <span>App voice ({lang === 'en' ? 'English' : 'Hinglish'})</span>
        <select value={speaker} onChange={(e) => { setSpeaker(e.target.value); voice.setSpeaker(e.target.value, lang); preview(e.target.value); }}>
          {voices.map((v) => <option key={v.id} value={v.id}>{v.label} · {v.description}</option>)}
        </select>
      </label>
      {trainerVoices.length > 0 && (
        <label className="field">
          <span>Workout trainer voice (Hinglish workouts)</span>
          <select value={trainerVoices.some((v) => v.id === trainer) ? trainer : DEFAULT_TRAINER_VOICE} onChange={(e) => { setTrainer(e.target.value); setTrainerVoice(e.target.value); void previewTrainer(e.target.value); }}>
            {trainerVoices.map((v) => <option key={v.id} value={v.id}>{v.label} · {v.description}{v.id === DEFAULT_TRAINER_VOICE ? ' (default)' : ''}</option>)}
          </select>
          <button type="button" className="btn btn-soft sm" style={{ justifySelf: 'start' }} onClick={() => void previewTrainer()}>▶ Play the trainer</button>
        </label>
      )}
      {voice.hasBrowserRecognition() && (
        <div className="field">
          <span>Listening</span>
          <div className="seg" role="group" aria-label="Listening">
            <button className={engine === 'browser' ? 'on' : ''} onClick={() => { setEngine('browser'); voice.setEngine('browser'); }}>Browser</button>
            <button className={engine === 'sarvam' ? 'on' : ''} onClick={() => { setEngine('sarvam'); voice.setEngine('sarvam'); }}>Sarvam</button>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            {engine === 'browser'
              ? "Chrome's own recognition: replies can start sooner, but it misses words and often stops listening."
              : 'Sarvam is more accurate with mixed Hindi and English and listens reliably. The default.'}
          </p>
        </div>
      )}
      <div className="field">
        <span>Voice speed</span>
        <div className="seg" role="group" aria-label="Speed">
          {SPEEDS.map(([v, l]) => (
            <button key={v} className={pace === v ? 'on' : ''} onClick={() => { setPace(v); voice.setPace(Number(v)); preview(); }}>{l}</button>
          ))}
        </div>
      </div>
      {lang === 'hi' && (
        <div className="field">
          <span>How numbers are read</span>
          <div className="seg" role="group" aria-label="Numbers">
            <button className={numbers === 'en' ? 'on' : ''} onClick={() => { setNumbers('en'); voice.setNumbers('en'); preview(); }}>English (ninety)</button>
            <button className={numbers === 'hi' ? 'on' : ''} onClick={() => { setNumbers('hi'); voice.setNumbers('hi'); preview(); }}>Hindi (nabbe)</button>
          </div>
        </div>
      )}
      <button className="btn btn-soft sm" onClick={() => preview()}>▶ Play a sample</button>
    </div>
  );
}
