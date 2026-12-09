// GET /api/server-update: how this server updates itself (serverupdate.ts) and how far it is behind the newest
// Taskdesk (serverversion.ts, `version`). POST: update now (everyone of the server), switch the channel or automatic updates (an
// admin, or their agent through the `api` tool). Server mode only.
// GET /api/version: the code this service runs and how far it is behind (both modes; the desktop app asks it to tell
// an old server apart: a server without this route predates it), and its update channel.
// GET /api/track?platform=ios|android&build=<n>&source=store|testflight: one track, SERVER = DESKTOP = MOBILE (track.ts):
// the server's channel, whether that phone build can be on it, and what to do when it can not.
// POST /api/update-channel {channel}: a computer's own channel (Mac mode; the file update-mac.sh follows). A server
// switches through POST /api/server-update.
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { isAdmin } from '../authz.ts';
import { publicPeople } from '../people.ts';
import { isServer } from '../mode.ts';
import { channelOf, computerChannel, readRequest, requestUpdate, serverUpdate, setComputerChannel } from '../serverupdate.ts';
import { versionInfo } from '../serverversion.ts';
import { knownBuilds, trackReport, type Platform, type Source } from '../track.ts';
import { execFileSync } from 'node:child_process';

/** The origin of the running checkout (its own repository, so a fork compares against itself). */
function originOf(): string | null {
  try {
    return execFileSync('git', ['-c', 'safe.directory=*', '-C', new URL('../..', import.meta.url).pathname, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim() || null;
  } catch {
    return null;
  }
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] === 'version' && parts.length === 2 && method === 'GET') {
      const channel = isServer() ? serverUpdate().channel : computerChannel();
      // A computer without a channel file (a checkout run by hand) follows the trunk, like edge.
      return json(res, 200, { mode: isServer() ? 'server' : 'mac', ...(channel ? { channel } : {}), ...versionInfo(channel ?? (isServer() ? undefined : 'edge')) });
    }
    if (parts[1] === 'track' && parts.length === 2 && method === 'GET') {
      const server = (isServer() ? serverUpdate().channel : computerChannel()) ?? 'edge';
      const platform = url.searchParams.get('platform') === 'android' ? 'android' : url.searchParams.get('platform') === 'ios' ? 'ios' : null;
      const build = Number(url.searchParams.get('build'));
      const src = url.searchParams.get('source');
      const source: Source = src === 'store' || src === 'testflight' ? src : 'unknown';
      if (!platform) return json(res, 200, { server, state: 'unknown', phone: [], actions: [] });
      return json(res, 200, trackReport(server, platform as Platform, build, knownBuilds(originOf()), source));
    }
    if (parts[1] === 'update-channel' && parts.length === 2 && method === 'POST') {
      if (isServer()) return json(res, 404, { error: 'A server switches its channel in Settings › General › Server updates (POST /api/server-update).' });
      if (!isAdmin(ctx)) return json(res, 403, { error: 'Only the owner of this computer can change its update channel.' });
      const channel = channelOf((await readBody(req)).channel);
      if (!channel) return json(res, 400, { error: 'channel must be stable, beta or edge' });
      if (!computerChannel()) return json(res, 409, { error: 'This computer does not update itself (no update channel): it runs a checkout by hand.' });
      setComputerChannel(channel);
      return json(res, 200, { mode: 'mac', channel, ...versionInfo(channel) });
    }
    if (parts[1] !== 'server-update' || parts.length !== 2) return false;
    if (!isServer()) return json(res, 404, { error: 'Only a server updates this way. On a Mac: Taskdesk › Update Now.' });
    if (method === 'GET') {
      const s = serverUpdate();
      const admin = isAdmin(ctx);
      // Who can change channel and automatic updates (named to the others).
      const admins = admin ? undefined : publicPeople().filter((p) => p.admin).map((p) => p.name);
      return json(res, 200, { ...s, admin, ...(admins ? { admins } : {}), version: versionInfo(s.channel) });
    }
    if (method !== 'POST') return false;
    const r = readRequest(await readBody(req));
    if (typeof r === 'string') return json(res, 400, { error: r });
    // Everyone of the server may update it now (only merged code goes live, working tasks resume); the channel and
    // automatic updates stay an admin's choice.
    const admin = isAdmin(ctx);
    if (!admin && (r.channel !== undefined || r.auto !== undefined)) return json(res, 403, { error: 'Only an admin of this server can change the channel or automatic updates.' });
    const s = serverUpdate();
    if (!s.installed) {
      return json(res, 409, {
        error: 'Automatic updates are not set up on this server yet. Run once as root: sudo /opt/taskdesk-deploy/scripts/update-server.sh (or the install-server.sh of your checkout); after that every update goes through Taskdesk.',
      });
    }
    requestUpdate(r);
    return json(res, 200, { ...serverUpdate(), admin });
  });
}
