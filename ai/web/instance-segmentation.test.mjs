import test from "node:test";
import assert from "node:assert/strict";
import { normalizeInstancePredictions } from "./instance-segmentation.js";

test("normalizes separate visible masks for touching objects without merging them", () => {
  const first = new Uint8Array([1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0]);
  const second = new Uint8Array([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1]);
  const result = normalizeInstancePredictions([
    { classId: 2, label: "part-a", score: 0.9, mask: { data: first, width: 4, height: 3 } },
    { classId: 7, label: "part-b", score: 0.8, mask: { data: second, width: 4, height: 3 } },
  ]);
  assert.equal(result.length, 2);
  assert.deepEqual(result.map(item => item.label), ["part-a", "part-b"]);
  assert.deepEqual(result.map(item => item.width), [2, 2]);
  assert.deepEqual(result.map(item => item.x), [0, 2]);
  assert.deepEqual(result.map(item => item.y), [0, 1]);
});

test("supports polygon-only instances and computes their visible bounds", () => {
  const [item] = normalizeInstancePredictions([{
    classId: 0, score: 0.95, polygon: [[10, 20], [30, 20], [30, 50], [10, 50]],
  }]);
  assert.equal(item.x, 10);
  assert.equal(item.y, 20);
  assert.equal(item.width, 20);
  assert.equal(item.height, 30);
  assert.equal(item.visibleArea, 600);
});

test("filters low-confidence, empty, malformed, and too-small instances", () => {
  const result = normalizeInstancePredictions([
    { score: 0.2, classId: 0, polygon: [[0, 0], [10, 0], [10, 10]] },
    { score: 0.9, classId: 0, polygon: [[0, 0], [1, 0], [1, 1]] },
    { score: 0.9, classId: 0, mask: { data: new Uint8Array(4), width: 2, height: 2 } },
    { score: 0.9, classId: 0, polygon: [[0, 0], [10, 0], [NaN, 10]] },
  ]);
  assert.equal(result.length, 0);
});

test("clips instances to the camera frame and rejects fully off-frame objects", () => {
  const result = normalizeInstancePredictions([
    { score: 0.9, polygon: [[-5, 5], [15, 5], [15, 25], [-5, 25]] },
    { score: 0.9, polygon: [[30, 30], [40, 30], [40, 40]] },
  ], { frameWidth: 20, frameHeight: 20 });
  assert.equal(result.length, 1);
  assert.deepEqual([result[0].x, result[0].y, result[0].width, result[0].height], [0, 5, 15, 15]);
});

test("retains class identity, valid visibility, and caps output size", () => {
  const predictions = Array.from({ length: 5 }, (_, index) => ({
    classId: index, className: `object-${index}`, score: 0.9, visibility: 0.75,
    polygon: [[index * 10, 0], [index * 10 + 5, 0], [index * 10 + 5, 5]],
  }));
  const result = normalizeInstancePredictions(predictions, { maxInstances: 2 });
  assert.equal(result.length, 2);
  assert.equal(result[1].label, "object-1");
  assert.equal(result[0].visibility, 0.75);
});

test("rejects invalid options instead of silently weakening quality filters", () => {
  assert.throws(() => normalizeInstancePredictions([], { confidenceThreshold: 2 }), /confidenceThreshold/);
  assert.throws(() => normalizeInstancePredictions([], { frameWidth: 100 }), /provided together/);
});
