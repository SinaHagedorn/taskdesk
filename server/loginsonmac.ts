// Website logins approved on the Mac (docs/logins.md, "On the Mac"), the server's part. Besides the iPhone (Face ID),
// the person can approve an on-request login on their Mac with Touch ID: the Mac has its own P-256 key in its Secure
// Enclave (native/loginskey.swift, every use needs Touch ID or the Mac's password), and each on-request token is also
// sealed to that key (`sealedMac`, sitelogins.ts). A request goes to both at once: the push and the sheet on the
// phone, and the dialog on the Mac (loginsmac.ts there, through the Mac channel). The first approval wins, a deny wins
// over a later approval, the other side's dialog closes. Either way the device sends the opened token(s) and they
// must hash to the setup's token (`approveLogin`), so neither this server nor an agent can approve without the
// person's finger on one of the two devices.
//
// Adding the Mac: no step of its own. Pairing the iPhone with the Mac (Mac guard, iPhone → Settings → Your Mac) shows
// one code on both that also covers the Mac's logins key (macguardsig.ts pairCode); right after it the iPhone signs that
// key with its Mac guard key and seals each on-request token to it on the phone itself (phone listener, `setMacKey`).
// So a key the server swapped in would show another code, and a Mac is never added without the iPhone.
import { type LoginGrant, approveLogin, denyLogin, getLoginGrant, loginGrantsOf, macAskOf, macKeyOf, onLoginGrantChange, openLoginGrants } from './sitelogins.ts';
import { guardNotify, macGuardOf, onMacReady, setLoginsEvent } from './macchannel.ts';
import { runOp, type OpRunner } from './onepass.ts';

/** The Mac channel names the single user null, the logins the single user "". */
const macPerson = (person: string) => person || null;
const asks = new Map<string, NodeJS.Timeout>();
let run: OpRunner = runOp;
/** Whether the person's Mac has the Mac guard on (its hello says so). Tests replace it. */
let guardOn = (person: string | null) => !!macGuardOf(person)?.on;
export const _setGuardOn = (fn: typeof guardOn) => void (guardOn = fn);
/** Whether the computer's Touch ID approvals count: with the Computer guard on (no agent can swap the helper there), or
 *  with a key bound to Taskdesk's signed helper (no other program can use the key; docs/logins.md "Bound to the signed
 *  helper"). */
export const macTrusted = (person: string) => guardOn(macPerson(person)) || macKeyOf(person)?.bound === true;
export const _setRun = (fn: OpRunner) => void (run = fn);

/** Shows the request on the Mac now (or again: a new revision replaces the dialog there). */
export function askOnMac(g: LoginGrant): boolean {
  // Only while the Computer guard is on, or with a bound key: else any agent could run commands on the computer and
  // swap the helper there.
  if (!macTrusted(g.person)) return false;
  const a = macAskOf(g);
  if (!a) return false;
  return guardNotify(macPerson(g.person), { t: 'logins-ask', ...a }, 'logins-ask');
}

onLoginGrantChange((g, change) => {
  if (change === 'requested' || change === 'added') {
    // A burst of one task's requests becomes one dialog (like the push).
    clearTimeout(asks.get(g.id));
    const t = setTimeout(() => {
      asks.delete(g.id);
      const now = getLoginGrant(g.id);
      if (now?.state === 'pending') askOnMac(now);
    }, 2_000);
    t.unref?.();
    asks.set(g.id, t);
  } else if (change === 'decided') {
    clearTimeout(asks.get(g.id));
    asks.delete(g.id);
    // Answered on the phone, denied, ran out: the Mac's dialog closes.
    guardNotify(macPerson(g.person), { t: 'logins-dismiss', id: g.id }, 'logins-ask');
  }
});

/** The Mac's answer (Touch ID there): the opened tokens, or no. Tokens never go into a log. */
export async function onMacLoginsEvent(person: string | null, m: Record<string, unknown>): Promise<void> {
  if (m.t !== 'logins-local' || typeof m.id !== 'string') return;
  const p = person ?? '';
  const g = getLoginGrant(m.id);
  if (!g || g.person !== p) return;
  // Deny wins: also over the iPhone's approval that is still fetching.
  if (m.ok !== true) {
    if (g.state !== 'pending' && g.state !== 'approving') return;
    denyLogin(p, g.id, 'mac');
    console.log(`[logins] ${g.id}: denied on the Mac`);
    return;
  }
  if (g.state !== 'pending') return;
  // A computer that was removed (or whose guard is off, without a bound key) approves nothing, also from a dialog shown
  // before.
  if (!macKeyOf(p) || !macTrusted(p)) {
    console.log(`[logins] ${g.id}: an approval from the computer was refused (no computer set up, or neither the Computer guard nor a bound key)`);
    return;
  }
  try {
    const after = await approveLogin(p, g.id, m.tokens, m.rev, run, 'mac');
    console.log(`[logins] ${g.id}: approved on the Mac (${after.state})`);
  } catch (e) {
    // A newer revision (an item joined): the Mac gets it again.
    console.log(`[logins] ${g.id}: the Mac's approval was refused: ${(e as Error).message}`);
    const now = getLoginGrant(g.id);
    if (now?.state === 'pending') askOnMac(now);
  }
}
setLoginsEvent((person, m) => void onMacLoginsEvent(person, m));

/** The Mac connected (again, or after a restart of either side): the open requests show there again. An open request
 *  never runs out, so one the Mac lost with its own restart comes back; the Mac skips one it shows already. */
export function reaskAllOnMac(person: string): number {
  let n = 0;
  for (const g of openLoginGrants(person)) if (g.kind !== 'change' && askOnMac(g)) n++;
  return n;
}
onMacReady((person) => void reaskAllOnMac(person ?? ''));

/** The Mac was removed: its open dialogs close. */
export function dismissAllOnMac(person: string) {
  for (const g of loginGrantsOf(person)) if (g.state === 'pending') guardNotify(macPerson(person), { t: 'logins-dismiss', id: g.id }, 'logins-ask');
}
