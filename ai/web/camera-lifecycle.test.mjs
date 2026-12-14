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

test("camera fallback does not request access after cancellation", () => {
  assert.match(source, /if\(!isCurrentRequest\(\)\)return;\s*stream=await navigator\.mediaDevices\.getUserMedia\(\{video:true,audio:false\}\);/);
});

test("stale camera failures cannot overwrite the current camera UI", () => {
  assert.match(source, /if\(stream\)stream\.getTracks\(\)\.forEach\(track=>track\.stop\(\)\);\s*if\(!isCurrentRequest\(\)\)return;/);
});

test("pagehide invalidates pending camera permission requests", () => {
  assert.match(source, /window\.addEventListener\("pagehide", \(\) => \{\s*\/\/ Invalidate permission prompts still pending when the page is suspended\.\s*countCameraRequest\+\+;\s*dataCameraRequest\+\+;/);
});


test("pagehide uses one lifecycle handler and synchronously releases both cameras", () => {
  assert.equal((source.match(/addEventListener\\("pagehide"/g) || []).length, 1);
  assert.match(source, /window\\.addEventListener\\("pagehide", \\(\\) => \\{[\\s\\S]*?void stopAi\\(\\);[\\s\\S]*?countCameraRequest\\+\\+;[\\s\\S]*?dataCameraRequest\\+\\+;[\\s\\S]*?for \\(const stream of \\[countStream, dataStream\\]\\)/);
});
