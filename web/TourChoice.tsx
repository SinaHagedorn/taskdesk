// The welcome tour's choice card: a big radio with a title, a short text and its key. Every choice of the tour uses
// this one part (where agents live, how to set up the server, the provider, computer use), so it is the only place
// that draws the card.
import type { ReactNode } from 'react';

export function TourChoice({ on, k, title, children, onPick, className = '', icon, badge, disabled }: { on: boolean; k?: string; title: string; children?: ReactNode; onPick: () => void; className?: string; icon?: ReactNode; badge?: ReactNode; disabled?: boolean }) {
  return (
    // design-lint: allow the tour's one choice card (a radio with a title and a text), shared by every tour choice
    <button type="button" role="radio" aria-checked={on} aria-disabled={disabled || undefined} className={`tour-use ${on ? 'on' : ''} ${disabled ? 'off' : ''} ${className}`} onClick={onPick} title={k ? `${title} (${k})` : title}>
      {icon && <span className="tour-use-icon">{icon}</span>}
      {k && <kbd>{k}</kbd>}
      <b>
        {title}
        {badge}
      </b>
      {children && <span>{children}</span>}
    </button>
  );
}
