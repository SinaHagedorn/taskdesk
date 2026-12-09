import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buttonClass, iconButtonClass, badgeClass, noticeClass, BUTTON_VARIANTS, BUTTON_SIZES, BADGE_TONES, NOTICE_TONES } from "./classes.ts";

test("buttonClass: the classes web/styles.css styles", () => {
  assert.equal(buttonClass(), "btn");
  assert.equal(buttonClass("primary"), "btn primary");
  assert.equal(buttonClass("ghost", "sm"), "btn ghost sm");
  assert.equal(buttonClass("danger-solid", "lg", "x"), "btn danger solid lg x");
});

test("iconButtonClass and badgeClass", () => {
  assert.equal(iconButtonClass(), "icon-btn");
  assert.equal(iconButtonClass("sm", { on: true, danger: true }), "icon-btn sm on danger");
  assert.equal(badgeClass(), "badge");
  assert.equal(badgeClass("ok"), "badge ok");
});

test("every variant, size and tone has its CSS rule", () => {
  const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const has = (sel: string) => css.includes(sel);
  for (const v of BUTTON_VARIANTS) if (v !== "outline") assert.ok(has("." + buttonClass(v).split(" ").join(".")), buttonClass(v));
  for (const s of BUTTON_SIZES) if (s !== "md") assert.ok(has(`.btn.${s}`), `.btn.${s}`);
  for (const t of BADGE_TONES) if (t !== "neutral") assert.ok(has(`.badge.${t}`), `.badge.${t}`);
});

test("noticeClass: a tone always, inline for text alone", () => {
  assert.equal(noticeClass(), "notice neutral");
  assert.equal(noticeClass("danger", true), "notice danger inline");
  assert.equal(noticeClass("info", false, "mrow"), "notice info mrow");
  assert.deepEqual(NOTICE_TONES, ["neutral", "info", "warn", "danger"]);
});
