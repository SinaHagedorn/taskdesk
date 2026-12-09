// Side products as modules (Settings › Features): the Inbox, the personal assistant on the messengers and Taskdesk's own
// passwords. The Inbox and the assistant are off by default, so the core app (tasks, cards, Bots, phone) stays small for
// new people, and show by themselves once in use (the Inbox: at least one conversation or a connected channel; the
// assistant: a linked messenger or its chat). Passwords is on wherever the server has them: its first vault is made on
// its own page, so it cannot wait for one. Every way in (a link, the setup list, ⌘K, a key) turns its module on
// (`featureOfSection`), so a module that is off is never a dead end. The person's own switch wins either way (`features`
// in their settings).
// Developer is the same kind of switch for the coding parts (folders and branches on New task, the terminal, changes,
// places, model details): off for everyday use, on by itself once a task ran in a git folder (`gitSeen` in the settings),
// and the first-start question "How will you use Taskdesk?" sets it. Computer use is on until the person says no (the
// first-start question in the desktop app on a Mac, or this switch): only then does anything ask for its permissions.
export type Feature = 'developer' | 'inbox' | 'assistant' | 'passwords' | 'computerUse';
export type FeatureSettings = Partial<Record<Feature, boolean>>;
export type FeatureUse = Partial<Record<Feature, boolean>>;

export const FEATURES: { id: Feature; label: string; about: string }[] = [
  { id: 'developer', label: 'Developer', about: 'Folders and branches on New task, the terminal, code changes, places, the machine list and model details' },
  { id: 'inbox', label: 'Inbox', about: 'Mail and chats other people send you, sorted and drafted by agents (G M)' },
  { id: 'assistant', label: 'Personal assistant', about: 'Talk to your agent from WhatsApp, Telegram, Slack, Discord or email' },
  { id: 'passwords', label: 'Passwords', about: "Taskdesk's own vaults: logins, cards and passkeys for agents and your phone" },
  { id: 'computerUse', label: 'Computer use', about: 'Agents use apps on your computer in the background (Cua Driver); the computer asks for its permissions once' },
];

/** Computer use (Cua Driver on the person's computer) is on unless the person said no (the first-start question
 *  "Should agents use apps on this computer?", Settings › Features). Off: no Cua connector, no permission asks for it. */
export const computerUseOn = (set: FeatureSettings | undefined): boolean => set?.computerUse !== false;

/** The module a Settings section or page belongs to: opening it turns the module on. */
export function featureOfSection(id: string): Feature | null {
  if (id === 'passwords') return 'passwords';
  if (id === 'inbox') return 'inbox';
  if (['whatsapp', 'telegram', 'slack', 'discord', 'email'].includes(id)) return 'assistant';
  return null;
}

/** Shown: the person's own switch, else on while it is in use. */
export function featureOn(f: Feature, set: FeatureSettings | undefined, use: FeatureUse): boolean {
  const own = set?.[f];
  return typeof own === 'boolean' ? own : !!use[f];
}

/** Only known features with a boolean; anything else drops (back to automatic). */
export function featuresOf(v: unknown): FeatureSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: FeatureSettings = {};
  for (const { id } of FEATURES) if (typeof o[id] === 'boolean') out[id] = o[id] as boolean;
  return out;
}
