import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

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

test("every declared launcher icon exists and has a valid format", async () => {
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const icon of manifest.icons) {
    assert.ok(icon.src && icon.sizes && icon.purpose);
    const relativePath = icon.src.startsWith("./") ? icon.src.slice(2) : icon.src;
    const iconUrl = new URL("../../" + relativePath, import.meta.url);
    await access(iconUrl);
    if (icon.type === "image/svg+xml") {
      const svg = await readFile(iconUrl, "utf8");
      assert.match(svg, /<svg\b/i, icon.src + " must contain an SVG root");
      assert.match(svg, /viewBox=["'][^"']+["']/i, icon.src + " must define a viewBox");
      if (icon.purpose === "maskable") assert.match(svg, /viewBox=["']0 0 512 512["']/i);
    } else if (icon.type === "image/png") {
      const png = await readFile(iconUrl);
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], icon.src + " must be a PNG");
      assert.equal(png.readUInt32BE(16), 192, "launcher PNG width must be 192px");
      assert.equal(png.readUInt32BE(20), 192, "launcher PNG height must be 192px");
    } else {
      assert.fail("unsupported icon type: " + icon.type);
    }
  }
});

test("manifest has Android-compatible PNG and distinct any-purpose and maskable icons", () => {
  assert.ok(manifest.icons.some(icon => icon.type === "image/png" && icon.sizes === "192x192" && icon.purpose === "any"));
  assert.ok(manifest.icons.some(icon => icon.type === "image/svg+xml" && icon.purpose === "any" && icon.sizes === "512x512"));
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
});
