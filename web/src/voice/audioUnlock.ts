// Phones only let a page start sound or the mic's audio pipeline inside a tap. Setup and the coach open the
// mic after a question has been spoken, which is not a tap, so on iPhone the pipeline stayed suspended and
// nothing was heard. One AudioContext is created and started on the first tap anywhere, then shared.

let ctx: AudioContext | null = null;

type Ctor = typeof AudioContext;
const AudioCtx: Ctor | undefined =
  typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext);

/** The page's one AudioContext (made on first use). May still be suspended until the first tap. */
export function sharedAudioContext(): AudioContext {
  if (!AudioCtx) throw new Error('This browser has no Web Audio.');
  if (!ctx || ctx.state === 'closed') ctx = new AudioCtx();
  return ctx;
}

/** True once sound is allowed (the shared context is running). */
export function audioUnlocked(): boolean {
  return ctx?.state === 'running';
}

/** Start the shared context and the device voice. Must run inside a tap or key press to count on phones. */
export function unlockAudio(): void {
  try {
    const c = sharedAudioContext();
    void c.resume().catch(() => {});
    // iOS also wants something actually played inside the tap: one silent sample.
    const src = c.createBufferSource();
    src.buffer = c.createBuffer(1, 1, 22050);
    src.connect(c.destination);
    src.start(0);
  } catch { /* no Web Audio: nothing to unlock */ }
  try {
    // iOS speaks with the device voice only after a first speak() inside a tap; an empty, silent one is enough.
    if ('speechSynthesis' in window && !spoke) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
      spoke = true;
    }
  } catch { /* no device voice */ }
}
let spoke = false;

/** Why the mic cannot work on this page, or null. Phones allow it only on https:// (or localhost). */
export function micBlockedReason(): string | null {
  if (typeof window === 'undefined') return null;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'The microphone works only on a secure page. Open the app with an https:// link (or on localhost), or type below.';
  }
  return null;
}

// Every tap or key press until sound is allowed counts as the unlock.
if (typeof window !== 'undefined') {
  const onGesture = () => {
    unlockAudio();
    if (audioUnlocked()) for (const ev of EVENTS) window.removeEventListener(ev, onGesture, true);
  };
  const EVENTS = ['pointerdown', 'touchend', 'keydown'] as const;
  for (const ev of EVENTS) window.addEventListener(ev, onGesture, true);
}
