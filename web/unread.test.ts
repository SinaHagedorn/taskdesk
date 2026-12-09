import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNREAD_FROM, boldRow, isUnread } from './unread.ts';

const later = UNREAD_FROM + 1000;
test('old tasks count as read', () => assert.equal(isUnread({ viewAt: UNREAD_FROM - 5 }, ''), false));
test('news after the start is unread', () => assert.equal(isUnread({ viewAt: later }, ''), true));
test('seen after the news is read', () => assert.equal(isUnread({ viewAt: later, seen: { '': later + 1 } }, ''), false));
test('news after seen is unread again', () => assert.equal(isUnread({ viewAt: later + 5, seen: { '': later } }, ''), true));
test('marked unread stays unread', () => assert.equal(isUnread({ viewAt: 1, seen: { '': -1 } }, ''), true));
test('each person has their own', () => assert.equal(isUnread({ viewAt: later, seen: { a: later + 1 } }, 'b'), true));
test('a working task is bold too', () => assert.equal(isUnread({ viewAt: later, busy: true }, ''), true));
test('archived and chat tasks are never bold', () => {
  assert.equal(isUnread({ viewAt: later, status: 'archived' }, ''), false);
  assert.equal(isUnread({ viewAt: later, channel: 'whatsapp' }, ''), false);
});
test('the open row stays plain while its news shows', () => assert.equal(boldRow({ viewAt: later }, '', true), false));
test('the open row turns bold when the person marks it unread', () => assert.equal(boldRow({ viewAt: 1, seen: { '': -1 } }, '', true), true));
test('other unread rows are bold', () => assert.equal(boldRow({ viewAt: later }, '', false), true));
test('read rows are never bold', () => assert.equal(boldRow({ viewAt: later, seen: { '': later + 1 } }, '', false), false));
