import { test } from "node:test";
import assert from "node:assert/strict";
import { avatarHue, channelLogo, focusDm, foldThread, initials, isSlackDm, readable, type ShownMessage } from "./inbox-rules.ts";

test("channelLogo: brand logos, mail by connector or address", () => {
  assert.equal(channelLogo("slack"), "slack");
  assert.equal(channelLogo("whatsapp"), "whatsapp");
  assert.equal(channelLogo("email", "google-work"), "gmail");
  assert.equal(channelLogo("email", undefined, "me@gmail.com"), "gmail"); // private-scan: allow placeholder address on the public gmail domain
  assert.equal(channelLogo("email", "ms365"), "outlook");
  assert.equal(channelLogo("email", undefined, "me@example.com"), null);
  assert.equal(channelLogo("sms"), null);
});

test("initials and a steady colour", () => {
  assert.equal(initials("Jane Weber"), "JW");
  assert.equal(initials("support@example.com"), "SU");
  assert.equal(initials("Search Console Team <no-reply@example.com>"), "ST");
  assert.equal(initials(""), "?");
  assert.equal(avatarHue("Mara"), avatarHue("mara"));
});

import { cheapModelOf } from "./inbox-rules.ts";
test("cheapModelOf: Sonnet on Claude, a small model elsewhere", () => {
  assert.equal(cheapModelOf("claude", []), "sonnet");
  assert.equal(cheapModelOf("openrouter", ["a/b"], "qwen/cheap"), "qwen/cheap");
  assert.equal(cheapModelOf("codex", ["gpt-6", "gpt-6-mini"]), "gpt-6-mini");
  assert.equal(cheapModelOf("antigravity", ["gemini-3-pro", "gemini-3-flash"]), "gemini-3-flash");
  assert.equal(cheapModelOf("ollama", ["llama"]), "llama");
  assert.equal(cheapModelOf("ollama", []), null);
});

test("slackReplyTarget: always a thread reply, under the newest message from someone else", async () => {
  const { slackReplyTarget } = await import("./inbox-rules.ts");
  const m = (id: string, at: number, extra: Record<string, unknown> = {}) => ({ id, from: "Jane", at, text: "x", ...extra });
  // A DM message without a thread: the reply opens a thread under it.
  assert.deepEqual(slackReplyTarget({ ext: "D1", messages: [m("1.1", 1), m("2.2", 2)] }), { channel: "D1", threadTs: "2.2" });
  // The newest one is a reply in a thread: answer in that thread (its root).
  assert.deepEqual(slackReplyTarget({ ext: "C1:1.1", messages: [m("1.1", 1), m("3.3", 3, { reply: "1.1" })] }), { channel: "C1", threadTs: "1.1" });
  // Own messages do not count; nothing from others: the newest message.
  assert.deepEqual(slackReplyTarget({ ext: "D1", messages: [m("1.1", 1), m("4.4", 4, { fromMe: true })] }), { channel: "D1", threadTs: "1.1" });
  assert.deepEqual(slackReplyTarget({ ext: "C1:9.9", messages: [] }), { channel: "C1", threadTs: "9.9" });
});

test("readable: mail text without entities, invisible filler or blank runs", () => {
  assert.equal(readable("Hallo &#x1F44B;, &zwnj;&zwnj; es gibt &amp; mehr"), "Hallo 👋, es gibt & mehr");
  assert.equal(readable("  Hi \n \u00a0\u200c\u00a0\u200c\n\n\n\n   Ende  "), "Hi\n\nEnde");
  assert.equal(readable("&bogus; stays"), "&bogus; stays");
});

test("foldThread: the newest and the unanswered messages open, older ones one line, a long run folded", () => {
  const m = (id: string, fromMe = false): ShownMessage => ({ id, from: fromMe ? "Me" : "Ann", fromMe, at: Number(id.slice(1)), text: id, depth: 0 });
  const kinds = (xs: ReturnType<typeof foldThread>) => xs.map((x) => (x.kind === "more" ? `more:${x.ids.join(",")}` : `${x.kind}:${x.m.id}`));
  assert.deepEqual(kinds(foldThread([m("m1"), m("m2")], false)), ["open:m1", "open:m2"], "two messages: both open");
  const long = [m("m1"), m("m2", true), m("m3"), m("m4", true), m("m5", true), m("m6"), m("m7")];
  assert.deepEqual(kinds(foldThread(long, false)), ["line:m1", "more:m2,m3,m4,m5", "open:m6", "open:m7"], "unanswered after my last reply stay open");
  assert.deepEqual(kinds(foldThread(long, false, new Set(["m3"]))), ["line:m1", "line:m2", "open:m3", "line:m4", "line:m5", "open:m6", "open:m7"], "a clicked one opens");
  assert.deepEqual(kinds(foldThread(long, false, new Set(), true)), ["line:m1", "line:m2", "line:m3", "line:m4", "line:m5", "open:m6", "open:m7"], "N more: lines");
  assert.deepEqual(kinds(foldThread([m("m1"), m("m2", true), m("m3", true)], false)), ["line:m1", "line:m2", "open:m3"]);
  assert.equal(foldThread(long, true).every((x) => x.kind === "open"), true, "chats show every message");
});

test("focusDm: a Slack DM opens on the newest message from the other side, the rest folded above it", () => {
  const m = (id: string, fromMe = false): ShownMessage => ({ id, from: fromMe ? "Me" : "Ann", fromMe, at: Number(id.slice(1)), text: id, depth: 0 });
  const kinds = (xs: ReturnType<typeof focusDm>) => xs.map((x) => (x.kind === "more" ? `more:${x.ids.join(",")}` : `${x.kind}:${x.m.id}`));
  const dm = [m("m1"), m("m2", true), m("m3"), m("m4")];
  assert.deepEqual(kinds(focusDm(dm)), ["more:m1,m2,m3", "open:m4"]);
  assert.deepEqual(kinds(focusDm([...dm, m("m5", true)])), ["more:m1,m2,m3", "open:m4", "open:m5"], "my answer after it stays open");
  assert.deepEqual(kinds(focusDm(dm, true)), ["open:m1", "open:m2", "open:m3", "open:m4"], "all");
  assert.deepEqual(kinds(focusDm([m("m1")])), ["open:m1"]);
  assert.equal(isSlackDm("slack", "D123"), true);
  assert.equal(isSlackDm("slack", "D123:1700000000.1"), false, "a sub-thread shows whole");
  assert.equal(isSlackDm("email", "abc"), false);
});

import { sourceCounts, type InboxThread } from "./inbox-rules.ts";
test("sourceCounts: a chip counts every thread its Inbox list shows, FYI too, not Done or snoozed", () => {
  const now = 1_000_000;
  const th = (id: string, source: string, state: InboxThread["state"], snoozeUntil?: number) =>
    ({ id, source, state, snoozeUntil, subject: id, people: [], ext: id, lastAt: now, messages: [] }) as unknown as InboxThread;
  const c = sourceCounts([th("1", "a", "draft"), th("2", "a", "fyi"), th("3", "a", "fyi"), th("4", "a", "done"), th("5", "a", "needs", now + 10), th("6", "b", "fyi"), th("7", "c", "done")], now);
  assert.equal(c.get("a"), 3);
  assert.equal(c.get("b"), 1);
  assert.equal(c.get("c"), undefined);
});
