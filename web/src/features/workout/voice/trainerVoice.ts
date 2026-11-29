// The workout trainer's own Sarvam voice, separate from the app voice (Profile has a picker for each).
// Used only for Hinglish workouts; English workouts keep the voice they always had.

export const TRAINER_VOICE_KEY = 'bolo.trainerVoice';
export const DEFAULT_TRAINER_VOICE = 'kabir_hi_conversational';

export function getTrainerVoice(): string {
  try {
    return localStorage.getItem(TRAINER_VOICE_KEY) || DEFAULT_TRAINER_VOICE;
  } catch {
    return DEFAULT_TRAINER_VOICE;
  }
}

export function setTrainerVoice(id: string): void {
  try { localStorage.setItem(TRAINER_VOICE_KEY, id); } catch { /* storage blocked: lasts until reload */ }
}
