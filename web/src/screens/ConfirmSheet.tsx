import { useEffect, useRef } from 'react';
import { qtyWord, unitLabel } from '../diary/replies';
import { useConversation } from '../engine/conversation';
import { round1 } from '../ui/kit';

const MEAL_EN: Record<string, string> = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snacks: 'snacks' };

// A meal waits here until the user says "yes" (or taps), says "no", or corrects it.
export default function ConfirmSheet() {
  const { pending, confirmPending, cancelPending } = useConversation();
  const yes = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pending) return;
    yes.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelPending(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, cancelPending]);

  if (!pending) return null;
  const total = Math.round(pending.items.reduce((s, i) => s + (i.kcal ?? 0), 0));
  return (
    <div className="sheet-wrap">
      <section className="sheet" role="dialog" aria-modal="false" aria-labelledby="sheet-title">
        <div className="sheet-grip" aria-hidden="true" />
        <h2 id="sheet-title">Add to {MEAL_EN[pending.meal] ?? pending.meal}?</h2>
        <ul className="sheet-items">
          {pending.items.map((i, n) => (
            <li key={n}>
              <div>
                <b>{i.name}</b>
                <span>{qtyWord(i.qty ?? 1)} {unitLabel(i.qty ?? 1, i.unit ?? '')} · {Math.round(i.grams ?? 0)} g · <b className="m-p">P</b> {round1(i.protein ?? 0)} <b className="m-c">C</b> {round1(i.carbs ?? 0)} <b className="m-f">F</b> {round1(i.fat ?? 0)}</span>
              </div>
              <span className="num">{Math.round(i.kcal ?? 0)} kcal</span>
            </li>
          ))}
        </ul>
        <div className="sheet-total"><span>Total</span><b className="num">{total} kcal</b></div>
        <div className="sheet-actions">
          <button ref={yes} className="btn btn-primary btn-lg" onClick={() => void confirmPending()}>Yes, add it</button>
          <button className="btn btn-ghost btn-lg" onClick={cancelPending}>No</button>
        </div>
        <p className="sheet-hint">Or just say “yes”, or correct it: “no, one bowl of dal”.</p>
      </section>
    </div>
  );
}
