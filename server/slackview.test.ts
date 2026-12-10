import assert from 'node:assert/strict';
import test from 'node:test';
import { slackForView } from './slackview.ts';

test('slackForView: avatars, app icons and custom emoji go through the proxy; other addresses drop', () => {
  const sign = (a: string) => `/mailimg/sig/${a.length}`;
  const v = slackForView(
    {
      ok: true,
      people: { U1: { name: 'Ana', avatar: 'https://avatars.slack-edge.com/a.png' }, U2: { name: 'Bo', avatar: 'http://x.example/a.png' } },
      emoji: { party: 'https://emoji.slack-edge.com/T1/party/1.gif', bad: 'javascript:alert(1)' },
      messages: [
        { id: '1.0', mine: false, at: 1000, text: 'hi', icon: 'https://example.com/i.png', files: [{ id: 'F1', name: 'a.png', image: 'data:image/png;base64,AAAA' }, { id: 'F2', name: 'b.svg', image: 'data:image/svg+xml;base64,AAAA' }], attachments: [], reactions: [] },
      ],
    },
    sign,
  );
  assert.equal(v.people!.U1.avatar, '/mailimg/sig/36');
  assert.equal(v.people!.U2.avatar, undefined);
  assert.deepEqual(Object.keys(v.emoji!), ['party']);
  assert.equal(v.messages![0].icon, '/mailimg/sig/25');
  assert.equal(v.messages![0].files[0].image, 'data:image/png;base64,AAAA');
  assert.equal(v.messages![0].files[1].image, undefined);
  assert.deepEqual(slackForView({ ok: false, error: 'x' }, sign), { ok: false, error: 'x' });
});
