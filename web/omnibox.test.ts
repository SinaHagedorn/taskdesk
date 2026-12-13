import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bare, HISTORY_MAX, siteEntries, inlineFor, looksLikeUrl, matches, recordVisit, setTitle, suggestions, type HistEntry } from './omnibox.ts';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const e = (url: string, title = '', visits = 1, typed = 0, ago = 0): HistEntry => ({ url, title, visits, typed, last: NOW - ago * DAY });

test('a visit is remembered once per page, newest first, typed visits counted', () => {
  let h: HistEntry[] = [];
  h = recordVisit(h, 'https://github.com/', 'GitHub', NOW - 10);
  h = recordVisit(h, 'https://example.com/a', 'A', NOW - 5);
  h = recordVisit(h, 'https://github.com/#top', '', NOW, true);
  assert.deepEqual(h.map((x) => x.url), ['https://github.com/', 'https://example.com/a']);
  assert.equal(h[0].visits, 2);
  assert.equal(h[0].typed, 1);
  assert.equal(h[0].title, 'GitHub', 'an empty title keeps the old one');
});

test('blank tabs, settings and data pages are not remembered', () => {
  for (const u of ['about:blank', 'chrome://newtab/', 'data:text/html,x', 'javascript:alert(1)', 'file:///etc/passwd']) assert.deepEqual(recordVisit([], u, '', NOW), [], u);
});

test('a full history drops its least useful page', () => {
  const full = Array.from({ length: HISTORY_MAX }, (_, i) => e(`https://s${i}.example.com/`, '', 5, 0, 1));
  full[777] = e('https://old.example.com/', '', 1, 0, 400);
  const h = recordVisit(full, 'https://new.example.com/', '', NOW);
  assert.equal(h.length, HISTORY_MAX);
  assert.ok(!h.some((x) => x.url === 'https://old.example.com/'));
  assert.equal(h[0].url, 'https://new.example.com/');
});

test('the title comes later', () => {
  const h = setTitle([e('https://a.example.com/x')], 'https://a.example.com/x#y', 'Hello');
  assert.equal(h[0].title, 'Hello');
});

test('every word must be in the address or the title; typed and recent pages rank first', () => {
  const h = [e('https://docs.example.com/guide', 'User guide', 1, 0, 60), e('https://github.com/taskdeskdev/taskdesk', 'taskdesk repo', 3, 2, 1), e('https://news.example.com/', 'News', 9, 0, 0)];
  assert.deepEqual(matches(h, 'git task', NOW).map((x) => x.url), ['https://github.com/taskdeskdev/taskdesk']);
  assert.deepEqual(matches(h, 'guide user', NOW).map((x) => x.url), ['https://docs.example.com/guide']);
  assert.deepEqual(matches(h, 'zzz', NOW), []);
  const two = [e('https://a.example.com/', 'Example A', 1, 0, 100), e('https://b.example.com/', 'Example B', 2, 3, 1)];
  assert.equal(matches(two, 'example', NOW)[0].url, 'https://b.example.com/');
});

test('the address that starts with the input completes inline; titles never do', () => {
  const top = e('https://www.github.com/taskdeskdev', 'GitHub');
  assert.equal(inlineFor(top, 'git'), 'github.com/taskdeskdev');
  assert.equal(inlineFor(top, 'GIT'), 'GIThub.com/taskdeskdev', 'the typed letters keep their case');
  assert.equal(inlineFor(top, 'hub'), '');
  assert.equal(inlineFor(top, 'git '), '', 'a space: words, no completion');
  assert.equal(inlineFor(top, 'github.com/taskdeskdev'), '', 'nothing left to add');
  assert.equal(inlineFor(undefined, 'git'), '');
  assert.equal(bare('https://www.example.com/'), 'example.com');
});

test('an address opens, words search', () => {
  for (const u of ['example.com', 'https://x.y', 'localhost:5173', 'a.b.c/d?e', '10.0.0.1:80']) assert.ok(looksLikeUrl(u), u);
  for (const w of ['hello world', 'taskdesk', 'what is 1.5']) assert.ok(!looksLikeUrl(w), w);
});

test('rows: what was typed first, then open tabs, then history without the tabs again', () => {
  const h = [e('https://github.com/a', 'Repo A', 2), e('https://github.com/b', 'Repo B', 1)];
  const tabs = [{ id: 't1', url: 'https://github.com/a', title: 'Repo A' }, { id: 't2', url: 'about:blank', title: '' }];
  const rows = suggestions('github', h, tabs, NOW);
  assert.deepEqual(rows.map((r) => [r.kind, r.url]), [['search', 'github'], ['tab', 'https://github.com/a'], ['history', 'https://github.com/'], ['history', 'https://github.com/b']]);
  assert.equal(rows[1].tab, 't1');
  assert.equal(suggestions('github.com/b', h, [], NOW)[0].kind, 'url');
  assert.deepEqual(suggestions('  ', h, tabs, NOW), []);
});

test('a site whose name starts with the input comes first, with its visits added up', () => {
  const h = [e('https://github.com/a/b/settings', 'Settings', 3, 1), e('https://github.com/login', 'Sign in', 2, 0), e('https://gitlab.example.com/x', 'X', 1)];
  const top = matches(h, 'git', NOW)[0];
  assert.equal(top.url, 'https://github.com/');
  assert.equal(top.visits, 5);
  assert.equal(inlineFor(top, 'git'), 'github.com');
  assert.deepEqual(siteEntries(h, 'git hub'), [], 'words: no site entry');
  assert.deepEqual(siteEntries(h, 'github.com/a'), [], 'a path: no site entry');
});
