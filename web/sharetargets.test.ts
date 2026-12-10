import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { shareTargets } from "./sharetargets.ts";

const { cases } = JSON.parse(fs.readFileSync(new URL("./sharetargets.cases.json", import.meta.url), "utf8"));

for (const c of cases)
  test(`shareTargets: ${c.name}`, () => {
    assert.deepEqual(shareTargets(c.tasks, c.query), c.ids);
  });
