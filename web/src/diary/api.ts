export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

export interface Nutrients { kcal: number; carbs: number; fat: number; protein: number; sodium: number; sugar: number }
export interface Entry extends Nutrients { id: number; date: string; meal: Meal; foodId: string; name: string; nameHi?: string; qty: number; unit: string; grams: number; at?: string }
export interface Exercise {
  id: number; kind: 'cardio' | 'strength'; name: string;
  minutes?: number; kcal?: number; sets?: number; reps?: number; weight?: number | null; at?: string;
}
export interface ChatMessage { who: 'you' | 'coach'; text: string; at: string }
export interface ChatSummary { id: number; startedAt: string; count: number; title: string }
export interface Chat { id: number; startedAt: string; messages: ChatMessage[] }

export interface Diary {
  date: string;
  meals: Record<Meal, Entry[]>;
  totals: Nutrients;
  goals: Nutrients & { water: number };
  remaining: Nutrients;
  burned: number;
  water_ml: number;
  water: { id: number; ml: number }[];
  exercise: Exercise[];
}

export interface ParsedItem extends Partial<Nutrients> {
  raw: string; foodId: string | null; name?: string; nameHi?: string; qty?: number; unit?: string; grams?: number;
  confident: boolean; alternatives: { id: string; name: string; kcal?: number }[];
  /** False when the sentence did not say how much (the amount is a default). */
  hadAmount?: boolean;
}
export type Parsed =
  | { intent: 'log_food'; meal: Meal; items: ParsedItem[] }
  | { intent: 'log_water'; ml: number }
  | ({ intent: 'log_exercise' } & Omit<Exercise, 'id'>)
  | { intent: 'query_remaining' }
  | { intent: 'query_diary'; meal?: Meal }
  | { intent: 'end_chat' }
  | { intent: 'undo' }
  | { intent: 'chat'; reply: string; speak?: string; remember?: string }
  | { intent: 'unknown'; text: string };

export interface HistoryDay {
  date: string; kcal: number; protein: number; carbs: number; fat: number; water_ml: number; burned: number; workouts: number;
  goal_kcal: number; goal_protein: number; goal_water: number; logged: boolean;
}
export interface Food {
  id: string; name: string; nameHi?: string; aliases: string[]; servings: Record<string, number>;
  per100: Nutrients & { fibre?: number }; custom: boolean;
  /** Category slug (see foodCategories); custom foods have none. */
  category?: string;
  /** What it contains: dairy, egg, chicken (all meat), fish. */
  contains?: string[];
}
/** A food to add: nutrition is for ONE serving (e.g. 1 piece of 80 g). */
export interface FoodDef { name: string; aliases?: string; unit: string; grams: number; kcal: number; protein: number; carbs: number; fat: number }
export interface FoodEstimate extends Omit<FoodDef, "aliases"> { aliases?: string[]; note?: string }
export const FOOD_UNITS = ['piece', 'katori', 'glass', 'cup', 'plate', 'tbsp', 'tsp', 'scoop', 'handful', 'bottle'];

export interface History { goals: Nutrients & { water: number }; days: HistoryDay[]; weights: { date: string; kg: number; demo?: boolean }[] }

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? r.statusText);
  return body as T;
}
const post = <T>(path: string, body: unknown) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => json<T>(r));

export const api = {
  status: () => fetch('/api/diary/status').then((r) => json<{ sarvam: boolean; llm: boolean }>(r)),
  voices: () => fetch('/api/diary/voices').then((r) => json<{ voices: { id: string; label: string; description: string }[]; default: string }>(r)),
  notes: () => fetch('/api/diary/notes').then((r) => json<{ notes: string[] }>(r)),
  removeNote: (i: number) => fetch(`/api/diary/notes/${i}`, { method: 'DELETE' }).then((r) => json<{ notes: string[] }>(r)),
  chats: () => fetch('/api/diary/chats').then((r) => json<{ current: number; chats: ChatSummary[] }>(r)),
  newChat: () => post<{ id: number }>('/api/diary/chats', {}),
  chat: (id: number) => fetch(`/api/diary/chats/${id}`).then((r) => json<Chat>(r)),
  deleteChat: (id: number) => fetch(`/api/diary/chats/${id}`, { method: 'DELETE' }).then((r) => json<{ chats: ChatSummary[] }>(r)),
  addMessage: (id: number, who: 'you' | 'coach', text: string) => post<{ ok: true }>(`/api/diary/chats/${id}/messages`, { who, text }),
  diary: (date: string) => fetch(`/api/diary/diary?date=${date}`).then((r) => json<Diary>(r)),
  parse: (
    text: string,
    pending: { meal: Meal; items: ParsedItem[] } | null = null,
    extra: { history?: { who: 'you' | 'coach'; text: string }[]; date?: string; chatId?: number; lang?: 'en' | 'hi'; rulesOnly?: boolean } = {},
  ) => post<Parsed>('/api/diary/parse', { text, hour: new Date().getHours(), pending, ...extra }),
  commit: (date: string, parsed: Parsed) => post<Diary>('/api/diary/commit', { date, parsed }),
  addWater: (date: string, ml: number) => post<Diary>('/api/diary/diary/water', { date, ml }),
  setGoals: (goals: Partial<Nutrients & { water: number }>) =>
    fetch('/api/diary/goals', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(goals) }).then((r) => json<Nutrients & { water: number }>(r)),
  foodCategories: () => fetch('/api/diary/foods/categories').then((r) => json<Record<string, string>>(r)),
  foods: () => fetch('/api/diary/foods?all=1').then((r) => json<Food[]>(r)),
  addFood: (def: Omit<FoodDef, 'aliases'> & { aliases?: string | string[] }) => post<Food>('/api/diary/foods', def),
  removeFood: (id: string) => fetch(`/api/diary/foods/${encodeURIComponent(id)}`, { method: 'DELETE' }).then((r) => json<{ ok: true }>(r)),
  /** The AI's estimate of one serving of a food that is not in the list. Nothing is saved. */
  estimateFood: (name: string, said = '') => post<FoodEstimate>('/api/diary/foods/estimate', { name, said }),
  history: (days = 90) => fetch(`/api/diary/history?days=${days}`).then((r) => json<History>(r)),
  addWeight: (date: string, kg: number) => post<{ weight: { date: string; kg: number } }>('/api/diary/weight', { date, kg }),
  /** Testing: empty one day. */
  clearDay: (date: string) => fetch(`/api/diary/day/${date}`, { method: 'DELETE' }).then((r) => json<Diary>(r)),
  remove: (id: number) => fetch(`/api/diary/entry/${id}`, { method: 'DELETE' }).then((r) => json<Diary>(r)),
};
