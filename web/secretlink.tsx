// A secret's name that opens it on Settings › Passwords and keys › Keys (docs/secrets.md): Connectors rows and AI providers provider cards
// name the key they use with it. openSecret() asks App to show the page; the page takes the pending id when it loads.
import { useT } from "./i18n.ts";
import { Button } from "./ui.tsx";

export const OPEN_SECRET = "td:open-secret";
let pending: string | null = null;

/** Opens Settings › Passwords and keys › Keys, on this secret when given (`service/name`, or a bare name of the kit's own service). */
export function openSecret(id?: string) {
  pending = !id ? null : id.includes("/") ? id : `taskdesk/${id}`;
  window.dispatchEvent(new CustomEvent(OPEN_SECRET, { detail: pending }));
}
/** ⌘K "New key": Settings › Passwords and keys › Keys with the new-key form. Like openSecret, the page takes it when it loads (on its
 *  first opening that is after this call), so no timed key press. */
export const NEW_SECRET = "+new";
export function newSecret() {
  pending = NEW_SECRET;
  window.dispatchEvent(new CustomEvent(OPEN_SECRET, { detail: pending }));
}
/** Opens Settings › Passwords and keys (Your devices: where the phone app or this computer is set up). */
export const OPEN_PASSWORDS = "td:open-passwords";
export const openPasswords = () => window.dispatchEvent(new CustomEvent(OPEN_PASSWORDS));

/** The secret to open, once (Secrets page). */
export function takePendingSecret(): string | null {
  const p = pending;
  pending = null;
  return p;
}

/** A key's name (or, without one, the page) that opens Settings › Passwords and keys › Keys. */
export function SecretLink({ name, service = "taskdesk", label }: { name?: string; service?: string; label?: string }) {
  const tr = useT();
  return (
    <Button variant="ghost" size="sm" className="secret-link" onClick={() => openSecret(name ? `${service}/${name}` : undefined)} tip={tr("Open in Settings › Passwords and keys › Keys · G K")}>
      {label ?? tr("Key")} {name && <span className="mono">{name}</span>} ›
    </Button>
  );
}
