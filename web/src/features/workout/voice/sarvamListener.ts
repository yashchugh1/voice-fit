import { downsample, encodeWav, rms, Vad } from './vad';
import { isCoachSpeaking } from './speaker';
import { stripEcho } from './echo';
import { FailureCounter } from './failures';
import type { ListenerStatus } from './listener';
import { sharedAudioContext } from '../../../voice/audioUnlock';

// Listening through Sarvam (better Hinglish; also works in Safari and Firefox,
// which lack Chrome's speech recognition). The mic audio stays in the browser
// until a phrase ends; only that phrase is sent, as a short WAV, to /api/workout/stt.

const TARGET_RATE = 16000;
const PRE_ROLL_MS = 400; // keep audio from just before speech starts, so "agla" is not clipped

export class SarvamListener {
  private ctx: AudioContext | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private vad = new Vad();
  private preRoll: Float32Array[] = [];
  private phrase: Float32Array[] = [];
  private failures = new FailureCounter(2);
  /** Bumped by stop(); a start() still waiting for mic permission sees it and backs out. */
  private gen = 0;
  private starting = false;
  private stopped = false;

  constructor(
    private onAlternatives: (alts: string[], raw: string) => void,
    private onStatus: (s: ListenerStatus, detail?: string) => void,
    /** Called after repeated failures, so the app can switch to the browser's speech recognition. */
    private onGiveUp?: () => void,
  ) {}

  async start(): Promise<void> {
    if (this.ctx || this.starting) return;
    this.starting = true;
    this.stopped = false;
    // The page's shared context, started by a tap (see audioUnlock). Taken before waiting for the mic:
    // on phones a context made after that wait stays suspended and hears nothing.
    const ctx = sharedAudioContext();
    void ctx.resume().catch(() => {});
    const gen = this.gen;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      this.starting = false;
      if (gen === this.gen) this.onStatus('blocked');
      return;
    }
    this.starting = false;
    if (gen !== this.gen) {
      // stop() was called while the permission prompt was open: release the mic at once.
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    this.ctx = ctx;
    void ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor is old but supported everywhere and enough for short phrases.
    const node = ctx.createScriptProcessor(2048, 1, 1);
    this.node = node;
    const blockMs = (2048 / ctx.sampleRate) * 1000;
    const preRollBlocks = Math.ceil(PRE_ROLL_MS / blockMs);

    node.onaudioprocess = (e) => {
      const block = new Float32Array(e.inputBuffer.getChannelData(0));
      // Ignore the coach's own voice coming back through the speakers.
      const level = isCoachSpeaking() ? 0 : rms(block);
      const ev = this.vad.update(level, blockMs);
      if (this.vad.speaking || ev === 'end') this.phrase.push(block);
      else {
        this.preRoll.push(block);
        if (this.preRoll.length > preRollBlocks) this.preRoll.shift();
      }
      if (ev === 'start') {
        this.phrase = [...this.preRoll, ...this.phrase];
        this.preRoll = [];
      } else if (ev === 'end') {
        const chunks = this.phrase;
        this.phrase = [];
        void this.send(chunks, ctx.sampleRate);
      }
    };
    this.src = src;
    src.connect(node);
    node.connect(ctx.destination); // needed for onaudioprocess to fire; output is silent
    this.onStatus('listening');
  }

  private async send(chunks: Float32Array[], rate: number): Promise<void> {
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
      all.set(c, o);
      o += c.length;
    }
    const wav = encodeWav(downsample(all, rate, TARGET_RATE), TARGET_RATE);
    try {
      const r = await fetch('/api/workout/stt', {
        method: 'POST',
        headers: { 'content-type': 'audio/wav' },
        body: wav,
        signal: AbortSignal.timeout(15000),
      });
      if (this.stopped) return;
      if (!r.ok) {
        this.onStatus('error', `stt ${r.status}`);
        if (this.failures.fail()) this.onGiveUp?.();
        return;
      }
      this.failures.ok();
      const { text } = (await r.json()) as { text?: string };
      if (this.stopped) return; // a phrase that was in flight when we stopped
      const clean = text ? stripEcho(text) : '';
      if (clean) this.onAlternatives([clean], text!.trim());
      this.onStatus('listening');
    } catch {
      if (this.stopped) return;
      this.onStatus('error', 'network');
      if (this.failures.fail()) this.onGiveUp?.();
    }
  }

  stop(): void {
    this.gen++;
    this.stopped = true;
    this.starting = false;
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.node = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.src?.disconnect();
    this.src = null;
    this.ctx = null; // the shared context stays open, so the mic can restart without another tap
    this.vad.reset();
    this.preRoll = [];
    this.phrase = [];
    this.onStatus('off');
  }
}
