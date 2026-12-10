---
paths:
  - "web/InboxPage.tsx"
  - "web/public/channels/**"
  - "server/inboxsync.ts"
  - "kit/lib/inboxsync.mjs"
  - "server/inbox.ts"
  - "server/routes/inbox.ts"
  - "web/inbox-rules.ts"
  - "server/inbox.test.ts"
  - "web/inbox-rules.test.ts"
  - "kit/test/inboxsync.test.mjs"
---

The Inbox (docs/inbox.md): every message other people send the person, in one list like Superhuman (`#/inbox`, G M; `web/InboxPage.tsx`, channel logos in `web/public/channels/`): a conversation opens with its whole thread (mail thread, Slack sub-threads nested, plain chats as far back as known) and the chat of its own agent beside it. Taskdesk reads Gmail and Slack itself in code every 2 minutes with the person's own connector sign-ins, no agent or model call (`server/inboxsync.ts`, `kit/lib/inboxsync.mjs` run as the person, a cursor per channel in `source.sync`, `POST /api/inbox/sync`, `GET /api/inbox/connectors` for one-click channels; `TASKDESK_INBOX_SYNC=off`); other channels can be filled through `POST /api/inbox/threads` (`server/inbox.ts`, `server/routes/inbox.ts`, rules in `web/inbox-rules.ts`). Send on Gmail and Slack sends the approved text in code too (`sendInCode`, Gmail reply-all in the same thread, Slack always as a thread reply); other channels through the conversation's agent. Each conversation's agent sorts it (Needs you, Draft ready, Handled, FYI, Done) by the person's sorting rules (`rules`, `POST /api/inbox/rules`, person only) and its memory; The Inbox mirrors the mailbox both ways: Done, snooze, read and unread go to Gmail in code (Slack: read), and the Gmail inbox (archived, back, read) comes back with every sync (`mirrorActions`, `mirrorInCode`, `applyMirror`). The list is one thin line per conversation, a thread is a Superhuman-style stack (`foldThread`). A row whose session the person wrote to (`listed`) shows that session's own row mark (`RowMark`, `markOf` from App's `inboxMark`): the wave while it works, "?" when it is their turn, the same as in the task lists; untouched sessions show none. Each conversation has its own session (`thread.task`, `channel: 'inbox'`, hidden from the lists, no push or orchestrator): a new incoming message starts it at once on a cheaper model (`draftModel`, Sonnet on Claude; `auto` in inbox.json, Channels and style › Drafts on their own), it researches and writes the draft or says what it needs (`waits`), and its reasoning is its chat; Send goes to it and it sends only the exact text (`sendNote`, then `/sent`). Each channel has its own writing-style profile, studied in a session of its own when the channel is added (`styleStudyPrompt`, fixed `STYLE_SECTIONS`) and given to each conversation's agent (`inboxThreadNote` in `prompts.ts`, `inboxAppend` in `runner.ts`). Tests `server/inbox.test.ts`, `web/inbox-rules.test.ts`, `kit/test/inboxsync.test.mjs`.

See also (notes that name the same files; read them before you change shared rules): `cards-web`.
