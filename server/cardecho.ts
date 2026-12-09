// Codex (runner.ts handleCodexEvent) often goes on after ask_user or report_done and sends an agent message that only
// says the card again: the card's question, or the done summary in slightly other words. The chat shows the card
// already, so such an echo is left out. A message after a card that brings something new (the actual answer, a
// table) still shows: only an equal text, one inside the other at about the same length, or a short text whose words
// are nearly all the card's words counts as an echo.

const norm = (s: string) => s.toLowerCase().replace(/[`*_#>|~\[\]()"'“”‘’.,;:!?…\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = (s: string) => norm(s).split(' ').filter(Boolean);

/** The texts of the cards of this turn that a message could repeat: the question, the question with its context,
 *  the done summary. */
export function cardTexts(ask: { question: string; context?: string } | null, done: { summary: string } | null): string[] {
  const out: string[] = [];
  if (ask?.question) out.push(ask.question, ...(ask.context ? [`${ask.question}\n${ask.context}`, ask.context] : []));
  if (done?.summary) out.push(done.summary);
  return out;
}

/** True when the message only repeats one of the cards (equal, or a near-duplicate). */
export function echoesCard(message: string, cards: string[]): boolean {
  const m = norm(message);
  if (!m) return false;
  const mw = words(message);
  return cards.some((card) => {
    const c = norm(card);
    if (!c) return false;
    if (m === c) return true;
    // One inside the other, at about the same length (a message that adds a lot is new content).
    if (c.includes(m) || (m.includes(c) && m.length <= c.length * 1.25 + 20)) return true;
    // A short message (up to 60 words) whose words are nearly all the card's words, and not much longer than it.
    const cw = new Set(words(card));
    if (mw.length > 60 || mw.length > cw.size * 1.5 + 3) return false;
    const shared = mw.filter((w) => cw.has(w)).length;
    return shared / mw.length >= 0.8;
  });
}
