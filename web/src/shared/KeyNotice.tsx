import { useEffect, useState } from 'react';
import { api as diaryApi } from '../diary/api';

type Keys = { sarvam: boolean; llm: boolean };

// One status request per page load, shared by every place the notice shows.
let pending: Promise<Keys | null> | null = null;
const keyStatus = () => (pending ??= diaryApi.status().catch(() => null));

/** What a missing key means for the user, in one sentence, or null when both keys are set. */
export function keyNoticeText(k: Keys): string | null {
  if (!k.sarvam && !k.llm) {
    return "API keys are not set, so the app is using your browser's own voice for speaking and listening, and built-in rules instead of AI.";
  }
  if (!k.sarvam) return "The Sarvam key is not set, so the app is using your browser's own voice for speaking and listening.";
  if (!k.llm) return 'The AI key is not set, so the coach uses built-in rules instead of AI.';
  return null;
}

/** A small note shown when an API key is missing (the app still works, with the fallbacks it names). */
export default function KeyNotice({ className = '' }: { className?: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void keyStatus().then((k) => { if (live && k) setText(keyNoticeText(k)); });
    return () => { live = false; };
  }, []);
  if (!text) return null;
  return (
    <p className={`key-notice ${className}`} role="status">
      <span className="key-notice-dot" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}
