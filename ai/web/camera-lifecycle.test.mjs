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
  assert.match(source, /await video\.play\(\);\s*await waitForCameraVideo\(video,stream,\{requireFrame:true\}\);\s*if\(!isCurrentRequest\(\)\)\{stream\.getTracks\(\)\.forEach\(track=>track\.stop\(\)\);if\(video\.srcObject===stream\)video\.srcObject=null;return;\}/);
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
  assert.match(source, /countCameraRequest\+\+;\s*dataCameraRequest\+\+;/);
});

test("pagehide uses one lifecycle handler and synchronously releases both cameras", () => {
  assert.equal((source.match(/addEventListener\("pagehide"/g) || []).length, 1);
  assert.match(source, /window\.addEventListener\("pagehide", \(\) => \{[\s\S]*?void stopAi\(\);[\s\S]*?countCameraRequest\+\+;[\s\S]*?dataCameraRequest\+\+;[\s\S]*?for \(const stream of \[countStream, dataStream\]\)/);
});


test("ended count-camera tracks release only the stream that is still active", () => {
  assert.match(source, /track\.addEventListener\("ended",\(\)=>\{if\(countStream===stream\)\{stop\("count"\);setAiStatus\(/);
});

test("ended dataset-camera tracks release the active archive stream", () => {
  assert.match(source, /track\.addEventListener\("ended",\(\)=>\{if\(dataStream===stream\)\{stop\("data"\);setDatasetStatus\(/);
});

test("background visibility stops inference and foreground resumes it only once", () => {
  assert.match(source, /document\.addEventListener\("visibilitychange", async \(\) => \{\s*if \(document\.hidden\) \{\s*if \(aiLoopRunning\) \{\s*await stopAi\(\);/);
  assert.match(source, /if \(countStream && aiDetector && !aiLoopRunning\) \{\s*setAiStatus\(/);
});


test("live AI avoids redundant count DOM writes and throttles metrics updates", () => {
  assert.match(source, /const nextCount=aiCountBase\+result\.total;if\(nextCount!==count\)\{count=nextCount;renderCount\(\);\}/);
  assert.match(source, /if\(completedAt-aiLastUiUpdate>=500\)\{aiLastUiUpdate=completedAt;\$\("aiMetrics"\)\.textContent=/);
  assert.doesNotMatch(source, /setAiStatus\("تشخیص خودکار فعال است؛ شمارش هنگام عبور از خط سبز انجام می‌شود\."\)/);
});


test("live tracker bounds archived identities to a mobile-friendly limit", () => {
  assert.match(source, /reidWindowFrames:30,maxLostTracks:60/);
});

test("production counting uses live video frames and never a saved snapshot", () => {
  assert.match(source, /aiInferenceTask=aiDetector\.detect\(video\)/);
  assert.match(source, /aiTracker\.update\(aiLastDetections\)/);
  assert.match(source, /const nextCount=aiCountBase\+result\.total/);
  assert.doesNotMatch(source, /captureCount/);
  assert.doesNotMatch(source, /radiator-capture\.jpg/);
});
test("specialized automatic counting stays disabled when the trained ONNX model is missing", () => {
  assert.match(source, /fetch\("\.\/ai\/artifacts\/radiator_detector\.onnx"/);
  assert.match(source, /if\(!response\.ok\)\{setAiStatus\("مدل اختصاصی رادیاتور هنوز منتشر نشده؛ شمارش خودکار تخصصی غیرفعال است\.",true\);return;\}/);
  assert.match(source, /RadiatorOnnxDetector/);
  assert.doesNotMatch(source, /RadiatorZeroShotDetector/);
  assert.doesNotMatch(source, /مدل عمومی تشخیص اشیای متنی آماده است/);
});


test("camera preview waits for metadata and an actual decoded live frame", () => {
  assert.match(source, /async function waitForCameraVideo\(video,stream/);
  assert.match(source, /await waitForCameraVideo\(video,stream\);/);
  assert.match(source, /await video\.play\(\);\s*await waitForCameraVideo\(video,stream,\{requireFrame:true\}\);/);
  assert.match(source, /video\.autoplay=true;video\.muted=true;video\.playsInline=true/);
});

test("camera startup errors remain visible in the preview panel", () => {
  assert.match(source, /hint\.textContent="دوربین فعال نشد: "\+message;hint\.dataset\.state="error";hint\.hidden=false/);
  assert.match(source, /video\.pause\(\);video\.srcObject=null/);
});
