// This computer as a device of its own for the person's vaults (docs/logins.md "Devices"), the server's half.
//
// A device holds the keys of the person's vaults: the phone (Secure Enclave, Face ID) and the computer (Secure
// Enclave, Touch ID; native/loginskey.swift). Each works alone; linking them (the pairing, whose one code covers both
// keys) gives each the other's vaults:
// - `setUpComputer`: the person's click (Settings › Passwords › This computer; never an agent): the computer's helper
//   makes its logins key, the server records it (sitelogins.ts registerComputerKey). New vaults that need an approval
//   are sealed to it from now on, also without a phone.
// - the phone's half of linking: right after the pairing it seals its own copies to the computer key itself
//   (setMacKey with `keep`, mobile.ts).
// - the computer's half (`shareToPhone`): the vaults only the computer holds go to the phone. The computer seals them to
//   the phone key it trusts (the pairing), after the person's Touch ID there; the server only stores the boxes.
import { guardCall, macHasCap, onMacReady } from './macchannel.ts';
import { macShareNeeds, setKeepPhone } from './pwstore.ts';
import { macKeyOf, phoneKeyOf, registerComputerKey } from './sitelogins.ts';

/** The Mac channel names the single user null, the logins the single user "". */
const macPerson = (person: string) => person || null;

type Call = typeof guardCall;
let call: Call = guardCall;
let hasCap = macHasCap;
export const _setCall = (fn: Call, cap: typeof macHasCap) => ((call = fn), (hasCap = cap));

/** Sets up the person's computer (its logins key) for their vaults. `replace`: another key than the one set up before
 *  (its copies go). */
export async function setUpComputer(person: string, replace = false) {
  if (!hasCap(macPerson(person), 'logins-key')) throw new Error('Your computer is not connected, or Taskdesk there is too old for this: update it, then try again.');
  // `rebind`: with "Set up again" a signed helper swaps a key of before for one bound to it (an older computer ignores it).
  const r = await call(macPerson(person), { t: 'logins-key', rebind: replace }, 30_000, 'logins-key');
  if (!r.ok || !r.publicKey) throw new Error(r.error || 'The computer made no key.');
  const mac = registerComputerKey(person, { publicKey: r.publicKey, host: r.host, bound: r.bound }, replace);
  // A phone that is linked already gets this computer's vaults at once (none yet on a new key; it costs nothing).
  void shareToPhone(person);
  return mac;
}

const busy = new Set<string>();
const lastAsk = new Map<string, { at: number; list: string }>();
/** At most one Touch ID dialog for the same list an hour (the person may say no; the next change asks again). */
const ASK_GAP = 60 * 60_000;

/**
 * Linking, the computer's half: the vaults only the computer holds go to the phone (one Touch ID there). Runs when the
 * computer connects, after the phone added the computer key, and after the computer was set up. Nothing to do: no ask.
 * `force`: the person asked now (ignores the hour between asks).
 */
export async function shareToPhone(person: string, force = false): Promise<{ shared: number; error?: string }> {
  const needs = macShareNeeds(person);
  const phone = phoneKeyOf(person);
  if (!needs.length || !phone?.text || !phone.signature || !macKeyOf(person)?.at) return { shared: 0 };
  if (!hasCap(macPerson(person), 'logins-share') || busy.has(person)) return { shared: 0 };
  const list = needs.map((v) => v.slug).sort().join(',');
  const last = lastAsk.get(person);
  if (!force && last && last.list === list && Date.now() - last.at < ASK_GAP) return { shared: 0 };
  lastAsk.set(person, { at: Date.now(), list });
  busy.add(person);
  try {
    // The phone's logins key with its signature: the computer takes it only when the phone it trusts signed it.
    const r = await call(macPerson(person), { t: 'logins-share', person, key: { publicKey: phone.publicKey, text: phone.text, signature: phone.signature }, vaults: needs }, 5 * 60_000, 'logins-share');
    if (!r.ok || !r.boxes) return { shared: 0, error: r.error || 'Not shared.' };
    const shared = setKeepPhone(person, r.boxes);
    console.log(`[passwords] ${person || 'single'}: the computer gave the phone ${shared} vault(s)`);
    return { shared };
  } catch (e) {
    return { shared: 0, error: (e as Error).message };
  } finally {
    busy.delete(person);
  }
}

let started = false;
/** Each time the person's computer connects: its vaults the phone has no copy of yet go over (once linked). */
export function startComputerKeys() {
  if (started) return;
  started = true;
  onMacReady((p) => void shareToPhone(p ?? ''));
}
