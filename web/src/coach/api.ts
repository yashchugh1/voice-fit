// Client for the AI coach service (Python): safety check, coach answers, onboarding and targets.
import type { Targets } from '../shared/profile';

export interface CoachMeal {
  id: string;
  time: string;
  meal_type: string;
  items: { food_id?: string; name: string; qty: number; unit: string; kcal: number; protein: number; carbs: number; fat: number }[];
}

export interface CoachReply {
  intent: string;
  text: string;
  speak: string;
  lang: 'hi' | 'en';
  guardrail: string | null;
  source: 'guardrail' | 'ai' | 'rules';
}

export interface GuardResult { blocked: boolean; category?: string; text?: string; speak?: string }

export interface OnboardReply {
  step: string;
  text: string;
  speak: string;
  lang: 'hi' | 'en';
  profile: Record<string, number | string>;
  done: boolean;
  targets?: Targets;
  guardrail?: string;
  /** Fixed lines the voice will say during setup, to load ahead of time. */
  prefetch?: string[];
}

async function post<T>(path: string, body: unknown, timeoutMs = 25000): Promise<T> {
  const r = await fetch(`/api/coach/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`coach ${path}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export const coachApi = {
  health: () => fetch('/api/coach/health').then((r) => r.json() as Promise<{ llm: boolean; model: string | null }>),
  guard: (message: string, lang: string) => post<GuardResult>('guard', { message, lang }, 4000),
  chat: (body: {
    message: string; lang: string; profile: Record<string, unknown>; meals: CoachMeal[];
    now: string; history: { role: 'user' | 'assistant'; text: string }[]; burned: number;
    water_ml?: number; water_goal_ml?: number;
    days?: Record<string, unknown>[]; weights?: { date: string; kg: number }[];
  }) => post<CoachReply>('chat', body),
  onboard: (step: string | null, answer: string, profile: Record<string, number | string>, lang: string) =>
    post<OnboardReply>('onboard', { step, answer, profile, lang }),
  targets: (profile: Record<string, unknown>) =>
    post<Targets | { complete: false; missing: string[] }>('targets', profile),
};

/** Local time as ISO 8601 with the offset (the coach reasons about "how long since lunch"). */
export function localISO(d = new Date()): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}
