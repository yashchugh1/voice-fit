import { describe, expect, it } from 'vitest';
import { isEcho, LiveMic, rms, toWav16k, Vad } from './live';

const QUIET = 0.003;
const TALK = 0.08;

function feedAll(v: Vad, levels: number[], speaking = false) {
  return levels.map((l) => v.feed(l, speaking)).filter(Boolean);
}

describe('Vad', () => {
  it('finds the start and end of a sentence', () => {
    const v = new Vad();
    const evs = feedAll(v, [...Array(20).fill(QUIET), ...Array(20).fill(TALK), ...Array(25).fill(QUIET)]);
    expect(evs).toEqual(['start', 'end']);
  });

  it('a short pause between words does not end the sentence', () => {
    const v = new Vad();
    const evs = feedAll(v, [...Array(10).fill(TALK), ...Array(8).fill(QUIET), ...Array(10).fill(TALK), ...Array(25).fill(QUIET)]);
    expect(evs).toEqual(['start', 'end']);
  });

  it('drops a click or a cough', () => {
    const v = new Vad();
    const evs = feedAll(v, [...Array(10).fill(QUIET), TALK, TALK, TALK, ...Array(25).fill(QUIET)]);
    expect(evs).toEqual(['start', 'drop']);
  });

  it('needs a louder voice while the coach is talking (its echo is not the user)', () => {
    const echo = 0.04;
    expect(feedAll(new Vad(), Array(20).fill(echo), true)).toEqual([]);
    expect(feedAll(new Vad(), Array(20).fill(echo), false)).toEqual(['start']);
    expect(feedAll(new Vad(), Array(20).fill(0.12), true)).toEqual(['start']);
  });

  it('learns a noisy room and ignores its hum', () => {
    const v = new Vad();
    feedAll(v, Array(200).fill(0.012)); // fan noise, under the minimum
    expect(v.floor).toBeGreaterThan(0.01);
    expect(feedAll(v, Array(20).fill(0.025))).toEqual([]); // not 3x the room
  });
});

describe('LiveMic', () => {
  it('keeps the words said just before speech was detected', () => {
    const got: ArrayBuffer[] = [];
    const mic = new LiveMic({ coachSpeaking: () => false, onSpeechStart: () => {}, onSpeechDropped: () => {}, onUtterance: (w) => got.push(w) });
    const frame = (level: number) => new Float32Array(2048).fill(level);
    const feed = (level: number, n: number) => { for (let i = 0; i < n; i++) (mic as unknown as { frame(f: Float32Array, r: number): void }).frame(frame(level), 48000); };
    feed(QUIET, 30);
    feed(TALK, 20);
    feed(QUIET, 25);
    expect(got).toHaveLength(1);
    const samples16k = (got[0].byteLength - 44) / 2;
    const frames = samples16k / (2048 / 3);
    // 20 talking + 20 trailing quiet + pre-roll (16) - the frames that were counted toward the start.
    expect(frames).toBeGreaterThanOrEqual(20 + 16);
  });
});

describe('helpers', () => {
  it('rms of a constant signal is its level', () => {
    expect(rms(new Float32Array(100).fill(0.5))).toBeCloseTo(0.5);
  });

  it('writes a 16 kHz WAV', () => {
    const wav = toWav16k([new Float32Array(48000)], 48000);
    const d = new DataView(wav);
    expect(String.fromCharCode(d.getUint8(0), d.getUint8(1), d.getUint8(2), d.getUint8(3))).toBe('RIFF');
    expect(d.getUint32(24, true)).toBe(16000);
    expect(wav.byteLength).toBe(44 + 16000 * 2);
  });

  it('spots the coach hearing itself', () => {
    const said = 'Got it, 170 centimetres. What is your current weight?';
    expect(isEcho('what is your current weight', said)).toBe(true);
    expect(isEcho('my weight is 82 kilos', said)).toBe(false);
    expect(isEcho('I had two rotis and dal', '')).toBe(false);
  });
});
