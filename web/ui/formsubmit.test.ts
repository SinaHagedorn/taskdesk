// The shared buttons (Button, IconButton, Chip, Card in web/ui/parts.tsx) are type="button" by default, unlike a plain
// <button>, which submits its form. One inside a <form> without type="submit" and without an onClick does nothing
// when clicked (#1262: TourSignIn's Confirm code after #925 moved it to <Button>). This sweeps every form in web/.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHARED = new Set(["Button", "IconButton", "Chip", "Card"]);

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : tsxFiles(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}

/** The attributes of the JSX opening tag that starts at `at` (`<Name …>`), braces and strings skipped. */
function openingTag(src: string, at: number): string {
  let depth = 0;
  let quote = "";
  for (let i = at + 1; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote && src[i - 1] !== "\\") quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return src.slice(at, i + 1);
  }
  return src.slice(at);
}

/** Shared buttons inside a <form> that neither submit it nor do anything on a click: "file:line <Tag …>". */
function deadFormButtons(src: string, file = ""): string[] {
  const out: string[] = [];
  for (const form of src.matchAll(/<form\b[\s\S]*?<\/form>/g)) {
    const start = form.index ?? 0;
    for (const m of form[0].matchAll(/<([A-Z]\w*)\b/g)) {
      if (!SHARED.has(m[1])) continue;
      const tag = openingTag(form[0], m.index ?? 0);
      if (m[1] === "Card" && /\bas=/.test(tag)) continue; // not a button
      if (/\btype=/.test(tag) || /\bonClick=/.test(tag)) continue;
      const line = src.slice(0, start + (m.index ?? 0)).split("\n").length;
      out.push(`${file}:${line} ${tag.replace(/\s+/g, " ").slice(0, 80)}`);
    }
  }
  return out;
}

test("the sweep finds a shared button that does nothing in a form, and passes one that submits or clicks", () => {
  assert.equal(deadFormButtons('<form onSubmit={submit}><input /><Button disabled={!code.trim()}>Confirm</Button></form>').length, 1);
  assert.equal(deadFormButtons('<form onSubmit={submit}><Button type="submit" disabled={!x}>Confirm</Button></form>').length, 0);
  assert.equal(deadFormButtons('<form onSubmit={submit}><Button onClick={() => { if (a > b) go(); }}>Back</Button></form>').length, 0);
  assert.equal(deadFormButtons('<div><Button>Outside a form</Button></div>').length, 0);
});

test("every shared button inside a <form> in web/ submits it or has its own onClick (#1262)", () => {
  const dead = tsxFiles(WEB).flatMap((f) => deadFormButtons(fs.readFileSync(f, "utf8"), path.relative(WEB, f)));
  assert.deepEqual(dead, [], 'add type="submit" (the shared buttons are type="button" by default)');
});
