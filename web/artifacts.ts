// The Artifacts tab of a task (top of the details panel, like Conductor's Artifacts tab next to the chat): every
// thing the session made that one wants to look at again, as tiles, newest first. Pages the agent showed with
// `widget` (one tile per title, its versions inside), pages it opened in the preview, images and videos, and pull
// requests. Pure, tested in web/artifacts.test.ts; drawn by web/Artifacts.tsx.
import { previewName } from './previews.ts';
import { t } from './i18n.ts';
import { widgetVersions, type WidgetVersion } from './widget.ts';

export type ArtifactItem =
  | { kind: 'page'; key: string; title: string; versions: WidgetVersion[]; at: number }
  | { kind: 'preview'; key: string; title: string; url: string; at: number }
  | { kind: 'media'; key: string; title: string; path: string; video: boolean; at: number }
  | { kind: 'pr'; key: string; title: string; url: string; repo: string; number: number; at: number };

type Ev = { id: string; at: number; kind: string; act?: string; title?: string; html?: string; aspect?: string; hidden?: unknown; links?: { url: string; label: string }[]; media?: string[]; text?: string; summary?: string };

const PR_RE = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g;
const MEDIA_RE = /\.(mp4|webm|mov|png|jpe?g|gif|webp)$/i;
const VIDEO_RE = /\.(mp4|webm|mov)$/i;

/** The tiles for one task: its events and the previews kept on it. */
export function collectArtifacts(events: Ev[], previews: { url: string; label: string; at: number }[] = []): ArtifactItem[] {
  const out = new Map<string, ArtifactItem>();
  const put = (it: ArtifactItem) => {
    if (!out.has(it.key)) out.set(it.key, it);
  };
  const shown = events.filter((e) => !e.hidden);
  for (const e of shown) {
    if (e.kind === 'activity' && e.act === 'widget' && e.html) {
      const title = e.title ?? 'Visual';
      const key = `w:${title}`;
      if (!out.has(key)) {
        const versions = widgetVersions(shown, title);
        out.set(key, { kind: 'page', key, title, versions, at: versions[versions.length - 1]?.at ?? e.at });
      }
    }
    if (e.kind === 'ask' || e.kind === 'done') {
      for (const path of e.media ?? []) if (MEDIA_RE.test(path)) put({ kind: 'media', key: `m:${path}`, title: path.split('/').pop() ?? path, path, video: VIDEO_RE.test(path), at: e.at });
    }
    const texts = [e.text, e.summary, ...(e.links ?? []).map((l) => l.url)];
    for (const t of texts) {
      for (const m of (t ?? '').matchAll(PR_RE)) {
        const url = m[0];
        put({ kind: 'pr', key: `p:${url}`, title: `${m[1].split('/')[1]} #${m[2]}`, url, repo: m[1], number: Number(m[2]), at: e.at });
      }
    }
  }
  for (const p of previews) put({ kind: 'preview', key: `v:${p.url}`, title: previewName(p), url: p.url, at: p.at });
  return [...out.values()].sort((a, b) => b.at - a.at);
}

/** The small line under a tile's title, like Conductor's "v1", "PNG", "#2583". */
export function artifactMeta(it: ArtifactItem): string {
  if (it.kind === 'page') return it.versions.length > 1 ? `v${it.versions.length} · ${t('Page')}` : t('Page');
  if (it.kind === 'preview') return t('Preview');
  if (it.kind === 'media') return (it.path.split('.').pop() ?? '').toUpperCase();
  return t('Pull request');
}
