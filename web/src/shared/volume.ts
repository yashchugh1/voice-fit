// One volume for every voice in the app (coach replies, onboarding, workout cues). Starts on the low
// side: the coach talks a lot, and a phone at full volume in a quiet room is jarring.
import { useSyncExternalStore } from 'react';

const KEY = 'bolofit.volume';
export const VOLUME_STEPS = 10;      // 0 (mute) .. 10 (full)
export const DEFAULT_LEVEL = 4;      // 40 %

const listeners = new Set<() => void>();

function read(): number {
  try {
    const raw = localStorage.getItem(KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= VOLUME_STEPS ? n : DEFAULT_LEVEL;
  } catch {
    return DEFAULT_LEVEL;
  }
}

let level = read();

/** 0..10 */
export const getVolumeLevel = () => level;

/** 0..1, for HTMLAudioElement.volume and SpeechSynthesisUtterance.volume */
export const getVolume = () => level / VOLUME_STEPS;

export function setVolumeLevel(n: number) {
  level = Math.max(0, Math.min(VOLUME_STEPS, Math.round(n)));
  try { localStorage.setItem(KEY, String(level)); } catch { /* storage blocked: lasts until reload */ }
  listeners.forEach((l) => l());
}

export function onVolumeChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useVolumeLevel(): number {
  return useSyncExternalStore(onVolumeChange, getVolumeLevel);
}
