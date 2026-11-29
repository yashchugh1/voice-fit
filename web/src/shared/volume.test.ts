import { describe, expect, it } from 'vitest';
import { DEFAULT_LEVEL, getVolume, getVolumeLevel, onVolumeChange, setVolumeLevel } from './volume';

describe('volume', () => {
  it('starts on the low side', () => {
    expect(getVolumeLevel()).toBe(DEFAULT_LEVEL);
    expect(getVolume()).toBe(0.4);
  });
  it('stays between mute and full, and tells listeners', () => {
    let calls = 0;
    const off = onVolumeChange(() => calls++);
    setVolumeLevel(15);
    expect(getVolume()).toBe(1);
    setVolumeLevel(-3);
    expect(getVolume()).toBe(0);
    off();
    setVolumeLevel(5);
    expect(calls).toBe(2);
  });
});
