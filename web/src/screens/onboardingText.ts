// How the setup card lays out one coach line. No imports, so it can be tested on its own.

/**
 * Split what the coach said into the parts the card shows differently:
 * ack = "Theek hai, 65 kilo." (small, above), ask = the question (the heading), hint = anything after it.
 * When the options are on screen as cards, the spoken list ("1: weight loss, yaani ...") is left out.
 */
export function splitQuestion(text: string, hasCards: boolean): { ack: string; ask: string; hint: string } {
  let t = text.trim();
  if (hasCards) t = t.replace(/\s*\b1\s*[:.)]\s[\s\S]*$/, '').trim();
  const parts = t.split(/(?<=[.!?।])\s+/).filter(Boolean);
  const first = parts.findIndex((p) => /[?？]\s*$/.test(p));
  if (first < 0) return { ack: '', ask: t, hint: '' };
  let last = first;
  parts.forEach((p, i) => { if (/[?？]\s*$/.test(p)) last = i; });
  return { ack: parts.slice(0, first).join(' '), ask: parts.slice(first, last + 1).join(' '), hint: parts.slice(last + 1).join(' ') };
}
