import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TRAINER_VOICE, getTrainerVoice, setTrainerVoice } from './trainerVoice';

describe('trainer voice', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  it('defaults to Kabir and remembers a change', () => {
    expect(DEFAULT_TRAINER_VOICE).toBe('kabir_hi_conversational');
    expect(getTrainerVoice()).toBe(DEFAULT_TRAINER_VOICE);
    setTrainerVoice('aayan_hi_conversational');
    expect(getTrainerVoice()).toBe('aayan_hi_conversational');
  });
});
