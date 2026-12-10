// The desktop app's windows that are open right now (their live socket, /ws): a call that only the desktop app can do
// (Create my server, POST /api/setup/create-server) checks here first and says so plainly when none is open.
import { isDesktopAgent } from './setupitems.ts';

const open = new Map<object, string | null>();

/** index.ts, for every app window socket: kept only when its User-Agent is the desktop app's. */
export function noteWindow(socket: object, person: string | null, ua: string | undefined) {
  if (isDesktopAgent(ua)) open.set(socket, person);
}

export function dropWindow(socket: object) {
  open.delete(socket);
}

/** A desktop app window of this person is open (single-user: any). */
export function desktopOpen(person: string | null): boolean {
  for (const p of open.values()) if (person === null || p === null || p === person) return true;
  return false;
}

/** What the setup agent may preset: a provider "Create my server" knows and a size tier. Checked again in the app (electron/createflow.cjs presetOf;
 *  desktopwindows.test.ts keeps the provider list in step with electron/cloudcreate.cjs). */
export const CREATE_PROVIDERS = ['hetzner', 'digitalocean', 'vultr', 'linode', 'hostinger'] as const;
export const CREATE_SIZES = ['small', 'rec', 'team'] as const;
export function createServerPreset(body: Record<string, unknown>): { provider?: string; size?: string } {
  const out: { provider?: string; size?: string } = {};
  if (typeof body.provider === 'string' && (CREATE_PROVIDERS as readonly string[]).includes(body.provider)) out.provider = body.provider;
  if (typeof body.size === 'string' && (CREATE_SIZES as readonly string[]).includes(body.size)) out.size = body.size;
  return out;
}
