// Preload of the Taskdesk window only (webviews never get it). It gives the page two calls for the
// artifact preview sign-in. Cookie values stay in the main process; the page only sees profile names and counts.
const { contextBridge, ipcRenderer } = require('electron');
// Same as activate-preload.cjs (a sandboxed preload cannot require a file of its own).
window.addEventListener('mousedown', () => ipcRenderer.send('window:clicked'), true);

// Update Now's steps (web/updateprogress.ts): the last one now (after a reload), and every next one.
const updateProgress = {
  updateProgress: () => ipcRenderer.invoke('update:progress'),
  onUpdateProgress: (cb) => {
    const on = (_e, p) => cb(p);
    ipcRenderer.on('update:progress', on);
    return () => ipcRenderer.removeListener('update:progress', on);
  },
};

// Every call is the same on the Mac, Windows and Linux. A call exists only on some platforms when there is really no way
// to have it elsewhere; ONLY_ON names each one with the reason, and preload.test.cjs fails on any other difference.
const ONLY_ON = {
  // The first-start screen "Allow Taskdesk on this Mac": macOS' own privacy permissions (Accessibility, Microphone).
  // Windows and Linux have no such per-app permissions.
  permissions: ['darwin'],
  askPermission: ['darwin'],
  // Copy the claude.ai sign-in of a Chrome profile into the preview (chrome-session.cjs): it reads only macOS Chrome's
  // profile folder and its Keychain key. Chrome on Windows binds its cookies to Chrome itself (app-bound encryption),
  // so the copy cannot work there; Linux Chrome keeps its key elsewhere (the desktop's keyring), not read yet.
  chromeProfiles: ['darwin'],
  useChromeSignIn: ['darwin'],
};

const calls = {
  chromeProfiles: () => ipcRenderer.invoke('claude-session:profiles'),
  useChromeSignIn: (dir) => ipcRenderer.invoke('claude-session:import', String(dir)),
  // Start or stop dictation (the mic button in the reply box); the text goes where the cursor is.
  dictate: () => ipcRenderer.invoke('dictation:toggle'),
  // The first-start permissions screen: Taskdesk's own macOS permissions, and ask for one (prompt or System Settings pane).
  permissions: () => ipcRenderer.invoke('permissions:status'),
  askPermission: (kind) => ipcRenderer.invoke('permissions:ask', String(kind)),
  // Update Now (⇧U, ⌘K): the newest Taskdesk for this computer. Answers 'restarting', 'downloading', 'latest', 'error',
  // 'off' (Windows, Linux), 'notice' (a Linux .deb/.rpm: it opened the download) or true/false (Mac). The Mac runs its
  // update job; Windows and the Linux AppImage update themselves from GitHub Releases (updater.cjs).
  updateNow: () => ipcRenderer.invoke('update:now'),
  ...updateProgress,
  // The channel this app updates on (stable, beta, edge) and its switch. The page keeps it equal to the server's (web/App.tsx).
  updateChannel: () => ipcRenderer.invoke('update:channel'),
  setUpdateChannel: (channel) => ipcRenderer.invoke('update:set-channel', String(channel)),
  // Settings › General › Server › Change server… (also File › Change Server…): the start page with the address field.
  changeServer: () => ipcRenderer.invoke('server:change'),
  // The welcome tour's "Where should your agents run?": join a server with the pasted code ({ok, error}), or open the
  // setup page of a new server.
  joinServer: (code) => ipcRenderer.invoke('server:join', String(code)),
  setupServer: () => ipcRenderer.invoke('server:setup'),
  // A task newly needs the person: the window comes to the front (main.cjs 'window:front'); true when it did.
  bringToFront: () => ipcRenderer.invoke('window:front'),
  // A picture of this window for a bug report (main.cjs 'window:capture'): a JPEG data URL, or null.
  capture: () => ipcRenderer.invoke('window:capture'),
  // The server does not answer: check this computer's network (network, DNS, internet, ping, server; netcheck.cjs).
  netCheck: () => ipcRenderer.invoke('net:check'),
  // Approval cards: open the passkey page of another site in a small window, and close it after the approval.
  openApproval: (url) => ipcRenderer.invoke('approval:open', String(url)),
  closeApproval: (url) => ipcRenderer.invoke('approval:close', String(url)),
};

contextBridge.exposeInMainWorld(
  'taskdeskApp',
  Object.fromEntries(Object.entries(calls).filter(([name]) => !ONLY_ON[name] || ONLY_ON[name].includes(process.platform))),
);
