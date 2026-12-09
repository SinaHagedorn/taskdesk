import { OPENROUTER_CALLBACK } from '../openrouterlogin.ts';
import { openRouterCallback } from './accounts.ts';
// Connectors (MCP servers) per folder, and finishing a connector's OAuth sign-in.
// Multiplayer: everything is the signed-in person's own: their taskdesk (run as their Linux user, kit.ts) for the
// connectors, keys and gateway logins, and their own folder rules.
import { actingPerson } from '../authz.ts';
import type http from 'node:http';
import type { Router } from './router.ts';
import { DEMO, DEMO_SERVERS, json, readBody, requestHost, route } from './router.ts';
import type { Ctx } from '../ctx.ts';
import { finishCallback, gatewayCallback, gatewayRedirect, takeSignin } from '../oauthcallback.ts';
import { fromThisMachine, localRefused } from '../identity.ts';
import { cleanMcp, getSettings, saveSettings } from '../settings.ts';
import { forgetPersonServers, personRules, savePersonRules, userServers } from '../mcp.ts';
import { getPerson, isMultiplayer, type Person } from '../people.ts';
import { publicHosts } from '../mode.ts';
import { APP_RETURN, refreshLogins, takeAppLogin } from '../logins.ts';
import { googleRoute } from '../googlesignin.ts';
import { KitError, addConnector, deleteKey, gatewayStatus, keyNames, listConnectors, loginFinish, loginStart, removeConnector, searchConnectors, setKey } from '../kit.ts';

/** The signed-in person (multiplayer, a person and not an agent), or null. */
function me(ctx: Ctx): Person | null {
  if (!isMultiplayer()) return null;
  return actingPerson(ctx) ?? null;
}

/** The public name for a sign-in redirect: the one the request came in on, else the first configured one. */
export function publicHost(req: http.IncomingMessage): string | null {
  const hosts = publicHosts();
  const h = requestHost(req).toLowerCase();
  return hosts.includes(h) ? h : (hosts[0] ?? null);
}

const fail = (res: http.ServerResponse, e: unknown) => json(res, e instanceof KitError && e.code === null ? 400 : 502, { error: e instanceof Error ? e.message : String(e) });

/** The person's connectors (multiplayer): list, search, add, remove, keys, gateway sign-in. Not found otherwise. */
async function kitRoutes(p: Person, req: http.IncomingMessage, res: http.ServerResponse, url: URL, parts: string[], method: string): Promise<boolean> {
  try {
    const [, , what, arg] = parts; // api, connectors, what, arg
    if (what === 'list' && method === 'GET') return json(res, 200, { connectors: await listConnectors(p) });
    if (what === 'status' && method === 'GET') return json(res, 200, await gatewayStatus(p));
    if (what === 'search' && method === 'GET') return json(res, 200, { results: await searchConnectors(p, url.searchParams.get('q') ?? '') });
    if (what === 'add' && method === 'POST') {
      const body = await readBody(req);
      const output = await addConnector(p, String(body.input ?? ''), typeof body.name === 'string' && body.name ? { name: body.name } : {});
      forgetPersonServers(p.id);
      return json(res, 200, { ok: true, output: output.trim().slice(-2000), connectors: await listConnectors(p) });
    }
    if (what === 'remove' && method === 'POST') {
      const body = await readBody(req);
      await removeConnector(p, String(body.name ?? ''));
      forgetPersonServers(p.id);
      return json(res, 200, { ok: true, connectors: await listConnectors(p) });
    }
    if (what === 'keys' && !arg && method === 'GET') return json(res, 200, await keyNames(p));
    if (what === 'keys' && !arg && method === 'POST') {
      const body = await readBody(req, 128 * 1024);
      await setKey(p, String(body.name ?? ''), typeof body.value === 'string' ? body.value : '');
      forgetPersonServers(p.id);
      return json(res, 200, { ok: true, ...(await keyNames(p)) });
    }
    if (what === 'keys' && arg && method === 'DELETE') {
      await deleteKey(p, decodeURIComponent(arg));
      return json(res, 200, { ok: true, ...(await keyNames(p)) });
    }
    if (what === 'login' && method === 'POST') {
      const body = await readBody(req);
      const name = String(body.name ?? '');
      const host = publicHost(req);
      const redirect = host ? gatewayRedirect(host, p.id, name) : null;
      if (!host) return json(res, 400, { error: 'This server has no public name for the sign-in to come back to (TASKDESK_PUBLIC_HOSTS).' });
      if (!redirect) return json(res, 400, { error: 'No such connector.' });
      return json(res, 200, await loginStart(p, name, redirect));
    }
  } catch (e) {
    return fail(res, e);
  }
  return false;
}

/**
 * GET /oauth/cb/<person>/<connector>?code&state: the browser back from a connector's sign-in. Only the signed-in
 * person's own (the identity of the request, not the path, decides). Hands the full address to their kit and sends
 * the browser back to the app: /?connectorLogin=<name>&ok=1, or &error=<message>. Finished in the server browser
 * (which the app refuses): a page that says how it went (signinResultPage).
 */
export async function oauthCallback(ctx: Ctx, req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
  if (!url.pathname.startsWith('/oauth/cb/')) return false;
  const host = requestHost(req).toLowerCase();
  const cb = publicHosts().includes(host) && req.method === 'GET' ? gatewayCallback(host, url.pathname, url.search) : null;
  let p = me(ctx);
  // Finished in the server browser: the request comes from this machine, and serve names the node's owner, not the
  // person. It counts for the person only as the answer to a sign-in Taskdesk started for them (takeSignin).
  if (cb && (!p || cb.person !== p.id) && fromThisMachine(req) && takeSignin(cb.url, cb.person, cb.connector)) p = getPerson(cb.person) ?? null;
  if (!p || !cb || cb.person !== p.id) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end('This sign-in is not yours or has expired. Start it again in Taskdesk.');
    return true;
  }
  const r = await loginFinish(p, cb.connector, cb.url);
  forgetPersonServers(p.id);
  // The Logins page and badge see the new state at once (no notice: the person just did it).
  void refreshLogins(p, { notify: false }).catch(() => {});
  const back = new URLSearchParams({ connectorLogin: cb.connector, ...(r.ok ? { ok: '1' } : { error: (r.error ?? 'The sign-in did not finish.').slice(0, 200) }) });
  // Started in the iPhone app: back into the app (its in-app browser waits for this address), else the web app.
  const app = takeAppLogin(p.id, cb.connector);
  // Finished in the server browser: the web app refuses that browser (identity.ts localRefused), so a redirect to it
  // would end on "Forbidden" and the agent could not tell whether the sign-in worked. Say it on this page instead.
  if (!app && localRefused(req)) {
    res.writeHead(r.ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
    res.end(signinResultPage(cb.connector, r.ok, r.error));
    return true;
  }
  const to = app ? `${APP_RETURN}?${back}` : `/?${back}`;
  // no-referrer: the address with the code never travels on to the app's page.
  res.writeHead(302, { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  res.end();
  return true;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The answer to a connector sign-in finished in the server browser: a plain page that says how it went (its title
 *  too, so an agent reading the tab sees it), instead of the web app that browser cannot open. */
export function signinResultPage(connector: string, ok: boolean, error?: string): string {
  const name = escapeHtml(connector);
  const title = ok ? `Signed in to ${name}` : `Sign-in to ${name} failed`;
  const detail = ok
    ? 'The connector is signed in. You can close this tab. Sessions that start from now on have its tools.'
    : escapeHtml((error ?? 'The sign-in did not finish.').slice(0, 200)) + ' Start the sign-in again in Taskdesk.';
  return `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:14px -apple-system,sans-serif;margin:2rem"><h1 style="font-size:18px">${title}</h1><p>${detail}</p></body>`;
}

/** GET /oauth/google/<connector>[/status]?t=: a Google account's sign-in run by the server (googlesignin.ts). Same
 *  identity check as oauthCallback: the signed-in person on a public name; the ticket must be theirs. */
export async function googleSignin(ctx: Ctx, req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
  const p = me(ctx);
  const host = requestHost(req).toLowerCase();
  if (!p || !publicHosts().includes(host) || req.method !== 'GET') {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end('This sign-in is not yours or has expired. Start it again in Taskdesk.');
    return true;
  }
  googleRoute(p, res, url);
  return true;
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (url.pathname === OPENROUTER_CALLBACK) return openRouterCallback(ctx, req, res, url);
    if (parts[0] === 'oauth' && parts[1] === 'cb') return oauthCallback(ctx, req, res, url);
    if (parts[0] === 'oauth' && parts[1] === 'google') return googleSignin(ctx, req, res, url);
    if (parts[1] === 'connectors') {
      const p = me(ctx);
      if (isMultiplayer()) {
        if (!p) return json(res, 403, { error: 'Forbidden' });
        if (parts.length > 2) return kitRoutes(p, req, res, url, parts, method);
        // The person's folder rules; servers = their registered connectors.
        const servers = async () =>
          (await listConnectors(p, false).catch(() => [])).filter((c) => c.state === 'registered').map((c) => ({ name: c.name, local: c.kind === 'local' }));
        if (method === 'GET') return json(res, 200, { ...personRules(p.id), servers: await servers() });
        if (method === 'POST') {
          const body = await readBody(req);
          return json(res, 200, { ...savePersonRules(p.id, body), servers: await servers() });
        }
        return false;
      }
      // Connectors per folder: which MCP servers the sessions in a folder get.
      const servers = DEMO ? DEMO_SERVERS : userServers();
      if (method === 'GET') return json(res, 200, { ...getSettings().mcp, servers });
      if (method === 'POST') {
        const body = await readBody(req);
        return json(res, 200, { ...saveSettings({ mcp: cleanMcp(body) }).mcp, servers });
      }
    }
    if (parts[1] === 'oauth-callback' && method === 'POST') {
      const body = await readBody(req);
      return json(res, 200, await finishCallback(String(body.url ?? '')));
    }
    return false;
  });
}
