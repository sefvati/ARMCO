import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../../app.js", import.meta.url), "utf8");

test("pins ONNX Runtime Web and its WASM assets to the same stable release", () => {
  const version = "1.31.1";
  assert.ok(
    app.includes(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/ort.webgpu.min.js`),
    "browser runtime script must use the pinned ONNX Runtime Web release",
  );
  assert.ok(
    app.includes(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/`),
    "WASM assets must resolve from the exact same pinned release",
  );
  assert.ok(
    !app.includes("https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/"),
    "floating CDN URLs can silently change runtime and WASM compatibility",
  );
});

test("does not start camera inference while the document is hidden", () => {
  assert.match(
    app,
    /async function startAiLoop\(\)\{const video=\$\("video"\);if\(document\.hidden\|\|!aiDetector/,
    "AI loop startup must check visibility before creating a tracker or running inference",
  );
});
