import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sourceText = await readFile(new URL("../web/radiator-inference.js", import.meta.url), "utf8");
const { decodeYolo26 } = await import(`data:text/javascript;base64,${Buffer.from(sourceText).toString("base64")}`);

const base = {
  inputWidth: 640,
  inputHeight: 640,
  originalWidth: 1280,
  originalHeight: 720,
  scale: 0.5,
  padX: 0,
  padY: 140,
};

test("decodes letterboxed YOLO26 coordinates to original frame", () => {
  const result = decodeYolo26(new Float32Array([100, 190, 300, 390, 0.9, 0]), base);
  assert.equal(result.length, 1);
  assert.deepEqual(
    { x: result[0].x, y: result[0].y, width: result[0].width, height: result[0].height },
    { x: 200, y: 100, width: 400, height: 400 },
  );
  assert.equal(result[0].label, "radiator");
});

test("supports a nested single-batch output", () => {
  const result = decodeYolo26([[[100, 190, 300, 390, 0.9, 0]]], base);
  assert.equal(result.length, 1);
  assert.deepEqual(
    { x: result[0].x, y: result[0].y, width: result[0].width, height: result[0].height },
    { x: 200, y: 100, width: 400, height: 400 },
  );
});

test("filters low-confidence, wrong-class, fractional-class and invalid-score rows", () => {
  const rows = [
    [10, 150, 40, 180, 0.2, 0],
    [10, 150, 40, 180, 0.9, 1],
    [10, 150, 40, 180, 0.9, 0.4],
    [10, 150, 40, 180, 1.2, 0],
    [10, 150, 40, 180, 0.9, 0],
  ];
  assert.equal(decodeYolo26(rows, base).length, 1);
});

test("clips boxes to the source image and drops empty boxes", () => {
  const rows = [
    [-20, 140, 80, 240, 0.9, 0],
    [100, 140, 90, 240, 0.9, 0],
  ];
  const result = decodeYolo26(rows, base);
  assert.equal(result.length, 1);
  assert.equal(result[0].x, 0);
  assert.equal(result[0].y, 0);
});

test("rejects invalid confidence thresholds and class identifiers", () => {
  assert.throws(() => decodeYolo26([], { ...base, confidenceThreshold: 1.5 }), /confidenceThreshold/);
  assert.throws(() => decodeYolo26([], { ...base, classId: 0.5 }), /classId/);
  assert.throws(() => decodeYolo26([], { ...base, padX: Number.NaN }), /padX/);
  assert.throws(() => decodeYolo26([], { ...base, padY: -1 }), /padY/);
});

test("rejects incomplete flat tensors", () => {
  assert.throws(() => decodeYolo26(new Float32Array([1, 2, 3]), base), /divisible by 6/);
});
