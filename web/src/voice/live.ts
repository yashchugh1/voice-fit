// Always-on listening for Sarvam speech-to-text.
//
// The microphone stays open and every audio frame goes into a short rolling buffer. A small voice
// detector watches the level; when speech starts we keep the last ~0.7 s from before that moment
// (so the first word, "5 foot...", is never cut off) and record until the user pauses. The clip is
// turned into a 16 kHz WAV for Sarvam right here, with no re-decoding.
//
// The detector also runs while the coach is talking, with a higher bar (its own voice leaks into
// the mic a little even with echo cancellation). That is what lets the user talk over the coach.

import { sharedAudioContext } from './audioUnlock';

export interface VadOptions {
  minLevel: number; // RMS a frame needs to count as voice when the coach is quiet
  minLevelWhileSpeaking: number; // same, while the coach is talking (echo leaks in)
  floorRatio: number; // ... and it must be this many times the background noise
  startFrames: number; // voiced frames out of the last `startWindow` to call it speech
  startWindow: number;
  endSilenceFrames: number; // this many quiet frames in a row ends the utterance
  minVoicedFrames: number; // shorter than this is a click or a cough: dropped
  maxFrames: number; // hard stop for one utterance
}

// Frames are ~43 ms (2048 samples at 48 kHz).
export const VAD_DEFAULTS: VadOptions = {
  minLevel: 0.018,
  minLevelWhileSpeaking: 0.06,
  floorRatio: 3,
  startFrames: 3,
  startWindow: 5,
  endSilenceFrames: 19, // ~0.8 s
  minVoicedFrames: 5, // ~0.2 s
  maxFrames: 350, // ~15 s
};

export type VadEvent = 'start' | 'end' | 'drop' | null;

/** Frame-by-frame speech detector. Pure: feed it levels, it says when speech starts and ends. */
export class Vad {
  private recent: boolean[] = [];
  private inSpeech = false;
  private silent = 0;
  private voiced = 0;
  private frames = 0;
  floor = 0.005; // background noise level, learned while nobody talks

  constructor(private o: VadOptions = VAD_DEFAULTS) {}

  get active() { return this.inSpeech; }

  feed(rms: number, coachSpeaking: boolean): VadEvent {
    const min = coachSpeaking ? this.o.minLevelWhileSpeaking : this.o.minLevel;
    const voice = rms > Math.max(min, this.floor * this.o.floorRatio);
    if (!this.inSpeech) {
      if (!voice) this.floor = Math.min(0.05, this.floor * 0.98 + rms * 0.02);
      this.recent.push(voice);
      if (this.recent.length > this.o.startWindow) this.recent.shift();
      if (this.recent.filter(Boolean).length >= this.o.startFrames) {
        this.inSpeech = true;
        this.voiced = this.recent.filter(Boolean).length;
        this.frames = this.recent.length;
        this.silent = 0;
        this.recent = [];
        return 'start';
      }
      return null;
    }
    this.frames++;
    if (voice) { this.voiced++; this.silent = 0; } else this.silent++;
    if (this.silent >= this.o.endSilenceFrames || this.frames >= this.o.maxFrames) {
      this.inSpeech = false;
      return this.voiced >= this.o.minVoicedFrames ? 'end' : 'drop';
    }
    return null;
  }

  reset() { this.inSpeech = false; this.recent = []; this.silent = 0; this.voiced = 0; this.frames = 0; }
}

export function rms(frame: Float32Array): number {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / (frame.length || 1));
}

/** Join frames, resample to 16 kHz mono and wrap as a WAV file. */
export function toWav16k(frames: Float32Array[], sampleRate: number): ArrayBuffer {
  const total = frames.reduce((n, f) => n + f.length, 0);
  const joined = new Float32Array(total);
  let o = 0;
  for (const f of frames) { joined.set(f, o); o += f.length; }
  const rate = 16000;
  const step = sampleRate / rate;
  const n = Math.floor(total / step);
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const tag = (at: number, t: string) => [...t].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  tag(36, 'data'); out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // Average the source samples that fall in this output sample (a simple low-pass before downsampling).
    const a = Math.floor(i * step);
    const b = Math.max(a + 1, Math.floor((i + 1) * step));
    let s = 0;
    for (let j = a; j < b && j < total; j++) s += joined[j];
    const v = s / (b - a);
    out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true);
  }
  return out.buffer;
}

const words = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1);

/** True when what the mic heard is mostly the coach's own words (its voice leaking back in). */
export function isEcho(heard: string, spoken: string): boolean {
  const h = words(heard);
  if (!h.length || !spoken) return false;
  const said = new Set(words(spoken));
  const hits = h.filter((w) => said.has(w)).length;
  return hits / h.length >= 0.6;
}

export interface LiveMicHandlers {
  coachSpeaking: () => boolean;
  onSpeechStart: () => void;
  onUtterance: (wav: ArrayBuffer) => void;
  onSpeechDropped: () => void;
}

const PRE_ROLL_FRAMES = 16; // ~0.7 s kept from before speech was detected

/** The open microphone, the rolling buffer and the detector. */
export class LiveMic {
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private mute: GainNode | null = null;
  private ring: Float32Array[] = [];
  private clip: Float32Array[] = [];
  private vad = new Vad();

  constructor(private h: LiveMicHandlers) {}

  get running() { return Boolean(this.stream?.active); }
  /** The user is in the middle of saying something. */
  get hearing() { return this.vad.active; }

  async start(): Promise<void> {
    // The page's shared context, started by the first tap (see audioUnlock). Taken before the await below:
    // on phones, a context made after waiting for mic permission stays suspended and hears nothing.
    const ctx = sharedAudioContext();
    void ctx.resume().catch(() => {});
    if (this.running) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });

    // Never wait on resume(): without a tap it can stay pending forever. The next tap anywhere starts it.
    void ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(this.stream);
    const node = ctx.createScriptProcessor(2048, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0; // the node only runs when connected to the output; send it silence
    src.connect(node); node.connect(mute); mute.connect(ctx.destination);
    node.onaudioprocess = (e) => this.frame(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate);
    this.node = node; this.src = src; this.mute = mute;
    this.vad.reset();
  }

  stop() {
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.src?.disconnect();
    this.mute?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    // The shared context stays open: closing it would need another tap before the mic could work again.
    this.node = null; this.src = null; this.mute = null; this.stream = null;
    this.ring = []; this.clip = [];
    this.vad.reset();
  }

  private frame(f: Float32Array, rate: number) {
    const ev = this.vad.feed(rms(f), this.h.coachSpeaking());
    if (this.vad.active || ev === 'end' || ev === 'drop') this.clip.push(f);
    if (ev === 'start') {
      this.clip = [...this.ring, f];
      this.ring = [];
      this.h.onSpeechStart();
      return;
    }
    if (ev === 'end') { const c = this.clip; this.clip = []; this.h.onUtterance(toWav16k(c, rate)); }
    if (ev === 'drop') { this.clip = []; this.h.onSpeechDropped(); }
    if (!this.vad.active) {
      this.ring.push(f);
      if (this.ring.length > PRE_ROLL_FRAMES) this.ring.shift();
    }
  }
}
