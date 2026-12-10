// Types a login into a tab over CDP (website logins, sitelogins.ts): of the server browser through Taskdesk's own mux client,
// or of the person's own Chrome through the extension bridge (chromebridge.ts bridgeFill). It
// attaches to the tab, makes an isolated world in its main frame (the page's scripts cannot see it or its source)
// and calls one function there with the values as an argument. That function checks the page's own address again
// (exactly the host the server checked: a navigation since the server's check gets nothing), fills the fields with
// input/change events (React, Vue and plain forms all see them) and, if asked, submits the form. It returns only
// which kinds of fields it filled, never a value. No Runtime.enable on the page (bot checks see it).
import { randomBytes } from 'node:crypto';
import type { CdpCaller } from './cdpmux.ts';

export type FillValues = { username?: string; password?: string; otp?: string };
/** `tabHost`: the exact host the server checked (`fillAllowed`); the page then fills only on that host. Without it the
 *  page uses the item's hosts (the same host or a subdomain of one). */
/** `sites`: the registrable domains the form may send to besides `tabHost` and `hosts` (sitelogins.ts `siteOf`, made
 *  on the server: the page has no Public Suffix List). */
export type FillRequest = FillValues & { hosts: string[]; tabHost?: string; sites?: string[]; submit: boolean };
/** `notSent`: the fields were filled but the form was not sent, because it sends to this address (another site, or
 *  not https). */
export type FillResult = { ok: boolean; host: string; filled: ('username' | 'password' | 'otp')[]; fields: { username: boolean; password: boolean; otp: boolean }; submitted: boolean; error?: 'host' | 'nofields'; notSent?: string };

/** Runs in the page's isolated world. Exported for the tests (they run it on a fake document). */
export const FILL_FN = `function (req) {
  const norm = (h) => String(h || '').toLowerCase().replace(/\\.$/, '').replace(/^www\\./, '');
  const host = norm(location.hostname);
  const raw = String(location.hostname || '').toLowerCase().replace(/\\.$/, '');
  const local = /^(localhost|\\d+\\.\\d+\\.\\d+\\.\\d+)$|:|\\.localhost$/.test(raw);
  const itemHost = (r) => req.hosts.some((h) => {
    const i = String(h || '').toLowerCase().replace(/\\.$/, '');
    return i && (i === r || norm(i) === norm(r) || (!i.startsWith('www.') && r.endsWith('.' + i)));
  });
  const okHost = !local && (req.tabHost ? raw === String(req.tabHost).toLowerCase().replace(/\\.$/, '') : itemHost(raw));
  const okProto = location.protocol === 'https:';
  const out = { ok: false, host, filled: [], fields: { username: false, password: false, otp: false }, submitted: false };
  if (!okHost || !okProto) return Object.assign(out, { error: 'host' });
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.disabled && !e.readOnly; };
  const inputs = [...document.querySelectorAll('input')].filter(vis);
  const text = (e) => [e.name, e.id, e.getAttribute('aria-label'), e.placeholder, e.getAttribute('autocomplete'), ...[...(e.labels || [])].map((l) => l.textContent)].join(' ');
  // Also TANs (smsTAN, mTAN, pushTAN: banks, TK) and the German words for a code.
  const otpRe = /one-time|otp|totp|2fa|mfa|two.?factor|verification.?code|security.?code|auth.*code|passcode|^code$|(^|[^a-z])(sms|m|push|i|chip|photo)?tan([^a-z]|$)|best(ä|ae|a)tigungs.?code|sicherheits.?code|einmal.?(code|kennwort|passwort)|freischalt.?code|pr(ü|ue|u)f.?code|(^|[^a-z])enter.{0,20}code|\\d.?digit.?code|code.?eingeben/i;
  // Codes that are no one-time code ("Enter promo code", "Postal code").
  const notOtpRe = /promo|coupon|voucher|gift.?(card|code)|referral|discount|postal|zip|post.?code|(country|area|calling|sort|invit\\w*|activation|customer|cost.?cent\\w*).?code|captcha|image|gutschein|rabatt|postleitzahl|plz/i;
  const isOtp = (e) => e.autocomplete === 'one-time-code' || (['text', 'tel', 'number', ''].includes(e.type) && otpRe.test(text(e)) && !notOtpRe.test(text(e)));
  const userRe = /user|e-?mail|login|account|identifier|benutzer|anmelde/i;
  const isUser = (e) => ['email', 'text', 'tel', ''].includes(e.type) && !isOtp(e) && (e.autocomplete === 'username' || e.autocomplete === 'email' || e.type === 'email' || userRe.test(text(e)));
  const pws = inputs.filter((e) => e.type === 'password' && e.autocomplete !== 'new-password');
  const users = inputs.filter(isUser);
  const otps = inputs.filter(isOtp);
  out.fields = { username: users.length > 0, password: pws.length > 0, otp: otps.length > 0 };
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const put = (e, v) => {
    e.focus();
    setter.call(e, v);
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
  };
  let last = null;
  if (pws.length && req.password) {
    const pw = pws[0];
    // The username field that belongs to it: in its form, else the last one before it on the page.
    const before = users.filter((u) => u.compareDocumentPosition(pw) & 4);
    const user = (pw.form && users.find((u) => u.form === pw.form)) || before[before.length - 1];
    if (user && req.username && user.value !== req.username) { put(user, req.username); out.filled.push('username'); }
    put(pw, req.password); out.filled.push('password');
    last = pw;
  } else if (otps.length && req.otp) {
    // One field, or one box per digit.
    const boxes = otps.filter((e) => e.maxLength === 1);
    if (boxes.length >= req.otp.length) boxes.slice(0, req.otp.length).forEach((e, i) => put(e, req.otp[i]));
    else put(otps[0], req.otp);
    out.filled.push('otp');
    last = otps[0];
  } else if (users.length && req.username && !pws.length) {
    // A first step that asks only for the username (Google, Microsoft, …).
    put(users[0], req.username); out.filled.push('username');
    last = users[0];
  }
  if (!last) return Object.assign(out, { error: 'nofields' });
  out.ok = true;
  if (req.submit) {
    const form = last.form;
    const btn = (form || document).querySelector('button[type=submit], input[type=submit]') || (form ? form.querySelector('button:not([type=button])') : null);
    // Where the form sends the values: the button's formaction, else the form's action (attributes, so an input named
    // "action" cannot hide it), else this page. Only https and the same site as the tab (the tab's host, the item's
    // hosts, or the same registrable domain); else the fields stay filled and nothing is sent.
    const owner = btn && vis(btn) ? btn.form : form;
    const target = (btn && vis(btn) && btn.getAttribute('formaction')) || (owner && owner.getAttribute('action')) || '';
    let dest = null;
    try { dest = new URL(target || location.href, document.baseURI); } catch (e) { dest = null; }
    const dh = dest ? String(dest.hostname || '').toLowerCase().replace(/\\.$/, '') : '';
    const sameSite = (h) => !!h && (h === raw || itemHost(h) || (req.sites || []).some((s) => { const x = String(s || '').toLowerCase(); return x && (h === x || h.endsWith('.' + x)); }));
    if (!dest || dest.protocol !== 'https:' || !sameSite(dh)) { out.notSent = dest ? dest.protocol + '//' + dh : String(target).slice(0, 80); return out; }
    if (btn && vis(btn)) { btn.click(); out.submitted = true; }
    else if (form && form.requestSubmit) { form.requestSubmit(); out.submitted = true; }
    else { last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })); out.submitted = true; }
  }
  return out;
}`;

type FrameTree = { frame: { id: string }; childFrames?: FrameTree[] };
const NONE: FillResult = { ok: false, host: '', filled: [], fields: { username: false, password: false, otp: false }, submitted: false, error: 'nofields' };

/** The frames of the tab, main frame first, then its child frames breadth-first (a code field in a dialog's iframe,
 *  e.g. TK's smsTAN). Each frame checks its own address in FILL_FN, so a frame of another site fills nothing. */
export function framesOf(tree: FrameTree): string[] {
  const out: string[] = [];
  const queue = [tree];
  while (queue.length && out.length < 20) {
    const t = queue.shift()!;
    out.push(t.frame.id);
    queue.push(...(t.childFrames ?? []));
  }
  return out;
}

type TargetInfo = { targetId: string; type: string; parentId?: string };

/** The tab's out-of-process iframes (Chrome gives some origins their own process, e.g. payments.google.com in a
 *  dialog on chrome.google.com): they are targets of their own, missing from the tab's frame tree. Children of
 *  children too, breadth-first, at most 10. */
export function childFrameTargets(targets: TargetInfo[], targetId: string): string[] {
  const out: string[] = [];
  const parents = [targetId];
  while (parents.length && out.length < 10) {
    const p = parents.shift()!;
    for (const t of targets) {
      if (t.type !== 'iframe' || t.parentId !== p || out.includes(t.targetId) || out.length >= 10) continue;
      out.push(t.targetId);
      parents.push(t.targetId);
    }
  }
  return out;
}

/** One target (the tab, or one of its out-of-process iframes): per frame an isolated world and one call, until one
 *  frame filled. */
async function fillTarget(cdp: CdpCaller, targetId: string, req: FillRequest): Promise<FillResult | null> {
  const { sessionId } = await cdp.call<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
  try {
    const tree = await cdp.call<{ frameTree: FrameTree }>('Page.getFrameTree', {}, sessionId);
    let first: FillResult | null = null;
    for (const frameId of framesOf(tree.frameTree)) {
      let r: FillResult;
      try {
        const { executionContextId } = await cdp.call<{ executionContextId: number }>('Page.createIsolatedWorld', { frameId, worldName: `w${randomBytes(6).toString('hex')}`, grantUniveralAccess: false }, sessionId);
        const out = await cdp.call<{ result: { value?: FillResult }; exceptionDetails?: unknown }>(
          'Runtime.callFunctionOn',
          { functionDeclaration: FILL_FN, executionContextId, arguments: [{ value: req }], returnByValue: true, userGesture: true },
          sessionId,
        );
        // Never pass on exception details: they could quote the argument.
        r = out.exceptionDetails || !out.result?.value ? NONE : out.result.value;
      } catch {
        // A frame of another process has no world here: it is reached as its own target (fillTab).
        continue;
      }
      if (r.ok) return r;
      first ??= r;
    }
    return first;
  } finally {
    await cdp.call('Target.detachFromTarget', { sessionId }).catch(() => {});
  }
}

/** Fills the tab: its own frames first (main frame first), then its out-of-process iframes, until one filled. Each
 *  frame checks its own address in FILL_FN, so a frame of another site fills nothing. */
export async function fillTab(cdp: CdpCaller, targetId: string, req: FillRequest): Promise<FillResult> {
  const main = await fillTarget(cdp, targetId, req);
  // The page moved to another host since the server's check: nothing is typed, also not in its frames.
  if (main?.ok || main?.error === 'host') return main!;
  let children: string[] = [];
  try {
    const { targetInfos } = await cdp.call<{ targetInfos: TargetInfo[] }>('Target.getTargets', {});
    children = childFrameTargets(targetInfos ?? [], targetId);
  } catch {
    // No list: the tab's own frames answered.
  }
  for (const child of children) {
    let r: FillResult | null = null;
    try {
      r = await fillTarget(cdp, child, req);
    } catch {
      // The frame went away meanwhile.
      continue;
    }
    if (r?.ok) return r;
  }
  // The main frame's answer counts when no frame fills (its host, or "no fields").
  return main ?? NONE;
}

/** Which tab a login fill goes to: the one asked for (`want`), else of the server browser's and the computer's the one
 *  the task's agent used last (`at`); a tab without a time loses against one with. Pure, tested. */
export function pickTab<T extends { at?: number }>(server: T | null, computer: T | null, want?: 'server' | 'computer'): T | null {
  if (want === 'server') return server;
  if (want === 'computer') return computer;
  if (server && computer) return (computer.at ?? 0) > (server.at ?? 0) ? computer : server;
  return server ?? computer;
}
