import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { access } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../../manifest.webmanifest", import.meta.url), "utf8"));

test("PWA manifest declares an installable standalone app with a stable identity", () => {
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.name);
  assert.ok(manifest.start_url);
  assert.ok(manifest.scope);
  assert.ok(manifest.id, "manifest must declare a stable app id");
  const base = "https://example.test/ARMCO/";
  assert.equal(new URL(manifest.id, base).href, new URL(manifest.start_url, base).href);
});

test("every declared launcher icon exists and has a matching SVG viewBox", async () => {
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(icon.src && icon.type === "image/svg+xml", "icon must declare an SVG source");
    await access(new URL(`../../${icon.src.replace(/^\\.\\//, "")}`, import.meta.url));
    const svg = await readFile(new URL(`../../${icon.src.replace(/^\\.\\//, "")}`, import.meta.url), "utf8");
    assert.match(svg, /<svg\\b/i, `${icon.src} must contain an SVG root`);
    assert.match(svg, /viewBox=["'][^"']+["']/i, `${icon.src} must define a viewBox`);
    if (icon.purpose === "maskable") assert.match(svg, /viewBox=["']0 0 512 512["']/i);
  }
});

test("manifest has distinct any-purpose and maskable launcher icons", () => {
  assert.ok(manifest.icons.some(icon => icon.purpose === "any" && icon.sizes === "192x192"));
  assert.ok(manifest.icons.some(icon => icon.purpose === "any" && icon.sizes === "512x512"));
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
});
