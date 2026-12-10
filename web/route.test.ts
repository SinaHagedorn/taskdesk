import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRoute, settingsSection, routeHash, type Route } from "./route.ts";

test("every route survives a round trip through its address", () => {
  const all: Route[] = [
    { page: "home" },
    { page: "settings", section: "phone" },
    { page: "welcome" },
    { page: "todos" },
    { page: "inbox" },
    { page: "inbox", thread: "a1b2c3" },
    { page: "later" },
    { page: "design" },
    { page: "workflows" },
    { page: "bots" },
    { page: "hire" },
    { page: "hire", template: "inbox" },
    { page: "bot", id: "t_abc123" },
  ];
  for (const r of all) assert.deepEqual(parseRoute(routeHash(r)), r);
});

test("#/issues opens the To-dos page", () => {
  assert.deepEqual(parseRoute("#/issues"), { page: "todos" });
  assert.equal(routeHash(parseRoute("#/issues")), "#/todos");
});

test("old #settings= links open their section", () => {
  assert.deepEqual(parseRoute("#settings=accounts"), { page: "settings", section: "accounts" });
});

test("the old iPhone section address opens the phone app section", () => {
  for (const h of ["#settings=iphone", "#/settings/iphone"]) assert.deepEqual(parseRoute(h), { page: "settings", section: "phone" }, h);
  assert.equal(routeHash(parseRoute("#settings=iphone")), "#/settings/phone");
});

test("Settings without a section opens General", () => {
  assert.deepEqual(parseRoute("#/settings"), { page: "settings", section: "general" });
});

test("unknown or odd addresses are home", () => {
  for (const h of ["", "#", "#foo", "#/nope", "#/setup/x", "#/bots/a/b", "#/todos/x", "#/inbox/a/b", "#/later/x", "#/design/x", "#/workflows/x", "#/scheduled/x", "#/bots/%3Cscript%3E", "#/bots/%E0%A4%A"]) assert.deepEqual(parseRoute(h), { page: "home" }, h);
});

test("Scheduled has its own address; the old Workflows address still opens it", () => {
  assert.deepEqual(parseRoute("#/scheduled"), { page: "workflows" });
  assert.deepEqual(parseRoute("#/workflows"), { page: "workflows" });
  assert.equal(routeHash({ page: "workflows" }), "#/scheduled");
});

test("an agent's #/settings/<section> link names its section (it opens Settings beside the chat, issue #1127)", () => {
  assert.equal(settingsSection("#/settings/whatsapp"), "whatsapp");
  assert.equal(settingsSection("#/settings/iphone"), "phone");
  assert.equal(settingsSection("#/settings"), "general");
  for (const u of [undefined, "", "/preview/abc/", "https://example.com/#/settings/whatsapp", "#/settingsx", "#/todos", "#/settings/<b>"])
    assert.equal(settingsSection(u), null, String(u));
});
