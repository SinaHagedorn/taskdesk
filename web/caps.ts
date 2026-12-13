// What this Taskdesk has set up (server/caps.ts, from /api/setup) plus what only the client knows (the Mac app,
// its updater). One rule for the `?` help, the ⌘K palette, the keys and the Settings list: a feature shows only
// when its prerequisite is here. Until /api/setup answers, and against an older server without `caps`, everything
// shows as before. App sets it once; components read it while they render (like mode.ts).

/** The server's part (server/caps.ts UiCaps). */
export type ServerCaps = {
  multiplayer: boolean;
  admin: boolean;
  serverLinked: boolean;
  mobile: boolean;
  push: boolean;
  dictation: boolean;
  /** The person's voice input switch (Settings › Behavior). An older server has none: on. */
  voice: boolean;
  logins: boolean;
  vault: boolean;
  awakeReady: boolean;
  incognito: boolean;
  /** Bots for this person (feature flag, server/bots.ts botsOn). An older server has none. */
  bots: boolean;
  /** The Taskdesk network is set up on the server (Settings › Devices › Taskdesk network). An older server: none. */
  mesh?: boolean;
};

export type Caps = ServerCaps & {
  /** Server mode (TASKDESK_MODE=server). */
  server: boolean;
  /** The Mac app (Electron). */
  electron: boolean;
  /** The Mac app's Update Now, or a new version is waiting. */
  updater: boolean;
};

const ALL: ServerCaps = {
  multiplayer: false,
  admin: true,
  serverLinked: true,
  mobile: true,
  push: true,
  dictation: true,
  voice: true,
  logins: true,
  vault: true,
  awakeReady: true,
  incognito: false,
  bots: false,
};

/** The server's caps merged over "everything as before" (a field an older server leaves out stays on). */
export function serverCaps(c: Partial<ServerCaps> | null | undefined): ServerCaps {
  return { ...ALL, ...(c ?? {}) };
}

let current: ServerCaps = ALL;
export function setCaps(c: Partial<ServerCaps> | null | undefined) {
  current = serverCaps(c);
}
export const getCaps = () => current;

/** Things the UI offers only with their prerequisite. */
export type Feature =
  | 'awake' // ⇧W keep awake: the computer
  | 'mac' // ⇧D your computer: a server
  | 'private' // ⌥⌘P private sessions: the desktop app showing a server
  | 'iphone' // ⇧I Connect phone: the phone listener, the linked server, or the Taskdesk network
  | 'browser' // ⇧B server browser, or the Taskdesk Chrome of a Mac linked to a server
  | 'voice' // ⌃⌥R voice messages: transcription is set up
  | 'update' // ⇧U update now
  | 'incognito' // ⇧⌘U incognito tasks
  | 'logins' // ⇧L connector logins: multiplayer
  | 'passwords' // Settings › Passwords (N, I): a server
  | 'memory' // ⇧J Memory: on a phone, where desktop ⇧J opens the to-dos
  | 'mesh'; // Settings › Places › Taskdesk network (C, P): the server runs it

export function has(f: Feature, c: Caps): boolean {
  switch (f) {
    case 'awake':
      return !c.server;
    case 'mac':
      return c.server;
    case 'private':
      return c.electron && c.server;
    case 'iphone':
      return c.mobile || c.mesh === true;
    case 'browser':
      return c.server || c.serverLinked;
    case 'voice':
      return c.dictation && c.voice !== false;
    case 'update':
      return c.updater;
    case 'incognito':
      return c.incognito;
    case 'logins':
      return c.multiplayer;
    case 'passwords':
      return c.server;
    case 'memory':
      return c.mobile || c.mesh === true;
    case 'mesh':
      return c.mesh === true;
  }
}

/** The feature a `?` help row belongs to (its key column), or null for rows that always show. */
const HELP_KEYS: Record<string, Feature> = {
  '⇧W': 'awake',
  '⇧D': 'mac',
  '⇧D, C': 'mac',
  '⇧D, A': 'mac',
  '⇧D, U': 'mac',
  '⌥⌘P': 'private',
  '⇧I': 'iphone',
  '⇧B': 'browser',
  '⇧V': 'browser',
  '⌃⌥R': 'voice',
  '⌃⌥T': 'voice',
  '⌃⌥X': 'voice',
  '⇧U': 'update',
  '⇧J  (Memory, on a phone)': 'memory',
  'N  (Passwords)': 'passwords',
  'I  (Passwords)': 'passwords',
  'R  (Passwords, a vault open)': 'passwords',
  'C  (Taskdesk network)': 'mesh',
  'P  (Taskdesk network)': 'mesh',
};

/** Whether a `?` help row shows (by its key column). */
export const helpRowShown = (key: string, c: Caps): boolean => {
  const f = HELP_KEYS[key];
  return !f || has(f, c);
};
