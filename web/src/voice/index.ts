// Voice layer: speech in (browser recognition, or Sarvam when its key is set) and speech
// out (Sarvam TTS when its key is set, else the device's Hindi voice).
import { getVolume, onVolumeChange } from '../shared/volume';
import { isEcho, LiveMic } from './live';
import { micBlockedReason } from './audioUnlock';
import type { Command } from '../events';
import { toCommand } from './commands';
import { speakable, type NumberStyle } from './speakable';

// Pre-made clips live in web/public/cues/<id>.mp3. Until a clip exists we speak the text instead.
// TODO(agree with teammate): the full CueId list from the brief was cut off after back_straight.
export type CueId =
  | `count_${number}` // count_1 .. count_20
  | 'go' | 'good' | 'set_done' | 'rest_30' | 'next_exercise'
  | 'step_back' | 'turn_side' | 'shallow' | 'back_straight';

const CUE_TEXT_EN: Record<string, string> = {
  go: "Let's begin",
  good: 'Great job',
  set_done: 'Set complete',
  rest_30: 'Rest for thirty seconds',
  next_exercise: 'Next exercise',
  step_back: 'Step back a little',
  turn_side: 'Turn sideways',
  shallow: 'Go a little lower',
  back_straight: 'Keep your back straight',
};
const CUE_TEXT: Record<string, string> = {
  go: 'Chalo shuru karte hain',
  good: 'Bahut badhiya',
  set_done: 'Set poora hua',
  rest_30: 'Tees second aaram karo',
  next_exercise: 'Agli exercise',
  step_back: 'Thoda peeche hatiye',
  turn_side: 'Side se khade ho jaiye',
  shallow: 'Thoda aur neeche',
  back_straight: 'Kamar seedhi rakho',
};

export interface Voice {
  startListening(mode: 'command' | 'conversation'): void;
  stopListening(): void;
  onCommand(cb: (cmd: Command, raw: string) => void): void; // command mode
  onUtterance(cb: (text: string) => void): void; // conversation mode
  say(text: string, onStart?: () => void): Promise<void>; // Sarvam TTS if available, else device voice; onStart fires when sound begins
  playCue(id: CueId): Promise<void>; // instant pre-made clip
  isSpeaking(): boolean;
}

export type VoiceState = 'idle' | 'listening' | 'speaking';

/* eslint-disable @typescript-eslint/no-explicit-any */
const Recognition: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

const GOOD_VOICE = /google|lekha|kajal|neerja|swara|rishi|veena|aditi|raveena/i;

const SPEAKER_KEY = 'bolo.sarvamSpeaker'; // Hinglish voice (kept from before)
const SPEAKER_KEY_EN = 'bolo.sarvamSpeaker.en'; // English voice
const PACE_KEY = 'bolo.sarvamPace';
const NUMBERS_KEY = 'bolo.numbers';
const ENGINE_KEY = 'bolo.listenEngine';
const AFTER_SPEECH_MS = 6000; // without the mic button, keep listening this long after the app stops talking
const SPLIT_KEY = 'bolo.voiceSplit.v1'; // app voice and workout trainer voice became separate settings
export type ListenEngine = 'browser' | 'sarvam';
const MAX_CLIPS = 4; // a long reply is cut into at most this many sentences-groups, made in parallel
const START_TIMEOUT_MS = 1500;
// On-device voices first: a remote one (like "Google हिन्दी") needs its server and fails silently without it.
const voiceScore = (v: SpeechSynthesisVoice) => (v.localService ? 2 : 0) + (GOOD_VOICE.test(v.name) ? 1 : 0);

/** Installed voices for the first language prefix that has any, best first. */
function candidateVoices(prefixes: string[]): SpeechSynthesisVoice[] {
  const voices = speechSynthesis.getVoices();
  for (const p of prefixes) {
    const pool = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(p));
    if (pool.length) return [...pool].sort((a, b) => voiceScore(b) - voiceScore(a));
  }
  return [];
}


class VoiceImpl implements Voice {
  private rec: any = null;
  private mode: 'command' | 'conversation' = 'conversation';
  private wantListening = false;
  private speaking = false;
  private lastSpokeAt = 0;
  private speaker = ''; // chosen Hinglish Sarvam voice id; empty = the server's default
  private speakerEn = ''; // chosen English Sarvam voice id
  private lang: 'en' | 'hi' = 'en'; // coach language: English (default) or Hinglish
  // Who turns speech into text: Sarvam (default when its key is set: better Hinglish, works in every browser,
  // and it answers in ~0.3 s) or the browser's own recognition (streams while you talk, but misses words and
  // drops out). Without a Sarvam key the browser is used whatever this says.
  private engine: ListenEngine = 'sarvam';
  private numbers: NumberStyle = 'en'; // how numbers are spoken: English words (Hinglish habit) or Hindi
  private pace = 1.2; // Sarvam speaking speed; 1 is Sarvam's default and sounded slow
  private audio: HTMLAudioElement | null = null; // the clip playing now
  private speakGen = 0; // bumps when speech is interrupted, so a stale reply stops quietly
  private listenStart = 0; // when the mic last opened
  private utterance: SpeechSynthesisUtterance | null = null;
  private sarvam = false;
  private recorder: MediaRecorder | null = null;
  // Always-on listening (Sarvam): the mic stays open between turns and while the coach talks.
  private live: LiveMic | null = null;
  private armed = false; // deliver the next thing the user says (off while a reply is being worked out)
  private lastSpoken = ''; // what the coach said last, to spot its own voice coming back through the mic
  private ducked = false;
  // Listening while the app talks (and a few seconds after), without the mic button: the user can answer
  // or interrupt any reply. "transient" marks a mic opened only for that, which closes itself afterwards.
  private whileSpeaking = false;
  private transient = false;
  private windowTimer: ReturnType<typeof setTimeout> | undefined;
  private sttPending = false;
  private commandCb: (cmd: Command, raw: string) => void = () => {};
  private utteranceCb: (text: string) => void = () => {};
  private errorCb: (msg: string) => void = () => {};
  private noticeCb: (msg: string) => void = () => {};
  private statusTimer: ReturnType<typeof setInterval> | undefined;
  private stateCb: (s: VoiceState) => void = () => {};
  private endedCb: () => void = () => {};

  /** Ask the api which optional services have keys. Safe to call more than once. */
  async init(): Promise<{ sarvam: boolean; recognition: boolean }> {
    if ('speechSynthesis' in window) speechSynthesis.getVoices(); // Chrome loads its voice list lazily
    try {
      this.speaker = localStorage.getItem(SPEAKER_KEY) ?? '';
      // Kabir is now the workout trainer's voice (it has its own picker). An app voice saved as Kabir
      // before that split goes back to the default (Ritu) once; picking Kabir again afterwards sticks.
      if (!localStorage.getItem(SPLIT_KEY)) {
        if (this.speaker === 'kabir_hi_conversational') { this.speaker = ''; localStorage.removeItem(SPEAKER_KEY); }
        localStorage.setItem(SPLIT_KEY, '1');
      }
      this.speakerEn = localStorage.getItem(SPEAKER_KEY_EN) ?? '';
      this.pace = Number(localStorage.getItem(PACE_KEY)) || this.pace;
      if (localStorage.getItem(NUMBERS_KEY) === 'hi') this.numbers = 'hi';
      if (localStorage.getItem(ENGINE_KEY) === 'browser') this.engine = 'browser';
    } catch { /* storage blocked: use the defaults */ }
    await this.refreshStatus();
    // Sarvam can run out of credits and come back after a top-up: look again every minute.
    clearInterval(this.statusTimer);
    this.statusTimer = setInterval(() => void this.refreshStatus(), 60_000);
    return { sarvam: this.sarvam, recognition: Boolean(Recognition) || this.sarvam };
  }

  /** Does the server say Sarvam works right now? (A key can be set while the account has no credits.) */
  async refreshStatus() {
    try {
      this.sarvam = Boolean((await (await fetch('/api/diary/status')).json()).sarvam);
    } catch {
      this.sarvam = false;
    }
  }

  getEngine(): ListenEngine { return this.engine; }
  setEngine(e: ListenEngine) {
    this.engine = e;
    try { localStorage.setItem(ENGINE_KEY, e); } catch { /* storage blocked: lasts until reload */ }
  }
  /** Whether this browser has its own speech recognition (Chrome, Edge). */
  hasBrowserRecognition() { return Boolean(Recognition); }
  getNumbers() { return this.numbers; }
  setNumbers(n: NumberStyle) {
    this.numbers = n;
    try { localStorage.setItem(NUMBERS_KEY, n); } catch { /* storage blocked: lasts until reload */ }
  }
  getPace() { return this.pace; }
  setPace(p: number) {
    this.pace = p;
    try { localStorage.setItem(PACE_KEY, String(p)); } catch { /* storage blocked: lasts until reload */ }
  }
  /** English: listen in en-IN and speak with the English voice. Hinglish: unchanged (hi-IN, Hinglish voice). */
  getLang() { return this.lang; }
  setLang(l: 'en' | 'hi') { this.lang = l; }
  /** The chosen voice for a coach language (default: the current one). */
  getSpeaker(l: 'en' | 'hi' = this.lang) { return l === 'en' ? this.speakerEn : this.speaker; }
  setSpeaker(id: string, l: 'en' | 'hi' = this.lang) {
    if (l === 'en') this.speakerEn = id; else this.speaker = id;
    try { localStorage.setItem(l === 'en' ? SPEAKER_KEY_EN : SPEAKER_KEY, id); } catch { /* storage blocked: lasts until reload */ }
  }
  /** True only with a real Hindi voice (Sarvam). Device voices commonly skip Devanagari, so callers speak romanized text. */
  speaksHindi() { return this.sarvam; }
  onCommand(cb: (cmd: Command, raw: string) => void) { this.commandCb = cb; }
  onUtterance(cb: (text: string) => void) { this.utteranceCb = cb; }
  onError(cb: (msg: string) => void) { this.errorCb = cb; }
  /** A heads-up that is not an error ("Sarvam is unavailable, using the browser microphone"). */
  onNotice(cb: (msg: string) => void) { this.noticeCb = cb; }
  onState(cb: (s: VoiceState) => void) { this.stateCb = cb; }
  /** A conversation-mode listening session ended without delivering an utterance (silence, noise, dropped echo). */
  onEnded(cb: () => void) { this.endedCb = cb; }
  isSpeaking() { return this.speaking; }

  private emit() {
    this.stateCb(this.speaking ? 'speaking' : this.wantListening || this.live ? 'listening' : 'idle');
  }

  private heard(text: string) {
    const raw = text.trim();
    // Echo guard: speakers leak into the mic, so ignore anything heard while or just after we talk.
    // Echo means the mic was open while we were talking. A session opened after the voice stopped is the user.
    const echo = this.speaking || this.listenStart < this.lastSpokeAt + 150;
    if (!raw || echo) {
      if (this.mode === 'conversation') { this.wantListening = false; this.emit(); this.endedCb(); }
      return;
    }
    if (this.mode === 'command') {
      const cmd = toCommand(raw);
      if (cmd) this.commandCb(cmd, raw);
    } else {
      this.wantListening = false; // conversation mode is one utterance per start
      this.emit();
      this.utteranceCb(raw);
    }
  }

  /** Open the mic while the app speaks (and AFTER_SPEECH_MS after), even when the user has not tapped it. */
  setListenWhileSpeaking(on: boolean) {
    this.whileSpeaking = on;
    if (!on && this.transient) this.stopListening();
  }

  /** Close a mic that was opened only for a reply, once the user has had their chance to answer. */
  private closeWindowLater(ms = AFTER_SPEECH_MS) {
    clearTimeout(this.windowTimer);
    if (!this.transient) return;
    this.windowTimer = setTimeout(() => {
      if (!this.transient || this.speaking) return;
      if (this.live?.hearing || this.sttPending) return this.closeWindowLater(1000); // they are talking: wait
      this.stopListening();
    }, ms);
  }

  startListening(mode: 'command' | 'conversation') {
    this.transient = false; // the user asked for the mic: it stays on until they stop it
    clearTimeout(this.windowTimer);
    if (this.wantListening && this.mode === mode) return; // already listening
    this.mode = mode;
    this.listenStart = Date.now();
    this.wantListening = true;
    this.emit();
    const useSarvam = this.sarvam && mode === 'conversation' && (this.engine === 'sarvam' || !Recognition);
    if (useSarvam) void this.startLive();
    else this.startRecognition();
  }

  /** Hands-free: keep listening until stopListening(), also while the coach talks. */
  private async startLive() {
    this.armed = true;
    if (this.live) return; // already open (or opening)
    const blocked = micBlockedReason();
    if (blocked) {
      this.armed = false;
      this.wantListening = false;
      this.emit();
      this.errorCb(blocked);
      return;
    }
    const live = new LiveMic({
      coachSpeaking: () => this.speaking,
      onSpeechStart: () => { if (this.armed && this.speaking) this.duck(true); },
      onSpeechDropped: () => this.duck(false),
      onUtterance: (wav) => void this.liveUtterance(wav),
    });
    this.live = live;
    try {
      await live.start();
    } catch {
      this.live = null;
      this.armed = false;
      this.wantListening = false;
      this.emit();
      this.errorCb('Microphone permission denied.');
    }
  }

  /** While the user talks over the coach, the coach gets quieter until we know it was really them. */
  private duck(on: boolean) {
    this.ducked = on;
    if (this.audio) this.audio.volume = getVolume() * (on ? 0.25 : 1);
  }

  private async liveUtterance(wav: ArrayBuffer) {
    if (!this.armed) { this.duck(false); return; }
    let text = '';
    this.sttPending = true;
    try {
      const r = await fetch(`/api/diary/stt?lang=${this.lang}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? 'stt failed');
      text = String(body.text ?? '').trim();
      this.sttPending = false;
    } catch (err) {
      this.sttPending = false;
      this.duck(false);
      this.sarvam = false; // the status check brings it back when Sarvam works again
      void this.refreshStatus();
      if (Recognition && this.armed) {
        // Do not leave the user hanging: keep listening with the browser's own recognition.
        this.live?.stop();
        this.live = null;
        this.noticeCb('Sarvam voice is unavailable right now, so the browser microphone is on. Please say that again.');
        this.listenStart = Date.now();
        this.wantListening = true;
        this.mode = 'conversation';
        this.emit();
        this.startRecognition();
      } else {
        this.errorCb(`Sarvam speech-to-text failed: ${(err as Error).message}`);
      }
      return;
    }
    const recent = this.speaking || Date.now() - this.lastSpokeAt < 1500;
    if (!this.armed || !text || (recent && isEcho(text, this.lastSpoken))) { this.duck(false); return; }
    if (this.speaking) this.stopSpeaking(); // the user talked over the coach: they win
    this.duck(false);
    this.armed = false; // one answer at a time; the caller re-arms after replying
    this.closeWindowLater(15000); // a mic opened for a reply: the next reply re-opens it; close if none comes
    this.utteranceCb(text);
  }

  stopListening() {
    this.transient = false;
    clearTimeout(this.windowTimer);
    this.armed = false;
    this.live?.stop();
    this.live = null;
    this.wantListening = false;
    try { this.rec?.stop(); } catch { /* already stopped */ }
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.emit();
  }

  private startRecognition() {
    const blocked = micBlockedReason();
    if (blocked) {
      this.wantListening = false;
      this.emit();
      this.errorCb(blocked);
      return;
    }
    if (!Recognition) {
      this.wantListening = false;
      this.emit();
      this.errorCb('This browser has no speech recognition. Use Chrome, or type below.');
      return;
    }
    const rec = new Recognition();
    rec.lang = this.lang === 'en' ? 'en-IN' : 'hi-IN'; // Hinglish: hi-IN understands Hindi and English words in Hindi speech
    rec.continuous = this.mode === 'command';
    rec.interimResults = false;
    let gotResult = false;
    rec.onresult = (e: any) => {
      const r = e.results[e.results.length - 1];
      if (r.isFinal) { gotResult = true; this.heard(r[0].transcript); }
    };
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.wantListening = false;
      this.emit();
      const msg: Record<string, string> = {
        'not-allowed': 'Microphone permission denied.',
        network: "The browser's speech service could not be reached (it needs the internet). Tap the mic to retry, or type below.",
      };
      this.errorCb(msg[e.error] ?? `Speech error: ${e.error}`);
    };
    rec.onend = () => {
      // Continuous mode drops now and then; keep command listening alive unless we are talking.
      if (this.wantListening && this.mode === 'command' && !this.speaking) this.startRecognition();
      else if (this.mode === 'conversation') {
        this.wantListening = false;
        this.emit();
        if (!gotResult) this.endedCb(); // silence: let the caller decide whether to listen again
      }
    };
    this.rec = rec;
    try { rec.start(); } catch { /* already started */ }
  }

  async say(text: string, onStart?: () => void): Promise<void> {
    const resume = this.wantListening && this.mode === 'command';
    try { this.rec?.abort(); } catch { /* not running */ } // do not hear ourselves
    const gen = ++this.speakGen;
    this.speaking = true;
    this.lastSpoken = text;
    clearTimeout(this.windowTimer);
    if (this.live) this.armed = true; // hands-free: the user can talk over this
    else if (this.whileSpeaking && this.sarvam && this.engine === 'sarvam') {
      // Not hands-free, but the user may answer or interrupt this reply: listen while it plays.
      this.transient = true;
      this.mode = 'conversation';
      void this.startLive();
    }
    this.emit();
    let started = false;
    const begin = () => { if (!started) { started = true; onStart?.(); } };
    try {
      const spoken = speakable(text, this.lang === 'en' ? 'en' : this.numbers); // what is said can differ from what is shown
      const done = this.sarvam && (await this.speakWithSarvam(spoken, gen, begin));
      if (!done && gen === this.speakGen) await this.speakWithDevice(spoken, begin);
    } finally {
      begin(); // the text still appears if nothing could be spoken
      if (gen === this.speakGen) {
        this.speaking = false;
        this.lastSpokeAt = Date.now();
        this.emit();
        if (resume && this.wantListening) this.startRecognition();
        this.closeWindowLater();
      }
    }
  }

  /** Cut the coach off (the user wants to talk). Whatever is playing stops now. */
  stopSpeaking() {
    this.speakGen++;
    this.audio?.pause();
    this.audio = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.speaking = false;
    this.lastSpokeAt = Date.now();
    this.emit();
  }

  /** Sentences, grouped into at most MAX_CLIPS pieces so the first one is short and quick to make. */
  private clips(text: string): string[] {
    const sentences = text.split(/(?<=[.?!।])\s+/).filter(Boolean);
    const per = Math.ceil(sentences.length / MAX_CLIPS);
    const out: string[] = [];
    for (let i = 0; i < sentences.length; i += per) out.push(sentences.slice(i, i + per).join(' '));
    return out.length ? out : [text];
  }

  // Recent clips by text + voice settings: fixed lines (setup questions) play at once the second time,
  // and prefetch() can load them before they are needed.
  private clipCache = new Map<string, Promise<string | null>>();

  private clipKey(text: string) {
    return `${this.lang}|${this.getSpeaker()}|${this.pace}|${text}`;
  }

  /** Load the audio for lines we are about to say, so there is no wait when we say them. */
  prefetch(lines: string[]) {
    if (!this.sarvam) return;
    for (const line of lines) for (const c of this.clips(line)) void this.fetchClip(c);
  }

  private fetchClip(text: string): Promise<string | null> {
    const key = this.clipKey(text);
    const hit = this.clipCache.get(key);
    if (hit) return hit;
    const job = this.fetchClipNow(text).then((clip) => {
      if (!clip) this.clipCache.delete(key); // failures are not remembered
      return clip;
    });
    this.clipCache.set(key, job);
    if (this.clipCache.size > 60) this.clipCache.delete(this.clipCache.keys().next().value as string);
    return job;
  }

  private async fetchClipNow(text: string): Promise<string | null> {
    try {
      const r = await fetch('/api/diary/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, lang: this.lang === 'en' ? 'en-IN' : 'hi-IN', speaker: this.getSpeaker() || (this.lang === 'en' ? 'ritu_en_medical' : undefined), pace: this.pace }),
      });
      const { audio } = await r.json();
      if (!r.ok) { this.sarvam = false; void this.refreshStatus(); } // stop asking Sarvam until the server says it works again
      return r.ok && audio ? (audio as string) : null;
    } catch {
      return null;
    }
  }

  /** All pieces are requested at once and played in order, so speech starts after the first (short) one. */
  private async speakWithSarvam(text: string, gen: number, begin: () => void): Promise<boolean> {
    const jobs = this.clips(text).map((c) => this.fetchClip(c));
    for (let i = 0; i < jobs.length; i++) {
      const clip = await jobs[i];
      if (gen !== this.speakGen) return true; // interrupted while waiting
      if (!clip) {
        if (i === 0) return false; // Sarvam failed outright: let the device voice take over
        continue;
      }
      const audio = new Audio(`data:audio/wav;base64,${clip}`);
      audio.volume = getVolume() * (this.ducked ? 0.25 : 1);
      this.audio = audio;
      begin();
      try { await this.play(audio); } catch (err) {
        // A phone that blocks sound outside a tap refuses the first clip (NotAllowedError):
        // let the device voice say it instead of staying silent. Later clips that fail are skipped.
        if (i === 0 && (err as Error).name === 'NotAllowedError') { this.audio = null; return false; }
      }
      if (gen !== this.speakGen) return true;
    }
    return true;
  }

  private speakWithDevice(text: string, begin: () => void): Promise<void> {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve();
      // Devanagari goes to a Hindi voice; Latin Hinglish goes to an Indian-English voice, which reads
      // romanized Hindi far better than a Hindi voice does.
      const hindi = /[ऀ-ॿ]/.test(text);
      const attempts: (SpeechSynthesisVoice | null)[] = candidateVoices(hindi ? ['hi'] : ['en-in', 'en-gb', 'en']).slice(0, 3);
      if (!attempts.length) attempts.push(null);

      const tryVoice = (i: number) => {
        const u = new SpeechSynthesisUtterance(text);
        this.utterance = u; // hold a reference: Chrome can drop an utterance that gets garbage collected
        u.lang = hindi ? 'hi-IN' : 'en-IN';
        u.voice = attempts[i];
        u.rate = 1.08;
        u.volume = getVolume();
        let started = false;
        const finish = () => {
          clearTimeout(startTimer);
          clearTimeout(endTimer);
          if (this.utterance === u) this.utterance = null; // released once it is done
          resolve();
        };
        // A voice that cannot reach its server fails silently, with no start event: try the next one.
        const startTimer = setTimeout(() => {
          if (started) return;
          clearTimeout(endTimer);
          u.onend = null;
          u.onerror = null;
          speechSynthesis.cancel();
          if (i + 1 < attempts.length) setTimeout(() => tryVoice(i + 1), 60);
          else resolve();
        }, START_TIMEOUT_MS);
        const endTimer = setTimeout(finish, 20000); // some browsers never fire onend
        u.onstart = () => { started = true; clearTimeout(startTimer); begin(); };
        u.onend = finish;
        u.onerror = finish;
        speechSynthesis.resume();
        speechSynthesis.speak(u);
      };
      speechSynthesis.cancel();
      setTimeout(() => tryVoice(0), 60); // Chrome can drop a speak() called right after cancel()
    });
  }

  private play(audio: HTMLAudioElement): Promise<void> {
    return new Promise((resolve, reject) => {
      audio.onended = () => resolve();
      audio.onerror = () => reject(new Error('audio failed'));
      audio.play().catch(reject);
    });
  }

  async playCue(id: CueId): Promise<void> {
    try {
      const cue = new Audio(`/cues/${id}.mp3`);
      cue.volume = getVolume();
      await this.play(cue);
    } catch {
      const n = /^count_(\d+)$/.exec(id);
      await this.say(n ? n[1] : (this.lang === 'en' ? CUE_TEXT_EN : CUE_TEXT)[id] ?? '');
    }
  }
}

export const voice = new VoiceImpl();
// Turning the volume up or down applies to a reply that is already playing, too.
onVolumeChange(() => { const a = (voice as unknown as { audio: HTMLAudioElement | null }).audio; if (a) a.volume = getVolume(); });
export { toCommand };
