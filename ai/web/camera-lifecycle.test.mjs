import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../../app.js", import.meta.url), "utf8");

test("stopping a camera invalidates any pending permission request", () => {
  assert.match(source, /let countCameraRequest=0, dataCameraRequest=0/);
  assert.match(source, /function stop\(which\)\{if\(which==="count"\)countCameraRequest\+\+;else dataCameraRequest\+\+;/);
  assert.match(source, /const requestId=isCount\?\+\+countCameraRequest:\+\+dataCameraRequest/);
  assert.match(source, /if\(!isCurrentRequest\(\)\)\{stream\.getTracks\(\)\.forEach\(track=>track\.stop\(\)\);return;\}/);
});

test("camera startup checks cancellation again after video playback begins", () => {
  assert.match(source, /await video\.play\(\);\s*if\(!isCurrentRequest\(\)\)\{stream\.getTracks\(\)\.forEach\(track=>track\.stop\(\)\);if\(video\.srcObject===stream\)video\.srcObject=null;return;\}/);
});

test("count camera is stopped before awaiting inference shutdown", () => {
  assert.match(source, /stop=async function\(which\)\{if\(which==="count"\)\{originalStopCamera\(which\);await stopAi\(\);/);
});
