// Environment for agent sessions and terminals: the user's PATH, without variables of a parent Claude session
// and without the service's secrets (server mode: TASKDESK_SECRET_*, TASKDESK_ACCOUNT_*, CLAUDE_CODE_OAUTH_TOKEN).
// Nor the service's own unix sockets (TASKDESK_SOCKET, TASKDESK_ADMIN_SOCKET): a test instance an agent starts must
// never bind them (it once took the live sockets over, and `tailscale serve` answered 502 until a restart).
import os from 'node:os';
import { isServer } from './mode.ts';

const DROP = /^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AUTOCOMPACT|CLAUDE_PREVIEW|ANTHROPIC_BASE_URL|MCP_|USE_LOCAL_OAUTH|USE_STAGING_OAUTH|AI_AGENT|DISABLE_MICROCOMPACT|DISABLE_AUTOUPDATER|API_TIMEOUT_MS|BAGGAGE|TASKDESK_SECRET_|TASKDESK_ACCOUNT_|TASKDESK_(?:ADMIN_)?SOCKET$)/i;

/** Taskdesk's own tools on this computer (the GitHub CLI the welcome tour installs, installer.ts; the Mac's Touch ID
 *  helpers): on the PATH of every session, terminal and command through cleanEnv. `TASKDESK_TOOLS` for a test instance. */
export const TOOLS_DIR = () => process.env.TASKDESK_TOOLS || `${os.homedir()}/.taskdesk/bin`;

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !DROP.test(k)) env[k] = v;
  const home = os.homedir();
  env.PATH = isServer()
    ? [`${home}/.local/bin`, '/usr/local/bin', '/usr/bin', '/bin', env.PATH ?? ''].filter(Boolean).join(':')
    : // Taskdesk's own tools (the pinned gh) last: only a fallback when the person has none of their own.
      [`${home}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin', env.PATH ?? '/usr/bin:/bin', TOOLS_DIR()].join(':');
  return { ...env, ...extra };
}

/**
 * When Claude Code compacts a session: at about this many tokens of context (the window minus a small buffer). 400k is
 * Claude Code's own default from 2.1.334 on (Anthropic's choice of quality against cost); versions before it use the
 * whole 1M window of the 1M models, so long tasks ran with up to 970k tokens of context,
 * and every turn read all of it again (in Nov 2026, 43 % of the cost came from calls above 400k). The env variable
 * (not the setting) also holds for a resumed session that is already larger. `TASKDESK_COMPACT_WINDOW`: another
 * size; `0` or `off`: Claude Code's own default.
 */
export const COMPACT_WINDOW = 400_000;
export function compactWindow(v = process.env.TASKDESK_COMPACT_WINDOW): number | null {
  const t = v?.trim().toLowerCase();
  if (!t) return COMPACT_WINDOW;
  if (t === '0' || t === 'off') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 50_000 ? Math.round(n) : COMPACT_WINDOW;
}
export const compactEnv = (v?: string): Record<string, string> => {
  const w = compactWindow(v);
  return w ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(w) } : {};
};
/** The WhatsApp chat's window (whatsapp.ts): smaller, since its whole chat is in its log (chatlog.ts) and a new chat
 *  day starts a new session; a long booking or browser session still fits without a compaction in the middle. */
export const CHAT_WINDOW = 300_000;
/** The large window a person can turn on for one task (Task.contextWindow, ⇧K): the model's full 1M context. */
export const FULL_WINDOW = 1_000_000;
/** A task's compaction: its own window when the person set one, else the default (compactEnv). */
export const taskCompactEnv = (own?: number | null, v?: string): Record<string, string> =>
  own && own >= 50_000 ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(Math.round(own)) } : compactEnv(v);
