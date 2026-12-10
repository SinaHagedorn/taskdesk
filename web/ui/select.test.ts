// The dropdown's highlight rules (web/ui/select.ts): where ↑ ↓, Home, End and a typed letter put the highlight, and
// the ids the button names it by for a screen reader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeHi, enabledOf, listId, optionId, stepHi, typeHi, type SelectRow } from "./select.ts";

const rows = (...labels: string[]): SelectRow[] => labels.map((l) => (l.startsWith("-") ? { label: l.slice(1), disabled: true } : { label: l }));
const ALL = rows("Apple", "Banana", "Cherry");
const HOLES = rows("-Apple", "Banana", "-Blueberry", "Cherry", "-Date");
const NONE = rows("-Apple", "-Banana");

test("ids: one per option and one for the list, never the same", () => {
  assert.equal(optionId(":r1:", 0), ":r1:o0");
  assert.equal(optionId(":r1:", 12), ":r1:o12");
  assert.equal(listId(":r1:"), ":r1:l");
  assert.notEqual(optionId(":r1:", 1), optionId(":r2:", 1));
  assert.equal(new Set([listId(":r1:"), ...ALL.map((_, i) => optionId(":r1:", i))]).size, ALL.length + 1);
});

test("enabledOf: the options that can be picked, in order", () => {
  assert.deepEqual(enabledOf(ALL), [0, 1, 2]);
  assert.deepEqual(enabledOf(HOLES), [1, 3]);
  assert.deepEqual(enabledOf(NONE), []);
  assert.deepEqual(enabledOf([]), []);
});

test("stepHi: moves one option and stops at the ends", () => {
  assert.equal(stepHi(ALL, 0, 1), 1);
  assert.equal(stepHi(ALL, 1, 1), 2);
  assert.equal(stepHi(ALL, 2, 1), 2);
  assert.equal(stepHi(ALL, 2, -1), 1);
  assert.equal(stepHi(ALL, 0, -1), 0);
});

test("stepHi: skips options that cannot be picked", () => {
  assert.equal(stepHi(HOLES, 1, 1), 3);
  assert.equal(stepHi(HOLES, 3, 1), 3);
  assert.equal(stepHi(HOLES, 3, -1), 1);
  assert.equal(stepHi(HOLES, 1, -1), 1);
});

test("stepHi: from a highlight that cannot be picked, the first one that can", () => {
  assert.equal(stepHi(HOLES, 0, 1), 1);
  assert.equal(stepHi(HOLES, 0, -1), 1);
  assert.equal(stepHi(HOLES, 4, -1), 1);
});

test("stepHi: stays where it is when nothing can be picked", () => {
  assert.equal(stepHi(NONE, 0, 1), 0);
  assert.equal(stepHi(NONE, 1, -1), 1);
  assert.equal(stepHi([], 0, 1), 0);
});

test("edgeHi: Home and End jump to the first and last option", () => {
  assert.equal(edgeHi(ALL, 1, "first"), 0);
  assert.equal(edgeHi(ALL, 1, "last"), 2);
  assert.equal(edgeHi(ALL, 0, "first"), 0);
  assert.equal(edgeHi(ALL, 2, "last"), 2);
});

test("edgeHi: a first or last option that cannot be picked is passed over", () => {
  assert.equal(edgeHi(HOLES, 3, "first"), 1);
  assert.equal(edgeHi(HOLES, 1, "last"), 3);
});

test("edgeHi: stays where it is when nothing can be picked", () => {
  assert.equal(edgeHi(NONE, 1, "first"), 1);
  assert.equal(edgeHi(NONE, 0, "last"), 0);
  assert.equal(edgeHi([], 0, "first"), 0);
});

test("typeHi: a letter jumps to the next match after the highlight, in any case, and wraps", () => {
  const list = rows("Apple", "Banana", "Blueberry", "Cherry");
  assert.equal(typeHi(list, 0, "b"), 1);
  assert.equal(typeHi(list, 1, "B"), 2);
  assert.equal(typeHi(list, 2, "b"), 1);
  assert.equal(typeHi(list, 3, "a"), 0);
  assert.equal(typeHi(list, 0, "a"), 0);
});

test("typeHi: no match, or only one that cannot be picked, leaves the highlight", () => {
  assert.equal(typeHi(ALL, 1, "z"), 1);
  assert.equal(typeHi(HOLES, 1, "a"), 1);
  assert.equal(typeHi(HOLES, 3, "b"), 1);
  assert.equal(typeHi([], 0, "a"), 0);
});

test("typeHi: matches the short text when an option has one, and ignores a label that is not text", () => {
  const list: SelectRow[] = [{ label: "Apple" }, { label: "Long name", short: "Zed" }, { label: { not: "text" } }];
  assert.equal(typeHi(list, 0, "z"), 1);
  assert.equal(typeHi(list, 0, "l"), 0);
  assert.equal(typeHi(list, 1, "a"), 0);
});
