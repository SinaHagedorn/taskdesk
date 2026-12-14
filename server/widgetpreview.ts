// A `widget` page (the agent's widget tool, a chat event) as a page of the preview: its own address (preview.ts
// `widgetPreviewUrl`), kept in the task's Preview list (`Task.previews`) like a file the agent opened, so it opens in
// the side panel, comes back from the list and has the preview's tools (address bar, pick, screenshot). A newer
// version of the same title takes the older one's place in the list.
import { getEvents, getTask, patchEvent, updateTask, addPreview } from './store.ts';
import { widgetPreviewUrl } from './preview.ts';

/** The address of a widget event's page, or null when the task has no such widget. `keep`: put it into the task's
 *  Preview list too (the owner's own view; a teammate who only reads gets the address alone). */
export function widgetPreview(taskId: string, eventId: string, keep = true): string | null {
  const t = getTask(taskId);
  const ev = getEvents(taskId).find((e) => e.id === eventId) as { id: string; kind: string; act?: string; html?: string; title?: string; url?: string } | undefined;
  if (!t || !ev || ev.kind !== 'activity' || ev.act !== 'widget' || !ev.html) return null;
  const url = widgetPreviewUrl(t, ev.id);
  if (ev.url !== url) patchEvent(taskId, ev.id, { url });
  if (keep) {
    const title = ev.title ?? 'Visual';
    const base = url.slice(0, url.lastIndexOf('/') + 1);
    const rest = (t.previews ?? []).filter((p) => p.url === url || !(p.url.startsWith(base) && p.label === title));
    updateTask(taskId, { previews: addPreview(rest, url, title, Date.now()) });
  }
  return url;
}
