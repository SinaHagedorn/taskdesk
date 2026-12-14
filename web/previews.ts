// Pure parts of the Previews rows (web/artifacts.ts, the Artifacts tab), tested in server/previews.test.ts.

/** What a preview row says: the agent's label, else the page's host and path. A host name is cut to its first label
 *  (host.tailXXXX.ts.net: host); an IP address stays whole, or 127.0.0.1 would show as "127". */
export function previewName(p: { url: string; label: string }): string {
  if (p.label.trim()) return p.label.trim();
  // A share link the agent opened without a label: say what it is, not "netshare/<id>/".
  const share = /^taskdesk:\/\/(?:net)?share\/[a-f0-9]{12,32}(\/[^?#]*)?([?#].*)?$/i.exec(p.url);
  if (share) {
    const rest = `${share[1] && share[1] !== '/' ? share[1] : ''}${share[2] ?? ''}`;
    return rest ? `Shared page ${rest}` : 'Shared page';
  }
  try {
    const u = new URL(p.url);
    const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.startsWith('[');
    return `${ip ? u.hostname : u.hostname.split('.')[0]}${u.port ? `:${u.port}` : ''}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return p.url;
  }
}

/** How long ago, short: now, 5 min, 2 h, 3 d. */
export function previewAgo(at: number, now: number): string {
  const m = Math.round((now - at) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h` : `${Math.round(h / 24)} d`;
}

/** Why a page in the preview did not load, from the webview's error: `local` a page on the person's computer,
 *  `stopped` nothing listens at its address any more (its dev server ended, or its task closed the port when it was
 *  done; tailscale serve answers HTTP 502 with an empty body when the local port is closed), `other` the rest. */
export function previewFailure(url: string, error: string): 'local' | 'stopped' | 'other' {
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(url)) return 'local';
  return /ERR_CONNECTION_REFUSED|ERR_ADDRESS_UNREACHABLE|HTTP_50[234]/.test(error) ? 'stopped' : 'other';
}

/** The message "Ask the agent to start it" puts into the task's reply box. */
export function restartAsk(p: { url: string; label: string }): string {
  return `The preview "${previewName(p)}" (${p.url}) does not load any more: nothing answers at its address. Please start its server again and open it in the preview.`;
}

/** The address a preview shows under "not running": host and port of a page, nothing for a task's own files. */
export function previewAddress(url: string): string {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.pathname.startsWith('/preview/') && !u.port) return '';
    return u.port ? `${u.hostname}:${u.port}` : u.hostname;
  } catch {
    return '';
  }
}

/** How many pages a Previews list shows at first, and how many more each "Show more" adds (the phone apps too). */
export const PAGE_STEP = 8;

/** What kind of page a row is: a task's own file (server/preview.ts), a share link of the server, or a web page. */
export function previewKind(url: string): 'file' | 'share' | 'web' {
  if (url.startsWith('/preview/') || url.startsWith('/') || url.startsWith('file://')) return 'file';
  return url.startsWith('taskdesk://netshare/') ? 'share' : 'web';
}

/** A small picture for a row, only where there is one: a task's image file shows itself, a widget page (the agent's
 *  `widget` tool, `<id>.widget.html`) a scaled-down view of the page. Null for every other page (the row's icon). */
export function previewThumb(url: string): 'image' | 'page' | null {
  if (!url.startsWith('/preview/')) return null;
  const p = url.split(/[?#]/)[0];
  if (/\.widget\.html$/.test(p)) return 'page';
  return /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(p) ? 'image' : null;
}

/** The quiet second part of a row: the file's name, "Shared page", or host:port and path. */
export function previewDetail(url: string): string {
  const kind = previewKind(url);
  if (previewThumb(url) === 'page') return 'Page';
  if (kind === 'share') return 'Shared page';
  if (kind === 'file') {
    const m = /^\/preview\/[\w-]+\/(.*)$/.exec(url);
    const rest = m ? m[1] : url.replace(/^file:\/\//, '');
    const name = rest.split('/').filter(Boolean).pop() ?? '';
    try {
      return decodeURIComponent(name) || 'Files of this task';
    } catch {
      return name || 'Files of this task';
    }
  }
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return url;
  }
}
