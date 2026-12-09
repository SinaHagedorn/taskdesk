# The Inbox

One list for every message other people send the person (mail, Slack, Telegram, WhatsApp, LinkedIn, …), with the whole conversation and the agent next to it. Like Superhuman: a list, ↵ opens a conversation, its whole thread in the middle, the chat of that conversation's own agent on the right.

- Page: `#/inbox` (G M, sidebar "Inbox" with the count of conversations that need the person; each channel chip counts every conversation its Inbox list shows, FYI too, `sourceCounts`), `#/inbox/<thread>` for one conversation. `web/InboxPage.tsx`.
- Store: `server/inbox.ts`, one file per person (`<data>/people/<id>/inbox.json`, single-user `<data>/inbox.json`). API: `server/routes/inbox.ts`. Pure rules shared by both: `web/inbox-rules.ts`. Tests `server/inbox.test.ts`.

## Sync

Taskdesk reads the channels itself, in code: no agent and no model call fills the Inbox (`server/inboxsync.ts`, the reading in `kit/lib/inboxsync.mjs`, `taskdesk inbox-sync`). It works for everyone who connects Gmail or Slack under Connectors, with nothing else to set up.

- Every 2 minutes (`TASKDESK_INBOX_SYNC_MS`; `TASKDESK_INBOX_SYNC=off` turns it off), and at once when a channel is added or on Sync now (`POST /api/inbox/sync`), each person's mail and Slack channels are read with their own connectors' sign-ins. On a shared server the kit runs as the person (`kitJson`), so it reads only their token files and keys.
- Gmail (a connector of recipe `google`): the connector's token file gives an access token; the Gmail API's history since the channel's cursor (the first run: the inbox of the last 3 days) names the threads with new mail, which are read whole. Promotions and Social stay out; Updates, Forums, `no-reply` senders and mail with `List-Unsubscribe` come in as FYI (`auto`) and start no session.
- Slack (recipe `slack`): direct messages, group DMs and mentions of the person since the cursor (`search.messages`), each with its whole thread (`conversations.replies`) or the recent DM history. The person's own messages count too, in conversations the Inbox already has (`known`): a reply written in Slack itself shows in the Inbox at the next sync, and the thread goes to Done (see Answered). A DM also reads the sub-thread replies of its 3 newest messages (`DM_THREADS`; Slack's history leaves them out), so an answer given in a thread under a DM message shows there and counts.
- A catch-up starts no sessions: the first run of a channel, a cursor Gmail no longer knows, and more new mail or Slack messages than one run reads (a long outage) bring the newest threads in as history (`catchup`); they get no turn at once. A normal run starts at most 5 sessions (`MAX_SESSIONS`); the rest wait the same way. The backlog (`backlogOf` in `server/inboxsync.ts`): every sync gives the newest open conversations that never had their agent (catch-up, mirrored in from the Gmail inbox, a full run) a turn in the room left, at most 5 turns running at a time, so every open conversation gets sorted (archived by the sorting rules, FYI, or researched and drafted); FYI ones only get a sorting turn. Only while drafts on their own are on, never on a read-only channel. The cursor never moves past messages a run did not read (Slack also looks 5 minutes back, its search index lags), and a thread that could not be written keeps the old cursor.
- Done by the person (the Done button, E) also archives the conversation's session (`archiveSession` in `server/routes/inbox.ts`; it stops first if it still works). Back from Done, or the conversation's next message, brings the same session back with its history. An agent sorting to Done leaves its own session alone.
- A message a conversation's agent sends itself (the person told it to in its chat, or the channel's level lets it) shows at once: the agent reports it with `POST /api/inbox/threads/:id/sent {text, messageId?}` (no draft needed), which adds it as the person's message and marks the thread Handled. When the sync later reads the channel's own copy, the copy replaces it (same id, or a `sent-…` copy with the same words within 15 minutes, `isSentCopy`). As a backstop, an agent's update to a thread (or a `/sent`) reads the channels again after 5 and 40 seconds (`syncSoon`), so a send the agent did not report shows within a minute, not 2.
- Agents cannot start a sync (403), and a channel an agent adds waits for the next run. An Inbox agent of before (`agent` in inbox.json) gets one message to stop filling the Inbox, and the field goes.
- Each channel keeps its cursor and last result in `source.sync` (`{cursor, at, ok, error?, unsupported?}`); Channels and style shows "Read 2 min ago" or why it could not read (signed out, no connector). A connector the kit has no adapter for is not asked again until the channel's connector changes.
- Empty Inbox: `GET /api/inbox/connectors` lists the person's Gmail and Slack connectors not added yet; one click adds each.
- Other channels (Telegram, WhatsApp, …) can still be filled through `POST /api/inbox/threads` by an agent or a script of the person's own; Taskdesk does not read them yet.

## One agent per conversation

Every conversation has its own session (`thread.task`, a task with `channel: 'inbox'`: hidden from the task lists, no push, no orchestrator; its turn ends back in Needs you of the Inbox, not of the task list).

- When a sync brings a new message from someone else, Taskdesk starts that conversation's session (or sends to it) at once: it researches the message (files, mail, calendar, earlier threads, with the person's connectors) and writes a draft, or says with `waits` what it needs from the person (`research` in `routes/inbox.ts`; the row shows "Researching" meanwhile). Its reasoning is its chat, which the right pane shows.
- Its prompt is `inboxThreadNote`: the thread, the rules for drafts and Send, the level, and that channel's style profile.
- Automatic drafts: on by default, on a cheaper model (`draftModel`: Sonnet on Claude; on other providers a mini/flash/haiku-type model; OpenRouter's cheap open model). The person changes it in Channels and style ("Drafts on their own": on/off, provider and model; `POST /api/inbox/auto`, the person only). Off: a session starts only on "Draft it for me" (`POST /api/inbox/threads/:id/research`) or "Just open a chat" (`…/session`).
- Level 0 (read only) channels get no automatic research.

## Threads

The agent keeps one thread per conversation, with **every message it knows**, not only the newest:

- `POST /api/inbox/threads {source, ext, subject?, url?, people?, summary?, state?, draft?, messages[]}`: upsert by `source` + `ext` (the channel's own conversation id). Messages merge by `id`, oldest first; `at` in ms (seconds are taken as seconds). `fromMe` marks the person's own messages.
- Mail: the whole mail thread. Slack: the channel's messages plus sub-thread replies with `reply` = the id of the message they answer (the page nests them under it). Channels without threads (Telegram, WhatsApp, SMS): the continuous chat as far back as the agent has it.
- A new message from someone else opens a Done or Handled thread again (Needs you, unread).
- Answered: a conversation whose newest message is the person's own (sent from here, from Gmail or from Slack) goes to Done at the next sync and is archived in Gmail (Slack: marked read), like Superhuman (`answeredToDone` in `server/inbox.ts`). The other side's next message brings it back.
- A conversation's session is hidden from the task lists until the person writes in it there; then it shows in Active like any task (`Task.listed`, `isHiddenTask` in `server/store.ts`).
- A whole Slack DM (not one sub-thread) opens on the newest message from the other side, marked as the message the reply goes to; everything before it folds into one "Show N earlier messages" line (`focusDm` in `web/inbox-rules.ts`). Its agent drafts only for that message, as a reply in its thread, and names an older message that still needs an answer in its reasoning.
- Each conversation's agent works only on its own thread (`inboxThreadNote`): other messages it finds have their own conversation and agent.
- States: `needs` (the person must decide), `draft` (a reply waits), `handled` (the agent did it), `fyi`, `done`. Snooze: `snoozeUntil`; it comes back by itself.
- The Inbox mirrors the real mailbox, both ways (like Superhuman):
  - What the person (or an agent) does here happens there too, in code (`mirrorActions` + `mirrorInCode` in `server/inboxsync.ts`, `mirrorAction` in the kit): Gmail: Done archives the thread (label INBOX off), back from Done puts it in again, a snooze archives it until it ends (Gmail's own snooze has no API), read and unread set UNREAD. Slack: reading or closing a conversation marks it read (`conversations.mark`). Other channels: nothing.
  - What happens in Gmail shows here: every sync lists the Gmail inbox (`in:inbox`, and which of it is unread). A thread archived in Gmail is Done here, one moved back into the Gmail inbox opens again, read and unread follow Gmail, and threads in the Gmail inbox the Inbox does not know yet are read in as history (no turn at once, the backlog gives them one; one the person wrote last as Handled). The whole inbox is mirrored, also the Promotions and Social tabs (as automatic mail). `applyMirror` in `server/inbox.ts`; a thread Taskdesk changed in Gmail in the last 3 minutes is left alone (`mirroredAt`, `MIRROR_QUIET`; a Gmail call that failed clears it, so the next sync shows the mailbox as it is), a list that is not whole (more than 500 threads) archives nothing and changes no read state. Slack: only direct messages are marked read (in a channel it would mark the whole channel). Sorting turns for automatic mail: at most 80 a day per person (`SORTING_PER_DAY`); the rest waits in FYI.

## Sorting

Each conversation's agent decides where it belongs, every time it works on it: Needs you, Draft ready, Handled, FYI or Done (archived). It goes by the conversation, the person's **sorting rules** and its memory (lessons from the person's corrections).

- Sorting rules: one text per person (`rules` in inbox.json; Inbox › Channels and style › Sorting rules; `POST /api/inbox/rules`, the person only: a mail an agent read must never change what gets archived). `inboxThreadNote` gives them to every conversation's agent.
- Automatic mail (notifications, newsletters, mail with List-Unsubscribe) lands in FYI without a session; with sorting rules it gets a short sorting turn (`triageText`: FYI or Done, a draft only when it really needs one).

## The page

- The list: one thin line per conversation (channel logo, sender, a pill only when something is going on, subject, the summary in gray, time; ✓ and snooze on hover), grouped Needs you, Drafts ready, Handled by the agent, FYI.
- A conversation: the subject big on top, the messages as one stack like Superhuman (`foldThread` in `web/inbox-rules.ts`: the newest message and the ones not answered yet open, older ones one line each, a long run folded into "N more messages"; chats show every message), and the draft right under it as the reply (To, the text, Send ⌘↵, Shorter, More formal, Other changes).

## Drafts and Send

- The agent writes a draft (`draft: {text, note?, to?}`); `note` says in one line what it used.
- Once the person edited a draft, the agent's next upsert does not replace it (only with `replace: true`).
- Send is the person's: `POST /api/inbox/threads/:id/send` (403 for agents).
- Gmail and Slack (a channel with a connector): Taskdesk sends the approved text itself, in code, exactly as it stands, no model call (`sendInCode` in `server/inboxsync.ts`, `sendReply` in `kit/lib/inboxsync.mjs`, run as the person with their own connector sign-in, like the sync). Gmail: a reply to all in the same Gmail thread (To: the Reply-To, else the From, of the newest message from someone else; Cc: its other To and Cc, without the person; `Re:` subject, `In-Reply-To` and `References`; the draft's `to` is never used here: the person approves the text, not an address). The answer of the send route is the thread: sent (the message shows in it) or "Not sent" with the reason and Send again. Exactly once: a second Send while one runs is refused and nobody changes a draft that is being sent; a timeout or a 5xx after the request left (and a send stopped by a restart, after 5 minutes) says "Not sure it went out, check the conversation" instead of a plain failure.
- Other channels: Taskdesk tells the conversation's agent to send exactly that text in the same conversation (`sendNote`); the agent reports with `POST …/sent {messageId, url}` or `{error}`.
- Slack: every reply is a thread reply, never a new top-level message. `slackReplyTarget` (`web/inbox-rules.ts`) picks the thread: the one of the newest message from someone else (its root when it is a reply); a thread without it is not sent.
- Level per channel: 0 read only, 1 drafts (default), 2 the agent sends routine replies itself (confirmations, scheduling, thanks), 3 it sends replies itself. What it sent goes into the thread (`fromMe`, state `handled`).

## Writing style per channel

People write differently in mail and in Slack, so every channel (channel + account) has its own **style profile**.

- When a channel is added (`POST /api/inbox/sources`), Taskdesk starts a session of its own ("Writing style · …", on the draft model) to study the person's style there (`styleStudyPrompt`): read about 40 of the person's own sent messages in exactly that channel and account, then save a profile with the fixed sections of `STYLE_SECTIONS` (language, address, greeting and sign-off, length, tone, punctuation, phrases, never does, examples) with `POST /api/inbox/sources/:id/style {style, samples}` or `{error}`.
- "Study again" asks again; the person can edit the profile (Channels and style). An edit by the person is marked `by: person`.
- Every draft for that channel follows its profile: it is in the prompt of each conversation's agent on every turn.

## Keys

J/K move, ↵ opens, ⌘↵ sends the draft, R edits it, A asks the conversation's agent (focuses its reply box), E done, H snooze (1–4), Esc back.
