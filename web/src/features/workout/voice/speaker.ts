import { getVolume } from '../../../shared/volume';
import type { Line } from '../coach/lines';
import { recordCoachSpeech } from './echo';
import { FailureCounter } from './failures';
import { getTrainerVoice } from './trainerVoice';

// The coach's voice. English by default; Hinglish optional (code 'hi').
// Uses the device's own voices (no key); with a Sarvam key, longer lines use
// Sarvam's more natural voice. Every spoken line is recorded for the echo filter.

export type CoachLang = 'en' | 'hi';

let lang: CoachLang = 'en';
let voice: SpeechSynthesisVoice | null = null;
let speakingUntil = 0;

function pickVoice(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices();
  const l = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
  const googleHindi = voices.find((v) => l(v).startsWith('hi') && /google/i.test(v.name));
  const anyHindi = voices.find((v) => l(v).startsWith('hi'));
  const indianEnglish = voices.find((v) => l(v) === 'en-in');
  const googleEnglish =
    voices.find((v) => /google uk english/i.test(v.name)) ?? voices.find((v) => /google us english/i.test(v.name));
  const anyEnglish = voices.find((v) => l(v).startsWith('en'));
  // English mode: an English voice (Indian English first). Hinglish mode: Google हिन्दी.
  voice =
    lang === 'hi'
      ? (googleHindi ?? anyHindi ?? indianEnglish ?? null)
      : (indianEnglish ?? googleEnglish ?? anyEnglish ?? googleHindi ?? null);
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}

export function setCoachLang(next: CoachLang): void {
  lang = next;
  pickVoice();
}

export function getCoachLang(): CoachLang {
  return lang;
}

function canReadDevanagari(): boolean {
  return !!voice && voice.lang.toLowerCase().startsWith('hi');
}

export function voiceName(): string {
  return voice ? voice.name : 'device default';
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** 0-999 in English words; larger numbers stay as digits. */
export function numberWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + numberWords(n % 100) : '');
}

export function textOf(part: Line | string): string {
  if (typeof part === 'string') return part;
  if (lang === 'en') return part.en;
  return canReadDevanagari() ? part.dev : part.roman;
}

// --- browser voice ----
const SOFT = { rate: 0.9, pitch: 0.95, volume: 0.85 }; // calm, not rushed
const MIN_SILENCE_MS = 600; // gap after one line before an unforced line may start
const spokenCount = new Map<string, number>();
let lastEndAt = 0;
// Who may cut off whom. A line can only interrupt a line of the same or lower priority:
//   0 = bare rep count, 1 = other coaching (praise, setup), 2 = correction.
// So a rep count or "That's it!" never talks over a correction; the count stays on screen.
// A new correction waits for the one being spoken to finish (one slot, the newest wins).
type Priority = 0 | 1 | 2;
let currentPri: Priority = 0;
let currentUntil = 0; // safety: Chrome sometimes never fires onend
let pendingCorrection: { parts: (Line | string)[]; opts: SayOpts } | null = null;
// What is speaking now: a browser utterance, or a token for a Sarvam clip (Hinglish trainer voice).
// Chrome drops utterances that get garbage-collected mid-speech; keep a reference.
let current: SpeechSynthesisUtterance | object | null = null;

type SayOpts = { interrupt?: boolean; rate?: number; limit?: number; loud?: boolean };

const isBareCount = (p: Line | string) => typeof p === 'string' && /^\s*\d+\s*$/.test(p);

/** Priority of a line: corrections are the loud lines with real words in them. */
export function priorityOf(parts: (Line | string)[], loud = false): Priority {
  if (parts.every(isBareCount)) return 0;
  return loud ? 2 : 1;
}

/** Priority of what is being spoken right now, or -1 when quiet. */
function busyPriority(): number {
  return current && performance.now() < currentUntil ? currentPri : -1;
}

/** Forget what was said (call when a new set starts). */
export function resetSpeechMemory(): void {
  spokenCount.clear();
}

/**
 * Speak one or more lines as a single utterance.
 * `interrupt` cuts off whatever is playing (used for rep counts, which must stay on beat).
 */
export function say(
  parts: (Line | string)[],
  opts: SayOpts = {},
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  // Repeat cap: a coaching line (not a bare count) is spoken at most `limit` times per set.
  // Counts still go out; a capped line is dropped and the on-screen cue carries it.
  if (opts.limit !== undefined) {
    const key = parts.filter((p): p is Line => typeof p !== 'string').map((p) => p.en).join('|');
    if (key) {
      const n = spokenCount.get(key) ?? 0;
      if (n >= opts.limit) {
        parts = parts.filter((p) => typeof p === 'string');
        if (!parts.length) return;
      } else spokenCount.set(key, n + 1);
    }
  }
  // Unforced (non-interrupting) lines wait for a breath of silence after the last one.
  if (!opts.interrupt && performance.now() < lastEndAt + MIN_SILENCE_MS) return;
  // A full stop between parts gives the voice a natural pause ("Five. Go a little deeper.").
  let text = parts.map(textOf).join('. ').replace(/([.!?।])\./g, '$1');
  // A Hindi voice reads "12" as "baarah"; in English mode, spell numbers out.
  if (lang === 'en' && canReadDevanagari()) text = text.replace(/\d+/g, (d) => numberWords(Number(d)));
  if (!text.trim()) return;
  const pri = priorityOf(parts, opts.loud);
  const busy = busyPriority();
  if (busy > pri) return; // never talk over something more important
  if (busy === 2 && pri === 2) {
    pendingCorrection = { parts, opts }; // let the current correction finish first
    return;
  }
  if (opts.interrupt || busy >= 0) {
    speechSynthesis.cancel();
    stopAudio();
  } else if (speechSynthesis.pending) return; // never let a queue of stale lines build up
  // Hinglish with Sarvam: every line in the trainer's own voice (Kabir by default), from preloaded clips.
  if (lang === 'hi' && sarvamVoice) {
    const devText = parts.map((p) => (typeof p === 'string' ? p : p.dev)).join('. ').replace(/([.!?।])\./g, '$1');
    playTrainerLine(devText, text, pri, opts);
    return;
  }
  speakDevice(text, pri, opts);
}

/** One line through the browser's own voice (English, or when Sarvam is off). */
function speakDevice(text: string, pri: Priority, opts: SayOpts): void {
  recordCoachSpeech(text);
  const u = new SpeechSynthesisUtterance(text);
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  } else {
    u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  }
  u.rate = opts.rate ?? SOFT.rate;
  u.pitch = SOFT.pitch;
  // The app's volume setting; corrections go out a little louder than counts and praise.
  const v = getVolume();
  u.volume = v === 0 ? 0 : opts.loud ? Math.min(1, v + 0.2) : v * SOFT.volume;
  u.onend = u.onerror = () => {
    if (current !== u) return;
    current = null;
    lastEndAt = performance.now();
    speakingUntil = lastEndAt + 400;
    const next = pendingCorrection;
    pendingCorrection = null;
    if (next) setTimeout(() => say(next.parts, { ...next.opts, interrupt: true }), 250);
  };
  current = u;
  currentPri = pri;
  // ~2.5 words a second at normal speed, plus slack, in case onend never arrives.
  currentUntil = performance.now() + (text.split(/\s+/).length / 2.5 / u.rate) * 1000 + 1500;
  speechSynthesis.speak(u);
}

// --- Hinglish trainer voice for every line ------------------------------------
// Counts and corrections must be instant, so their clips are loaded when a set starts (prefetchTrainer);
// anything else is fetched when first said and kept for the rest of the session.
const clipCache = new Map<string, Promise<string | null>>();

function trainerClip(text: string): Promise<string | null> {
  const key = `${getTrainerVoice()}|${text}`;
  const hit = clipCache.get(key);
  if (hit) return hit;
  const job = (async () => {
    try {
      const r = await fetch('/api/workout/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, lang: 'hi', speaker: getTrainerVoice() }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return null;
      return URL.createObjectURL(await r.blob());
    } catch {
      return null;
    }
  })();
  job.then((url) => { if (!url) clipCache.delete(key); }); // failures are not remembered
  clipCache.set(key, job);
  return job;
}

/** Load the trainer's clips for lines about to be needed (rep counts, this exercise's corrections). */
export function prefetchTrainer(lines: (Line | string)[]): void {
  if (lang !== 'hi' || !sarvamVoice) return;
  const texts = [...new Set(lines.map((p) => (typeof p === 'string' ? p : p.dev)))];
  let i = 0;
  const next = (): Promise<void> => (i < texts.length ? trainerClip(texts[i++]).then(next) : Promise.resolve());
  for (let k = 0; k < 4; k++) void next(); // four at a time, so Sarvam is not flooded
}

function playTrainerLine(devText: string, deviceText: string, pri: Priority, opts: SayOpts): void {
  const token = {};
  const gen = speechGen;
  current = token;
  currentPri = pri;
  currentUntil = performance.now() + 8000; // until the clip's real length is known
  recordCoachSpeech(devText);
  void trainerClip(devText).then((url) => {
    if (current !== token || gen !== speechGen) return; // something newer took over
    if (!url) { current = null; speakDevice(deviceText, pri, opts); return; } // Sarvam failed: never go silent
    const a = new Audio(url);
    const v = getVolume();
    a.volume = v === 0 ? 0 : opts.loud ? Math.min(1, v + 0.2) : v * SOFT.volume;
    audio = a;
    a.onloadedmetadata = () => { if (current === token && Number.isFinite(a.duration)) currentUntil = performance.now() + a.duration * 1000 + 500; };
    a.onended = a.onerror = () => {
      if (audio === a) audio = null;
      if (current !== token) return;
      current = null;
      lastEndAt = performance.now();
      speakingUntil = lastEndAt + 400;
      const next = pendingCorrection;
      pendingCorrection = null;
      if (next) setTimeout(() => say(next.parts, { ...next.opts, interrupt: true }), 250);
    };
    a.play().catch(() => { if (current === token) { current = null; speakDevice(deviceText, pri, opts); } });
  });
}

// --- Sarvam voice for longer coach lines (plans, set summaries) -------------
// Rep counts and quick cues stay on the browser voice: they must be instant.

let sarvamVoice = false;
let audio: HTMLAudioElement | null = null;
let sarvamQueue: Promise<void> = Promise.resolve();
const sarvamFailures = new FailureCounter(2);
// Bumped by stopSpeaking(): Sarvam lines queued or still downloading before the stop are dropped,
// so nothing plays after the screen that asked for it has gone (e.g. the host switched tabs).
let speechGen = 0;

export function setSarvamVoice(on: boolean): void {
  sarvamVoice = on;
}

function stopAudio(): void {
  if (audio) {
    audio.pause();
    audio = null;
  }
}

async function playSarvam(text: string, gen: number): Promise<boolean> {
  try {
    const r = await fetch('/api/workout/tts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Hinglish: the trainer's own voice (Kabir unless changed in Profile). English: unchanged.
      body: JSON.stringify({ text, lang, ...(lang === 'hi' ? { speaker: getTrainerVoice() } : {}) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      if (sarvamFailures.fail()) sarvamVoice = false; // stop paying a failed round trip on every line
      return false;
    }
    sarvamFailures.ok();
    const blob = await r.blob();
    if (gen !== speechGen) return true; // stopped while downloading: stay quiet
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    a.volume = getVolume();
    audio = a;
    recordCoachSpeech(text);
    // A phone that blocks sound outside a tap refuses play(): report it, so the device voice says the line.
    const played = await new Promise<boolean>((resolve) => {
      a.onended = a.onerror = a.onpause = () => resolve(true);
      a.play().catch((err: Error) => resolve(err?.name !== 'NotAllowedError'));
    });
    URL.revokeObjectURL(url);
    if (audio === a) audio = null;
    if (!played) return false;
    speakingUntil = performance.now() + 400;
    return true;
  } catch {
    if (sarvamFailures.fail()) sarvamVoice = false;
    return false;
  }
}

/** Longer coach lines: Sarvam's voice when its key is set, else the browser voice. */
export function sayLong(parts: (Line | string)[], opts: { interrupt?: boolean } = {}): void {
  if (!sarvamVoice) {
    say(parts, opts);
    return;
  }
  const text = parts.map((p) => (typeof p === 'string' ? p : lang === 'en' ? p.en : p.dev)).join(' ');
  if (opts.interrupt) {
    stopSpeaking();
    sarvamQueue = Promise.resolve();
  }
  const gen = speechGen;
  sarvamQueue = sarvamQueue.then(async () => {
    if (gen !== speechGen) return;
    const ok = await playSarvam(text, gen);
    if (!ok && gen === speechGen) say(parts);
  });
}

/** True while the coach is talking, plus a short tail. */
export function isCoachSpeaking(): boolean {
  return (
    (typeof window !== 'undefined' && 'speechSynthesis' in window && speechSynthesis.speaking) ||
    (audio !== null && !audio.paused) ||
    performance.now() < speakingUntil
  );
}

export function stopSpeaking(): void {
  speechGen++;
  pendingCorrection = null;
  current = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.cancel();
  stopAudio();
}
