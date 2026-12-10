// "Share to…" on the phones (the iPhone's share extension, Android's share target): what another app shares goes into
// a new task or into one of the person's tasks, like WhatsApp's chat picker. This is the list of tasks the picker
// offers: no archived ones, no hidden chats (WhatsApp, Inbox), no side chats; pinned first (in the list's order: the oldest pin first),
// then the newest change first; a search keeps the tasks whose title or folder has every word of it. The phone apps
// port it (iPhone `ShareTargets` in ios/Taskdesk/SharePicker.swift, Android `ShareTargets.kt`) and all three run
// web/sharetargets.cases.json: change them together.

export type ShareTask = {
  id: string;
  title: string;
  cwd?: string;
  status: string;
  updatedAt: number;
  viewAt?: number | null;
  /** When the person pinned it (web/pins.ts `pinnedAt` on the client); 0 or missing: not pinned. */
  pinned?: number | null;
  channel?: string | null;
  sideOf?: string | null;
};

const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const folderOf = (cwd?: string) => (cwd ?? "").split("/").filter(Boolean).pop() ?? "";

export function shareTargets(tasks: ShareTask[], query = ""): string[] {
  const want = words(query);
  const when = (t: ShareTask) => t.viewAt ?? t.updatedAt;
  const pin = (t: ShareTask) => (t.pinned && t.pinned > 0 ? t.pinned : 0);
  return tasks
    .filter((t) => t.status !== "archived" && !t.channel && !t.sideOf)
    .filter((t) => {
      const hay = `${t.title} ${folderOf(t.cwd)}`.toLowerCase();
      return want.every((w) => hay.includes(w));
    })
    .sort((a, b) => (pin(a) && pin(b) ? pin(a) - pin(b) : pin(b) && !pin(a) ? 1 : pin(a) && !pin(b) ? -1 : 0) || when(b) - when(a))
    .map((t) => t.id);
}
