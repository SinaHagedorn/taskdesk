import { plainText, signInFrom, type SignIn } from './termlinks.ts';

export type BrowserProvider = 'claude' | 'codex' | 'antigravity' | 'github';

const AUTH_HOSTS: Record<BrowserProvider, readonly string[]> = {
  claude: ['claude.ai', 'claude.com', 'platform.claude.com', 'console.anthropic.com'],
  codex: ['auth.openai.com', 'chatgpt.com'],
  antigravity: ['accounts.google.com'],
  github: ['github.com'],
};

/** CLI output may be split across frames. Wait for the full URL and only open the selected provider's sign-in. */
export function tourSignIn(output: string, provider: BrowserProvider): (SignIn & { pasteCode: boolean; startDevicePrompt?: boolean }) | null {
  const end = Math.max(output.lastIndexOf('\n'), output.lastIndexOf('\r'));
  if (end < 0) return null;
  const terminal = plainText(output);
  // gh often writes its last line without a trailing newline; its device URL has a fixed address. Without prompts
  // (GH_PROMPT_DISABLED, server/github.ts) it says "Open this URL to continue in your web browser: <url>" and waits;
  // older runs asked "Press Enter to open <url> in your browser...".
  const text = provider === 'github' && /(?:press enter to open|open this url to continue in your web browser:) https:\/\/github\.com\/login\/device(?:\s|$)/i.test(terminal)
    ? terminal : output.slice(0, end + 1);
  const found = signInFrom(text, (link) => {
    try {
      const url = new URL(link);
      if (provider === 'github' && url.pathname !== '/login/device') return false;
      // Claude's sign-in is an OAuth page (claude.ai/oauth/authorize, claude.com/cai/oauth/…); never another page of claude.ai.
      if (provider === 'claude' && !/\/oauth\//.test(url.pathname)) return false;
      return url.protocol === 'https:' && !url.username && !url.password && !url.port && AUTH_HOSTS[provider].includes(url.hostname);
    } catch {
      return false;
    }
  });
  return found && {
    ...found,
    pasteCode: /paste (?:the )?(?:authorization )?code here/i.test(terminal),
    ...(provider === 'github' && /press enter to open/i.test(terminal) && { startDevicePrompt: true }),
  };
}

/** Open from the click in a web browser. Electron opens the actual provider URL in the user's browser instead. */
export function reserveLoginTab(): Window | null {
  if (navigator.userAgent.includes('Electron')) return null;
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  return tab;
}
