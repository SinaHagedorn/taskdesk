// The side pane's rules (SidePane.tsx): its tabs, the diff split per file, and the file view's modes. Pure, tested.

export type PaneTab = { kind: 'changes' } | { kind: 'files' } | { kind: 'file'; path: string };
export type Pane = { tabs: PaneTab[]; active: number };

export const tabKey = (t: PaneTab) => (t.kind === 'file' ? `file:${t.path}` : t.kind);

/** Open a tab: focus it when it is there, else add it after the active one. */
export function openTab(pane: Pane | null, tab: PaneTab): Pane {
  const tabs = pane?.tabs ?? [];
  const at = tabs.findIndex((t) => tabKey(t) === tabKey(tab));
  if (at >= 0) return { tabs, active: at };
  const pos = pane ? Math.min(pane.active + 1, tabs.length) : 0;
  const next = [...tabs.slice(0, pos), tab, ...tabs.slice(pos)];
  return { tabs: next, active: pos };
}

/** Close a tab; the one left of it (else right of it) becomes active. null when none is left. */
export function closeTab(pane: Pane, index: number): Pane | null {
  const tabs = pane.tabs.filter((_, i) => i !== index);
  if (!tabs.length) return null;
  const active = index < pane.active ? pane.active - 1 : index === pane.active ? Math.max(0, index - 1) : pane.active;
  return { tabs, active: Math.min(active, tabs.length - 1) };
}

/** A key (D, F) opens its tab, or closes the pane when that tab is the active one. */
export function toggleTab(pane: Pane | null, tab: PaneTab): Pane | null {
  if (pane && tabKey(pane.tabs[pane.active]) === tabKey(tab)) return null;
  return openTab(pane, tab);
}

export const tabLabel = (t: PaneTab) => (t.kind === 'changes' ? 'Changes' : t.kind === 'files' ? 'Files' : baseName(t.path));
export const baseName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;
/** The breadcrumb of a path: each step with the path up to it. */
export const crumbs = (p: string) => p.split('/').filter(Boolean).map((name, i, all) => ({ name, path: all.slice(0, i + 1).join('/') }));
export const parentOf = (p: string) => p.split('/').filter(Boolean).slice(0, -1).join('/');
export const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

export const isMarkdown = (p: string) => /\.(md|markdown|mdx)$/i.test(p);

export type DiffLine = { kind: 'add' | 'del' | 'ctx' | 'hunk' | 'meta'; text: string };
export type FileDiff = { path: string; adds: number; dels: number; lines: DiffLine[] };

/** `git diff` output split per file, with + and − counts. */
export function splitDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | null = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = / b\/(.+)$/.exec(line);
      cur = { path: m ? m[1] : line.slice(11), adds: 0, dels: 0, lines: [] };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('+++ ') || line.startsWith('--- ')) {
      const m = /^\+\+\+ b\/(.+)$/.exec(line);
      if (m) cur.path = m[1];
      continue;
    }
    if (/^(index |new file mode|deleted file mode|similarity index|rename from|rename to|old mode|new mode|Binary files)/.test(line)) {
      if (line.startsWith('Binary files')) cur.lines.push({ kind: 'meta', text: 'Binary file' }); // i18n-ignore: translated where shown (SidePane.tsx)
      continue;
    }
    if (line.startsWith('@@')) cur.lines.push({ kind: 'hunk', text: line });
    else if (line.startsWith('+')) {
      cur.adds++;
      cur.lines.push({ kind: 'add', text: line.slice(1) });
    } else if (line.startsWith('-')) {
      cur.dels++;
      cur.lines.push({ kind: 'del', text: line.slice(1) });
    } else if (line.startsWith('\\')) continue;
    else if (line || cur.lines.length) cur.lines.push({ kind: 'ctx', text: line.slice(1) });
  }
  for (const f of files) while (f.lines.length && f.lines[f.lines.length - 1].kind === 'ctx' && !f.lines[f.lines.length - 1].text) f.lines.pop();
  return files;
}

/** The word for a git status code. */
export function statusWord(s: string): string {
  if (s === '??') return 'New';
  if (s.includes('A')) return 'Added';
  if (s.includes('D')) return 'Deleted';
  if (s.includes('R')) return 'Renamed';
  if (s.includes('U')) return 'Conflict';
  return 'Changed';
}

export const humanSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
