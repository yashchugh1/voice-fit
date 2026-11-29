import { describe, expect, it } from 'vitest';
import { speakable } from './speakable';

describe('speakable', () => {
  it('says millilitre in full, never "milli" or "ml"', () => {
    expect(speakable('2000 मिली पानी जोड़ दिया।', 'hi')).toBe('2000 मिलीलीटर पानी जोड़ दिया।');
    expect(speakable('2000 मिलीलीटर पानी', 'hi')).toBe('2000 मिलीलीटर पानी');
    expect(speakable('500 ml paani add kar diya.', 'hi')).toBe('500 millilitre paani add kar diya.');
    expect(speakable('Added 250ml of water.')).toBe('Added two hundred fifty millilitre of water.');
  });
});
