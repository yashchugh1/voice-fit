import { describe, expect, it } from 'vitest';
import { splitQuestion } from './onboardingText';

describe('setup card text', () => {
  it('shows only the question when the options are cards', () => {
    const t = 'Theek hai, 65 kilo. Aapka goal kya hai? 1: weight loss, yaani fat kam karna. 2: muscle gain, yaani muscle banana. 3: body recomposition, yaani fat kam aur muscle ek saath. 4: abhi ka weight maintain karna.';
    expect(splitQuestion(t, true)).toEqual({ ack: 'Theek hai, 65 kilo.', ask: 'Aapka goal kya hai?', hint: '' });
  });
  it('keeps two question sentences together', () => {
    const t = 'Theek hai, goal: weight loss. Aapka target weight kya hai? Ya main calculate karke bataun?';
    expect(splitQuestion(t, false)).toEqual({ ack: 'Theek hai, goal: weight loss.', ask: 'Aapka target weight kya hai? Ya main calculate karke bataun?', hint: '' });
  });
  it('puts an example after the question below it', () => {
    const t = 'Got it, 28. What is your height? For example 5 foot 8 inches, or 172 centimetres.';
    expect(splitQuestion(t, false)).toEqual({ ack: 'Got it, 28.', ask: 'What is your height?', hint: 'For example 5 foot 8 inches, or 172 centimetres.' });
  });
  it('a line with no question is the heading as it is', () => {
    expect(splitQuestion('One moment', false)).toEqual({ ack: '', ask: 'One moment', hint: '' });
  });
});
