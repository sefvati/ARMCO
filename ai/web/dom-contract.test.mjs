import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../../index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../../app.js", import.meta.url), "utf8");

const htmlIds = [...html.matchAll(/\\bid=["']([^"']+)["']/g)].map(match => match[1]);
const appIds = [...app.matchAll(/\\$\\(["']([^"']+)["']\\)/g)].map(match => match[1]);

test("application HTML contains every element ID referenced by app.js", () => {
  const available = new Set(htmlIds);
  const missing = [...new Set(appIds)].filter(id => !available.has(id));
  assert.deepEqual(missing, [], "app.js references missing HTML element IDs");
});

test("application HTML does not define duplicate element IDs", () => {
  const seen = new Set();
  const duplicates = new Set();
  for (const id of htmlIds) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  assert.deepEqual([...duplicates], [], "HTML element IDs must be unique");
});
