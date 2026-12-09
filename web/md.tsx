import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { SHELL_LANGS, commandOf, langOf, shellTokens } from './shellblock.ts';
import { copyLine } from './copyline.ts';
import { t as tr, useLang } from './i18n.ts';

marked.setOptions({ gfm: true, breaks: true });
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noreferrer');
  }
});

// A copy button on every code block. Added after sanitizing (our own fixed markup), clicks are handled on the wrapper.
const COPY_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>';
const RUN_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
const codeRun = () => { const l = tr('Run in a terminal'); return `<button type="button" class="code-run" data-tip="${l}" aria-label="${l}">${RUN_SVG}</button>`; };
const codeCopy = (label = tr('Copy code')) => `<button type="button" class="code-copy" data-tip="${label}" aria-label="${label}">${COPY_SVG}</button>`;

function flash(el: Element, tip: string) {
  el.classList.add('done');
  el.setAttribute('data-tip', tr('Copied'));
  setTimeout(() => {
    el.classList.remove('done');
    el.setAttribute('data-tip', tip);
  }, 1200);
}

/** Colors a shell block's lines (shellblock.ts) with spans built from text nodes, so nothing becomes markup. */
function colorShell(code: Element) {
  const lines = (code.textContent ?? '').split('\n');
  code.textContent = '';
  lines.forEach((line, i) => {
    if (i) code.appendChild(document.createTextNode('\n'));
    for (const tok of shellTokens(line)) {
      if (!tok.k) code.appendChild(document.createTextNode(tok.t));
      else {
        const s = document.createElement('span');
        s.className = `sh-${tok.k}`;
        s.textContent = tok.t;
        code.appendChild(s);
      }
    }
  });
}

// A click on a code block's button copies the block; a click on inline code copies that code (not while text is selected).
function onCodeCopy(e: React.MouseEvent<HTMLDivElement>, onRun?: (command: string) => void) {
  const target = e.target as HTMLElement;
  const run = target.closest('.code-run');
  if (run && onRun) {
    const code = run.closest('pre')?.querySelector('code');
    const cmd = commandOf(code?.textContent ?? '', langOf(code?.getAttribute('class')));
    if (cmd) onRun(cmd);
    return;
  }
  const btn = target.closest('.code-copy');
  if (btn) {
    // A code block's button sits in its <pre>; a copy line's button sits in its .copy-line (no <pre> there).
    const box = btn.closest('pre') ?? btn.closest('.copy-line');
    const code = box?.querySelector('code') ?? box;
    const text = (code?.textContent ?? '').replace(/\n$/, '');
    void navigator.clipboard.writeText(text).then(() => flash(btn, btn.closest('.copy-line') ? tr('Copy') : tr('Copy code')));
    return;
  }
  const inline = target.closest('code');
  if (!inline || inline.closest('pre') || inline.closest('a')) return;
  if ((window.getSelection()?.toString() ?? '') !== '') return;
  void navigator.clipboard.writeText(inline.textContent ?? '').then(() => flash(inline, tr('Click to copy')));
}

/** A paragraph or list item that is only `code` (+ "(note)"): its own line with a Copy button (copyline.ts). Built with DOM calls, no HTML. */
function toCopyLine(el: Element) {
  let src = '';
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) src += n.textContent ?? '';
    else if (n instanceof Element && n.tagName === 'CODE') src += `\`${n.textContent ?? ''}\``;
    else return;
  }
  const line = copyLine(src);
  if (!line) return;
  const box = document.createElement('span');
  box.className = 'copy-line';
  const code = document.createElement('code');
  code.textContent = line.code;
  box.appendChild(code);
  if (line.note) {
    const note = document.createElement('span');
    note.className = 'copy-note';
    note.textContent = line.note;
    box.appendChild(note);
  }
  box.insertAdjacentHTML('beforeend', codeCopy(tr('Copy')));
  el.replaceChildren(box);
}

/** `onRun`: shell blocks (```bash, sh, zsh, console) get a Run button that hands their command to it. */
export function Md({ text, className, onRun }: { text: string; className?: string; onRun?: (command: string) => void }) {
  const runs = !!onRun;
  const [lang] = useLang();
  const html = useMemo(
    () => {
      // Add the copy button to the sanitized DOM, not to the HTML string (a "<pre>" inside text stays text).
      const frag = DOMPurify.sanitize(marked.parse(text, { async: false }) as string, { RETURN_DOM_FRAGMENT: true }) as DocumentFragment;
      for (const pre of frag.querySelectorAll('pre')) {
        const code = pre.querySelector('code');
        const shell = !!code && SHELL_LANGS.has(langOf(code.getAttribute('class')));
        if (shell && code) colorShell(code);
        pre.insertAdjacentHTML('afterbegin', shell && runs ? `<span class="code-btns">${codeRun()}${codeCopy()}</span>` : codeCopy());
        if (shell) pre.classList.add('shell');
      }
      for (const el of frag.querySelectorAll('p, li')) toCopyLine(el);
      for (const code of frag.querySelectorAll('code')) if (!code.closest('pre') && !code.closest('a') && !code.closest('.copy-line')) code.setAttribute('data-tip', tr('Click to copy'));
      const box = document.createElement('div');
      box.appendChild(frag);
      return box.innerHTML;
    },
    // biome-ignore lint/correctness/useExhaustiveDependencies: lang re-renders the button labels
    [text, runs, lang],
  );
  // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized above
  return <div className={`md ${className ?? ''}`} onClick={(e) => onCodeCopy(e, onRun)} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function ago(ts: number) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return tr('now');
  if (s < 3600) return tr('{n}m', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('{n}h', { n: Math.floor(s / 3600) });
  return tr('{n}d', { n: Math.floor(s / 86400) });
}

export function duration(ms: number) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export const folderName = (p: string) => p.split('/').filter(Boolean).slice(-1)[0] ?? p;
export const tildify = (p: string) => p.replace(/^\/Users\/[^/]+/, '~');

/** Token counts (the panel's Context row, a compaction row): 412k, 1.0M. */
export const kTok = (x: number) => (x >= 1_000_000 ? `${(x / 1_000_000).toFixed(1)}M` : `${Math.round(x / 1000)}k`);
