// ⌘K in the Inbox (web/inboxcommands.ts): the commands for the selected conversation, each with its key, and the
// hand-over of a command from the list to the thread it opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inboxCommands, queueAct, takeAct } from "./inboxcommands.ts";
import type { InboxSource, InboxThread } from "./inbox-rules.ts";

const src = (id: string, channel: string, connector?: string) => ({ id, channel, connector, account: `${id}@example.com`, level: 1, addedAt: 0, styleState: "none" }) as InboxSource;
const thread = (o: Partial<InboxThread>) => ({ id: "t1", source: "g", ext: "x", people: ["Jane"], subject: "Plan", messages: [], state: "needs", updatedAt: 0, url: "https://mail.google.com/x", ...o }) as InboxThread;

test("a mail: every command with its key, star or unstar, read or unread, Open in Gmail", () => {
  const sources = [src("g", "email", "google-a"), src("s", "slack", "slack-a")];
  const c = inboxCommands({ thread: thread({ unread: true }), open: true, starred: true, sources });
  const keyed = Object.fromEntries(c.filter((x) => x.keys).map((x) => [x.act, x.keys]));
  assert.deepEqual(keyed, { done: "E", snooze: "H", reply: "R", all: "↵", forward: "F", star: "S", label: "L", trash: "#", read: "U", open: "⇧O", compose: "C" });
  assert.equal(c.find((x) => x.act === "star")?.label, "Unstar");
  assert.equal(c.find((x) => x.act === "open")?.label, "Open in Gmail");
  assert.ok(!c.some((x) => x.act === "search"), "no search inside a thread");
  assert.ok(c.some((x) => x.act === "source:s") && c.some((x) => x.act === "source:all") && c.some((x) => x.act === "view:done"));
});

test("Slack: no mail-only commands; no Gmail channel: no New mail; nothing selected: only the list's", () => {
  const sources = [src("s", "slack", "slack-a")];
  const c = inboxCommands({ thread: thread({ source: "s", url: "https://x.slack.com/a" }), open: false, sources });
  assert.deepEqual(c.filter((x) => x.keys).map((x) => x.act), ["done", "snooze", "reply", "unread", "open", "search"]);
  assert.equal(c.find((x) => x.act === "open")?.label, "Open in Slack");
  const none = inboxCommands({ thread: null, open: false, sources: [src("g", "email", "google-a")] });
  assert.deepEqual(none.map((x) => x.act), ["compose", "search", "view:inbox", "view:done", "view:snoozed", "view:channels"]);
  assert.deepEqual(inboxCommands(null), []);
});

test("queueAct / takeAct: only for that thread, waits until ready, once", () => {
  queueAct("t1", "star");
  assert.equal(takeAct("t2"), null);
  assert.equal(takeAct("t1", () => false), null, "labels not read yet");
  assert.equal(takeAct("t1"), "star");
  assert.equal(takeAct("t1"), null);
});
