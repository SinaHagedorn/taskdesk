// What the desktop app does differently outside macOS (Windows, also Linux). Pure functions (no Electron), tested in
// platform.test.cjs. On macOS main.cjs keeps its AppleScript, `open` and launchd paths; elsewhere it uses these.

const path = require('node:path');

/** Where Google Chrome usually is on Windows: per machine (64- and 32-bit) and per person. */
function chromeCandidates(env = process.env) {
  const rel = path.win32.join('Google', 'Chrome', 'Application', 'chrome.exe');
  return [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).map((dir) => path.win32.join(dir, rel));
}

/**
 * Google Chrome's program on this computer, or null. Only the approval card's small app window uses it (approval.cjs
 * has the why: passkeys of other sites, which Electron lacks); links and sign-ins always open in the person's default
 * browser (`openInBrowser` in main.cjs). Null: the approval page opens in the default browser too.
 */
function findChrome(platform = process.platform, env = process.env, exists = require('node:fs').existsSync) {
  if (platform === 'win32') return chromeCandidates(env).find((p) => exists(p)) || null;
  if (platform === 'darwin') {
    // Chrome's own program (a second launch hands the window to the running Chrome), in /Applications or ~/Applications.
    const rel = path.posix.join('Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome');
    const dirs = ['/Applications', env.HOME && path.posix.join(env.HOME, 'Applications')].filter(Boolean);
    return dirs.map((d) => path.posix.join(d, rel)).find((p) => exists(p)) || null;
  }
  if (platform === 'linux') {
    const dirs = String(env.PATH || '').split(path.posix.delimiter).filter(Boolean);
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      for (const dir of dirs) {
        const p = path.posix.join(dir, name);
        if (exists(p)) return p;
      }
    }
  }
  return null;
}

/** Chrome arguments for the small app window of an approval card (approval.cjs has the why), like `openArgs` there. */
function chromeAppArgs(macArgs) {
  // approval.openArgs gives `open` arguments: ['-na', 'Google Chrome', '--args', ...chromeArgs].
  const i = macArgs.indexOf('--args');
  return i >= 0 ? macArgs.slice(i + 1) : [];
}

/** The application menu's accelerator for this platform: ⌘ on the Mac, Ctrl elsewhere. */
function accel(spec, platform = process.platform) {
  if (!spec || platform === 'darwin') return spec;
  return spec.replace(/\bCmd\b/g, 'Ctrl');
}

/**
 * The server address from the command line (`Taskdesk.exe --server=https://…`), else null. The Windows app has no
 * install script that writes server.json, so this (or the field on the start page) sets it once; it is then saved.
 */
/**
 * A key as the menu names it in a label (keys the page handles get no accelerator, see `item` in main.cjs): the Mac's
 * symbols there (⇧A, ⌘K, ⇧D, C), words elsewhere (Shift+A, Ctrl+K), so every label of one menu reads the same way.
 */
function keyLabel(spec, platform = process.platform) {
  if (!spec) return spec;
  if (platform !== 'darwin') return accel(spec, platform);
  const sym = { Cmd: '⌘', Shift: '⇧', Alt: '⌥', Ctrl: '⌃', Enter: '↵' };
  return spec.replace(/\b(Cmd|Shift|Alt|Ctrl)\+/g, (_, k) => sym[k]).replace(/\bEnter\b/g, sym.Enter);
}

function serverArg(argv) {
  for (const a of argv || []) {
    const m = /^--server=(.+)$/.exec(String(a));
    if (m) return m[1];
  }
  return null;
}

/** Windows: the PowerShell script that presses Ctrl+V in the app in front (dictated text into another app). */
const PASTE_SCRIPT = "(New-Object -ComObject WScript.Shell).SendKeys('^v')";

/** Arguments to run a PowerShell script without a window, a profile or quoting trouble (UTF-16LE base64). */
function powershellArgs(script) {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

module.exports = { chromeCandidates, findChrome, chromeAppArgs, accel, keyLabel, serverArg, PASTE_SCRIPT, powershellArgs };
