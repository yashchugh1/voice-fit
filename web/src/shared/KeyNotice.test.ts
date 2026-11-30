import { describe, expect, it } from 'vitest';
import { keyNoticeText } from './KeyNotice';

describe('keyNoticeText', () => {
  it('names both fallbacks when no keys are set (the judges’ Docker build)', () => {
    const t = keyNoticeText({ sarvam: false, llm: false });
    expect(t).toMatch(/API keys are not set/);
    expect(t).toMatch(/browser's own voice for speaking and listening/);
    expect(t).toMatch(/built-in rules/);
  });
  it('names only the missing key', () => {
    expect(keyNoticeText({ sarvam: false, llm: true })).toMatch(/^The Sarvam key is not set/);
    expect(keyNoticeText({ sarvam: true, llm: false })).toMatch(/^The AI key is not set/);
  });
  it('says nothing when both keys work', () => {
    expect(keyNoticeText({ sarvam: true, llm: true })).toBeNull();
  });
});
