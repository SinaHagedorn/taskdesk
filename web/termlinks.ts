// What a sign-in in the embedded terminal asks the person to do in a browser: the link to open and, for a device
// code sign-in (Codex's `login --device-auth` on a server, which has no browser of its own), the one-time code to type
// there. The terminal pane shows both above the output as a button and a copy line, so nobody has to select text in
// a terminal or knows that the link is meant for another device.

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/** Terminal output without colors, cursor moves and window titles. */
export function plainText(out: string): string {
  return out.replace(ANSI, '').replace(/\r\n?/g, '\n');
}

const URL_RE = /https?:\/\/[^\s"'<>`\]\)]+/g;

/** Every web link in the text, in order, without a trailing period or comma. */
export function linksIn(text: string): string[] {
  return (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?]+$/, ''));
}

export type SignIn = { url: string; code?: string };

/** The command line a terminal of the app echoes first (`$ <command>`, server/terminal.ts) is never output: its links
 *  (an installer's `https://claude.ai/install.sh`) are no sign-in page. */
const withoutCommands = (text: string) => text.split('\n').filter((l) => !/^\$ /.test(l)).join('\n');
/** A script to download (install.sh and the like) is never a sign-in page. */
const isScript = (u: string) => /\.(sh|ps1|py|rb)(?:[?#]|$)/i.test(u);

/** The last sign-in link in the output (the newest one counts), and the one-time code shown after the word "code". */
export function signInFrom(out: string, accept: (url: string) => boolean = () => true): SignIn | null {
  const text = withoutCommands(plainText(out));
  const urls = linksIn(text).filter((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(u) && !isScript(u) && accept(u));
  if (!urls.length) return null;
  const url = urls[urls.length - 1];
  // "Enter this one-time code (expires in 15 minutes)\n   ABCD-12345", or GitHub's "one-time code: 1A2B-3C4D" before its
  // link: the newest code-like word after the first mention of a code (a warning about the code may follow it).
  const from = text.search(/code/i);
  const codes = from < 0 ? [] : [...text.slice(from).matchAll(/\b([A-Z0-9]{4,}(?:-[A-Z0-9]{4,})+)\b/g)];
  const m = codes.length ? codes[codes.length - 1] : null;
  return m ? { url, code: m[1] } : { url };
}
