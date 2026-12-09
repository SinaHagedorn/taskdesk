// The first-start tour survives a restart of the app: macOS quits and reopens the Mac app after some permissions
// (Accessibility, Input Monitoring, Screen Recording), right in the middle of the "Allow Taskdesk" screen. The screen
// the tour is on is kept in local storage, so the reopened app goes on there instead of asking the name and the model again.
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

export const TOUR_SCREEN_KEY = 'tour:screen';

/**
 * The screen to start on: the saved one when it is one of this tour's screens, else the first. `opening`: screens only
 * a fresh start shows (the desktop app's "Where should your agents run?"): someone who was in the tour before (a
 * saved screen an older tour had, like hello, use or github) goes on past them, at the server's current step.
 */
export function resumeScreen<S extends string>(screens: readonly S[], store?: Store | null, opening: readonly S[] = []): S {
  try {
    const saved = store?.getItem(TOUR_SCREEN_KEY);
    if (saved && (screens as readonly string[]).includes(saved)) return saved as S;
    if (saved) return screens.find((x) => !opening.includes(x)) ?? screens[0];
  } catch {
    /* no storage: start at the beginning */
  }
  return screens[0];
}

export function keepScreen(screen: string, store?: Store | null) {
  try {
    store?.setItem(TOUR_SCREEN_KEY, screen);
  } catch {
    /* ignore */
  }
}

export function forgetScreen(store?: Store | null) {
  try {
    store?.removeItem(TOUR_SCREEN_KEY);
  } catch {
    /* ignore */
  }
}
