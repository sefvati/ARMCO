import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./line-counter.js", import.meta.url), "utf8");
const { RadiatorLineCounter, maskIntersectionOverUnion } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);

const boxAt = (x, y) => ({ x: x - 10, y: y - 10, width: 20, height: 20, score: 0.9 });

test("counts one object once when it crosses negative to positive", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 60,
  });
  assert.equal(counter.update([boxAt(50, 70)]).total, 0);
  assert.equal(counter.update([boxAt(52, 90)]).total, 0);
  const crossed = counter.update([boxAt(54, 120)]);
  assert.equal(crossed.total, 1);
  assert.equal(crossed.events.length, 1);
  assert.equal(counter.update([boxAt(56, 140)]).total, 1);
});

test("does not count an object first observed beyond the line", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
  });
  assert.equal(counter.update([boxAt(50, 130)]).total, 0);
});

test("respects crossing direction and confidence threshold", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    direction: "positive-to-negative",
  });
  counter.update([boxAt(50, 70)]);
  assert.equal(counter.update([boxAt(50, 130)]).total, 0);
  counter.reset();
  counter.update([boxAt(50, 130)]);
  assert.equal(counter.update([{ ...boxAt(50, 70), score: 0.1 }]).total, 0);
});

test("expires tracks after missed frames and reset clears total", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxMissedFrames: 1,
  });
  counter.update([boxAt(50, 70)]);
  counter.update([]);
  const expired = counter.update([]);
  assert.equal(expired.activeTracks.length, 0);
  counter.reset();
  assert.equal(counter.update([boxAt(50, 70)]).total, 0);
});

test("estimates motion and predicts a track through a short missed frame", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 35,
    maxMissedFrames: 2,
    velocitySmoothing: 0,
  });
  const first = counter.update([boxAt(50, 60)]);
  const id = first.activeTracks[0].id;
  counter.update([boxAt(50, 78)]);
  const moving = counter.update([boxAt(50, 94)]);
  assert.equal(moving.activeTracks[0].id, id);
  assert.ok(moving.activeTracks[0].velocity.y > 0);
  counter.update([]);
  const afterGap = counter.update([boxAt(50, 130)]);
  assert.equal(afterGap.activeTracks[0].id, id);
  assert.equal(afterGap.total, 1);
});

test("keeps two separated moving objects in distinct tracks", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 200, x2: 300, y2: 200 },
    maxDistance: 45,
    velocitySmoothing: 0,
  });
  const first = counter.update([boxAt(60, 80), boxAt(180, 80)]);
  const ids = first.activeTracks.map(t => t.id).sort((a, b) => a - b);
  const next = counter.update([boxAt(65, 110), boxAt(175, 110)]);
  assert.deepEqual(next.activeTracks.map(t => t.id).sort((a, b) => a - b), ids);
  counter.update([boxAt(67, 150), boxAt(173, 150)]);
  counter.update([boxAt(69, 190), boxAt(171, 190)]);
  const crossed = counter.update([boxAt(70, 220), boxAt(170, 220)]);
  assert.equal(crossed.total, 2);
});


test("counts two close conveyor objects once despite detection order changes and a short occlusion", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 160, x2: 240, y2: 160 },
    maxDistance: 42,
    maxMissedFrames: 3,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  const a = boxAt(90, 50);
  const b = boxAt(126, 50);
  const first = counter.update([a, b]);
  const ids = first.activeTracks.map(t => t.id).sort((x, y) => x - y);
  counter.update([boxAt(126, 78), boxAt(90, 78)]);
  counter.update([boxAt(90, 108)]); // second object is briefly occluded
  const recovered = counter.update([boxAt(126, 136), boxAt(90, 136)]);
  assert.deepEqual(recovered.activeTracks.map(t => t.id).sort((x, y) => x - y), ids);
  const crossed = counter.update([boxAt(126, 174), boxAt(90, 174)]);
  assert.equal(crossed.total, 2);
  assert.equal(crossed.events.length, 2);
  assert.equal(counter.update([boxAt(90, 195), boxAt(126, 195)]).total, 2);
});


test("uses a global assignment when a greedy match would strand another track", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 300, x2: 300, y2: 300 },
    maxDistance: 25,
    velocitySmoothing: 0,
    iouWeight: 0,
  });
  const first = counter.update([boxAt(50, 50), boxAt(70, 50)]);
  const idsByX = new Map(first.activeTracks.map(track => [track.box.x + track.box.width / 2, track.id]));
  // The first detection is slightly closer to the left track, but is the
  // only viable match for the right track. A greedy assignment loses an ID.
  const next = counter.update([boxAt(59, 50), boxAt(39, 50)]);
  assert.equal(next.activeTracks.length, 2);
  assert.equal(next.activeTracks.find(track => track.box.x + track.box.width / 2 === 59).id, idsByX.get(70));
  assert.equal(next.activeTracks.find(track => track.box.x + track.box.width / 2 === 39).id, idsByX.get(50));
});

test("does not count crossings of the infinite line outside the finite segment", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 100, y1: 100, x2: 200, y2: 100 },
    maxDistance: 80,
  });
  counter.update([boxAt(40, 70)]);
  const outside = counter.update([boxAt(40, 130)]);
  assert.equal(outside.total, 0);

  counter.reset();
  counter.update([boxAt(150, 70)]);
  const inside = counter.update([boxAt(150, 130)]);
  assert.equal(inside.total, 1);
  assert.equal(inside.events.length, 1);
});

test("checks finite bounds correctly for a diagonal counting segment", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 100, y1: 100, x2: 200, y2: 200 },
    maxDistance: 140,
  });
  counter.update([boxAt(30, 110)]);
  assert.equal(counter.update([boxAt(30, -10)]).total, 0);

  counter.reset();
  counter.update([boxAt(140, 100)]);
  const crossed = counter.update([boxAt(160, 200)]);
  assert.equal(crossed.total, 1);
  assert.equal(crossed.events.length, 1);
});

test("uses box-shape consistency to preserve IDs when nearby objects converge", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 300, x2: 300, y2: 300 },
    maxDistance: 60,
    velocitySmoothing: 0,
    iouWeight: 0,
    shapeWeight: 20,
  });
  const small = { x: 70, y: 50, width: 20, height: 20, score: 0.9 };
  const large = { x: 95, y: 45, width: 50, height: 30, score: 0.9 };
  const first = counter.update([small, large]);
  const smallId = first.activeTracks.find(track => track.box.width === 20).id;
  const largeId = first.activeTracks.find(track => track.box.width === 50).id;

  // The detections are close and arrive in reversed order. Position alone
  // would prefer the wrong pairing; stable box dimensions disambiguate them.
  const next = counter.update([
    { x: 75, y: 45, width: 50, height: 30, score: 0.9 },
    { x: 94, y: 50, width: 20, height: 20, score: 0.9 },
  ]);
  assert.equal(next.activeTracks.find(track => track.box.width === 20).id, smallId);
  assert.equal(next.activeTracks.find(track => track.box.width === 50).id, largeId);
});

test("recovers a moving track across a two-frame occlusion and counts the crossing once", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 35,
    maxMissedFrames: 3,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  const first = counter.update([boxAt(50, 55)]);
  const id = first.activeTracks[0].id;
  counter.update([boxAt(50, 75)]);
  counter.update([]);
  counter.update([]);
  const recovered = counter.update([boxAt(50, 135)]);
  assert.equal(recovered.activeTracks.length, 1);
  assert.equal(recovered.activeTracks[0].id, id);
  assert.equal(recovered.total, 1);
  assert.equal(recovered.events.length, 1);

  const continued = counter.update([boxAt(50, 155)]);
  assert.equal(continued.total, 1);
  assert.equal(continued.events.length, 0);
});

test("keeps two identities through a shared one-detection occlusion", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 260, x2: 300, y2: 260 },
    maxDistance: 55,
    maxMissedFrames: 3,
    velocitySmoothing: 0,
    iouWeight: 0,
    shapeWeight: 12,
  });
  const first = counter.update([boxAt(70, 40), boxAt(150, 40)]);
  const idByX = new Map(first.activeTracks.map(track => [
    track.box.x + track.box.width / 2,
    track.id,
  ]));

  counter.update([boxAt(90, 65), boxAt(130, 65)]);
  // Both objects overlap in the image; detector reports only one merged box.
  const merged = counter.update([{
    x: 100, y: 55, width: 20, height: 20, score: 0.9,
  }]);
  assert.equal(merged.activeTracks.length, 2);
  assert.equal(merged.activeTracks.filter(track => track.missed === 1).length, 1);

  // Once separated, both detections should reconnect to their predicted tracks.
  const recovered = counter.update([boxAt(110, 105), boxAt(110, 105)]);
  assert.equal(recovered.activeTracks.length, 2);
  assert.deepEqual(
    recovered.activeTracks.map(track => track.id).sort((a, b) => a - b),
    [...idByX.values()].sort((a, b) => a - b),
  );
});

test("counts two simultaneous tracks when one crosses during temporary occlusion", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 120, x2: 300, y2: 120 },
    maxDistance: 45,
    maxMissedFrames: 3,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  const first = counter.update([boxAt(65, 50), boxAt(215, 50)]);
  const idAtLeft = first.activeTracks.find(track => track.box.x < 100).id;
  const idAtRight = first.activeTracks.find(track => track.box.x > 100).id;

  counter.update([boxAt(65, 75), boxAt(215, 75)]);
  // Left radiator is hidden while the right radiator remains visible.
  counter.update([boxAt(215, 100)]);
  const recovered = counter.update([boxAt(65, 145), boxAt(215, 145)]);
  assert.equal(recovered.total, 2);
  assert.equal(recovered.events.length, 2);
  assert.equal(recovered.activeTracks.find(track => track.box.x < 100).id, idAtLeft);
  assert.equal(recovered.activeTracks.find(track => track.box.x > 100).id, idAtRight);

  const continued = counter.update([boxAt(65, 170), boxAt(215, 170)]);
  assert.equal(continued.total, 2);
  assert.equal(continued.events.length, 0);
});


test("recovers an expired track with its original ID instead of creating a new one", () => {
  const c = new RadiatorLineCounter({line:{x1:0,y1:100,x2:200,y2:100},maxDistance:60,maxMissedFrames:1});
  const id = c.update([boxAt(50,40)]).activeTracks[0].id;
  c.update([]); c.update([]);
  const r = c.update([boxAt(52,45)]);
  assert.equal(r.activeTracks.length,1); assert.equal(r.activeTracks[0].id,id);
});
test("preserves counted state across expiry and prevents a duplicate count", () => {
  const c = new RadiatorLineCounter({line:{x1:0,y1:100,x2:200,y2:100},maxDistance:70,maxMissedFrames:1,direction:"negative-to-positive"});
  const id = c.update([boxAt(50,70)]).activeTracks[0].id;
  assert.equal(c.update([boxAt(50,120)]).total,1);
  c.update([]); c.update([]);
  const r = c.update([boxAt(50,145)]);
  assert.equal(r.activeTracks[0].id,id); assert.equal(r.activeTracks[0].counted,true);
  assert.equal(r.total,1); assert.equal(r.events.length,0);
});
test("counts a crossing during the archived gap once", () => {
  const c = new RadiatorLineCounter({line:{x1:0,y1:100,x2:200,y2:100},maxDistance:80,maxMissedFrames:0,direction:"negative-to-positive"});
  const id = c.update([boxAt(50,70)]).activeTracks[0].id;
  c.update([]);
  const r = c.update([boxAt(50,130)]);
  assert.equal(r.activeTracks[0].id,id); assert.equal(r.total,1); assert.equal(r.events.length,1);
  assert.equal(c.update([boxAt(50,145)]).total,1);
});
test("creates a new ID when a detection cannot match archived tracks", () => {
  const c = new RadiatorLineCounter({line:{x1:0,y1:100,x2:200,y2:100},maxDistance:20,maxMissedFrames:0});
  const id = c.update([boxAt(40,40)]).activeTracks[0].id;
  c.update([]);
  const r = c.update([boxAt(400,40)]);
  assert.equal(r.activeTracks.length,1); assert.notEqual(r.activeTracks[0].id,id);
});


test("does not recover an archived identity after the re-identification window expires", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 250, x2: 300, y2: 250 },
    maxDistance: 60,
    maxMissedFrames: 0,
    reidWindowFrames: 2,
  });
  const originalId = c.update([boxAt(50, 40)]).activeTracks[0].id;
  c.update([]);
  c.update([]);
  c.update([]);
  const afterExpiry = c.update([boxAt(50, 40)]);
  assert.equal(afterExpiry.activeTracks.length, 1);
  assert.notEqual(afterExpiry.activeTracks[0].id, originalId);
});

test("bounds the archived track pool to the configured maximum", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 250, x2: 300, y2: 250 },
    maxDistance: 60,
    maxMissedFrames: 0,
    maxLostTracks: 1,
  });
  const first = c.update([boxAt(50, 40), boxAt(200, 40)]);
  const ids = first.activeTracks.map(track => track.id);
  c.update([]);
  const nearRetained = c.update([boxAt(50, 40)]);
  assert.equal(nearRetained.activeTracks.length, 1);
  assert.ok(ids.includes(nearRetained.activeTracks[0].id));
  assert.equal(nearRetained.activeTracks[0].id, ids[0]);
});


test("does not arbitrarily assign one of two equally plausible archived identities", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 260, x2: 300, y2: 260 },
    maxDistance: 80,
    maxMissedFrames: 0,
    reidWindowFrames: 20,
  });
  const first = c.update([boxAt(90, 50), boxAt(110, 50)]);
  const oldIds = first.activeTracks.map(track => track.id);
  c.update([]);
  const ambiguous = c.update([boxAt(100, 50)]);
  assert.equal(ambiguous.activeTracks.length, 1);
  assert.ok(!oldIds.includes(ambiguous.activeTracks[0].id));
});


test("uses predicted motion rather than nearest stale position when archived tracks converge", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 300, x2: 300, y2: 300 },
    maxDistance: 80,
    reidMaxDistance: 80,
    maxMissedFrames: 0,
    reidWindowFrames: 10,
    velocitySmoothing: 0,
  });
  const first = c.update([boxAt(40, 50), boxAt(140, 50)]);
  const idMovingRight = first.activeTracks.find(track => track.box.x + track.box.width / 2 === 40).id;
  const idMovingLeft = first.activeTracks.find(track => track.box.x + track.box.width / 2 === 140).id;
  c.update([boxAt(60, 50), boxAt(120, 50)]);
  c.update([]); // both tracks are archived with opposing velocities
  const recovered = c.update([boxAt(100, 50), boxAt(80, 50)]);
  assert.equal(recovered.activeTracks.length, 2);
  assert.equal(recovered.activeTracks.find(track => track.box.x + track.box.width / 2 === 100).id, idMovingRight);
  assert.equal(recovered.activeTracks.find(track => track.box.x + track.box.width / 2 === 80).id, idMovingLeft);
});


test("preserves both radiator identities when a wide merged detection later splits apart", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 240, x2: 300, y2: 240 },
    maxDistance: 65,
    maxMissedFrames: 4,
    velocitySmoothing: 0,
    iouWeight: 0,
    shapeWeight: 8,
  });
  const first = c.update([boxAt(70, 35), boxAt(150, 35)]);
  const leftId = first.activeTracks.find(x => x.box.x + x.box.width / 2 === 70).id;
  const rightId = first.activeTracks.find(x => x.box.x + x.box.width / 2 === 150).id;

  c.update([boxAt(70, 60), boxAt(150, 60)]);
  const merged = c.update([{
    x: 70, y: 65, width: 80, height: 20, score: 0.95,
  }]);
  assert.equal(merged.activeTracks.length, 2);
  assert.equal(merged.activeTracks.filter(x => x.missed === 1).length, 2);

  const split = c.update([boxAt(150, 105), boxAt(70, 105)]);
  assert.equal(split.activeTracks.length, 2);
  assert.equal(split.activeTracks.find(x => x.box.x + x.box.width / 2 === 70).id, leftId);
  assert.equal(split.activeTracks.find(x => x.box.x + x.box.width / 2 === 150).id, rightId);
  c.update([boxAt(150, 170), boxAt(70, 170)]);
  const crossed = c.update([boxAt(150, 260), boxAt(70, 260)]);
  assert.equal(crossed.total, 2);
  assert.equal(crossed.events.length, 2);
});


test("preserves three radiator identities through one merged detection and a later split", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 280, x2: 320, y2: 280 },
    maxDistance: 75,
    maxMissedFrames: 4,
    velocitySmoothing: 0,
    iouWeight: 0,
    shapeWeight: 8,
  });
  const centers = [40, 120, 200];
  const first = c.update(centers.map(x => boxAt(x, 35)));
  const ids = new Map(first.activeTracks.map(t => [t.box.x + t.box.width / 2, t.id]));
  c.update(centers.map(x => boxAt(x, 60)));
  const merged = c.update([{ x: 30, y: 65, width: 180, height: 20, score: 0.95 }]);
  assert.equal(merged.activeTracks.length, 3);
  assert.equal(merged.activeTracks.filter(t => t.missed === 1).length, 3);
  const split = c.update([boxAt(200, 105), boxAt(40, 105), boxAt(120, 105)]);
  assert.equal(split.activeTracks.length, 3);
  for (const track of split.activeTracks) {
    const x = track.box.x + track.box.width / 2;
    assert.equal(track.id, ids.get(x));
  }
});

test("does not treat a large detection covering only one track as a merged object", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 280, x2: 320, y2: 280 },
    maxDistance: 70,
    velocitySmoothing: 0,
    iouWeight: 0,
  });
  const first = c.update([boxAt(50, 40), boxAt(250, 40)]);
  const idAtLeft = first.activeTracks.find(t => t.box.x + t.box.width / 2 === 50).id;
  const largeSingle = { x: 25, y: 55, width: 50, height: 30, score: 0.95 };
  const next = c.update([largeSingle]);
  assert.equal(next.activeTracks.length, 2);
  assert.equal(next.activeTracks.find(t => t.box === largeSingle).id, idAtLeft);
  assert.equal(next.activeTracks.find(t => t.id !== idAtLeft).missed, 1);
});


test("recovers and counts each radiator after a merged view outlasts the active-track window", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 300, y2: 100 },
    maxDistance: 70,
    maxMissedFrames: 1,
    reidWindowFrames: 20,
    reidMaxDistance: 90,
    velocitySmoothing: 0,
    iouWeight: 0,
    shapeWeight: 8,
    direction: "negative-to-positive",
  });
  const first = c.update([boxAt(70, 35), boxAt(170, 35)]);
  const ids = first.activeTracks.map(t => t.id).sort((a, b) => a - b);
  c.update([boxAt(70, 60), boxAt(170, 60)]);
  c.update([{ x: 60, y: 75, width: 120, height: 20, score: 0.95 }]);
  const stillMerged = c.update([{ x: 60, y: 100, width: 120, height: 20, score: 0.95 }]);
  assert.equal(stillMerged.activeTracks.length, 0);
  const recovered = c.update([boxAt(170, 135), boxAt(70, 135)]);
  assert.equal(recovered.activeTracks.length, 2);
  assert.deepEqual(recovered.activeTracks.map(t => t.id).sort((a, b) => a - b), ids);
  assert.equal(recovered.total, 2);
  assert.equal(recovered.events.length, 2);
});


test("counts a crossing when a detected center lands exactly on the line for one frame", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 60,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  const id = c.update([boxAt(50, 70)]).activeTracks[0].id;
  assert.equal(c.update([boxAt(50, 100)]).total, 0);
  const crossed = c.update([boxAt(50, 130)]);
  assert.equal(crossed.total, 1);
  assert.equal(crossed.events.length, 1);
  assert.equal(crossed.events[0].trackId, id);
  assert.equal(c.update([boxAt(50, 150)]).total, 1);
});


test("rejects invalid confidence and frame-limit configuration", () => {
  const line = { x1: 0, y1: 100, x2: 200, y2: 100 };
  assert.throws(() => new RadiatorLineCounter({ line, minConfidence: -0.1 }), /minConfidence/);
  assert.throws(() => new RadiatorLineCounter({ line, minConfidence: 1.1 }), /minConfidence/);
  assert.throws(() => new RadiatorLineCounter({ line, minConfidence: NaN }), /minConfidence/);
  assert.throws(() => new RadiatorLineCounter({ line, maxMissedFrames: 1.5 }), /maxMissedFrames/);
  assert.throws(() => new RadiatorLineCounter({ line, maxDistance: Infinity }), /maxDistance/);
});


test("rejects non-finite re-identification and association weights", () => {
  const line = { x1: 0, y1: 100, x2: 200, y2: 100 };
  assert.throws(() => new RadiatorLineCounter({ line, reidMaxDistance: Infinity }), /reidMaxDistance/);
  assert.throws(() => new RadiatorLineCounter({ line, reidMaxDistance: NaN }), /reidMaxDistance/);
  assert.throws(() => new RadiatorLineCounter({ line, iouWeight: Infinity }), /iouWeight/);
  assert.throws(() => new RadiatorLineCounter({ line, shapeWeight: NaN }), /shapeWeight/);
  assert.throws(() => new RadiatorLineCounter({ line, velocitySmoothing: Infinity }), /velocitySmoothing/);
});

test("ignores detections with invalid confidence or overflowing bounds", () => {
  const c = new RadiatorLineCounter({ line: { x1: 0, y1: 100, x2: 200, y2: 100 } });
  const result = c.update([
    { x: 10, y: 10, width: 20, height: 20, score: 1.01 },
    { x: Number.MAX_VALUE, y: 10, width: Number.MAX_VALUE, height: 20, score: 0.9 },
    { x: 10, y: 10, width: 20, height: 20, score: 0.9 },
  ]);
  assert.equal(result.activeTracks.length, 1);
  assert.equal(result.activeTracks[0].box.x, 10);
});


test("rejects counting lines whose derived geometry overflows", () => {
  assert.throws(() => new RadiatorLineCounter({
    line: { x1: -1e308, y1: 0, x2: 1e308, y2: 100 },
  }), /finite, non-zero length/);
  assert.throws(() => new RadiatorLineCounter({
    line: { x1: 0, y1: -1e308, x2: 0, y2: 1e308 },
  }), /finite, non-zero length/);
});


test("does not lose a crossing when an object's center touches the counting line", () => {
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 50,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  assert.equal(counter.update([boxAt(60, 70)]).total, 0);
  assert.equal(counter.update([boxAt(60, 100)]).total, 0);
  assert.equal(counter.update([boxAt(60, 130)]).total, 1);
  assert.equal(counter.update([boxAt(60, 145)]).total, 1);
  assert.equal(counter.update([boxAt(60, 130)]).total, 1);
  assert.equal(counter.update([boxAt(60, 110)]).total, 1);
});


test("rejects a non-array detection batch without advancing tracker state", () => {
  const c = new RadiatorLineCounter({ line: { x1: 0, y1: 100, x2: 200, y2: 100 } });
  assert.throws(() => c.update(null), { name: "TypeError", message: "detections must be an array." });
  assert.equal(c.frameIndex, 0);
  assert.equal(c.total, 0);
  assert.equal(c.update([boxAt(50, 70)]).activeTracks[0].id, 1);
  assert.equal(c.frameIndex, 1);
});


test("does not count a touch-and-reverse motion, but counts a later real crossing", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 60,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  c.update([boxAt(50, 70)]);
  assert.equal(c.update([boxAt(50, 100)]).total, 0);
  assert.equal(c.update([boxAt(50, 80)]).total, 0);
  assert.equal(c.update([boxAt(50, 100)]).total, 0);
  const crossed = c.update([boxAt(50, 130)]);
  assert.equal(crossed.total, 1);
  assert.equal(crossed.events.length, 1);
});


test("preserves IDs and counts a dense row of twelve radiators with shuffled detections", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 500, y2: 100 },
    maxDistance: 42,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  const centers = Array.from({ length: 12 }, (_, i) => 30 + i * 36);
  const first = c.update(centers.map(x => boxAt(x, 30)));
  const ids = new Map(first.activeTracks.map(t => [t.box.x + t.box.width / 2, t.id]));
  c.update([...centers].reverse().map(x => boxAt(x, 60)));
  c.update([...centers].reverse().map(x => boxAt(x, 90)));
  const crossed = c.update([...centers].reverse().map(x => boxAt(x, 115)));
  assert.equal(crossed.activeTracks.length, 12);
  assert.equal(crossed.total, 12);
  assert.equal(crossed.events.length, 12);
  for (const track of crossed.activeTracks) {
    const x = track.box.x + track.box.width / 2;
    assert.equal(track.id, ids.get(x));
  }
  assert.equal(c.update(centers.map(x => boxAt(x, 140))).total, 12);
});


test("does not count a crossing of the infinite line outside the finite gate segment", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 80,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  c.update([boxAt(250, 70)]);
  assert.equal(c.update([boxAt(250, 130)]).total, 0);
  assert.equal(c.update([boxAt(150, 70)]).total, 0);
  assert.equal(c.update([boxAt(150, 130)]).total, 1);
});

test("reset clears archived identities and restarts IDs without carrying old counts", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 60,
    maxMissedFrames: 0,
    velocitySmoothing: 0,
  });
  c.update([boxAt(50, 70)]);
  assert.equal(c.update([boxAt(50, 130)]).total, 1);
  c.update([]);
  assert.ok(c.lostTracks.length > 0);
  c.reset();
  assert.equal(c.total, 0);
  assert.equal(c.frameIndex, 0);
  assert.equal(c.lostTracks.length, 0);
  const fresh = c.update([boxAt(50, 70)]);
  assert.equal(fresh.activeTracks[0].id, 1);
  assert.equal(fresh.total, 0);
});


test("counts correctly across a vertical gate in both configured directions", () => {
  const line = { x1: 100, y1: 0, x2: 100, y2: 240 };
  const forward = new RadiatorLineCounter({
    line, maxDistance: 60, velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  assert.equal(forward.update([boxAt(130, 60)]).total, 0);
  const counted = forward.update([boxAt(70, 60)]);
  assert.equal(counted.total, 1);
  assert.equal(counted.events.length, 1);

  const reverse = new RadiatorLineCounter({
    line, maxDistance: 60, velocitySmoothing: 0,
    direction: "positive-to-negative",
  });
  assert.equal(reverse.update([boxAt(70, 60)]).total, 0);
  assert.equal(reverse.update([boxAt(130, 60)]).total, 1);
});

test("preserves identities when two radiators pass one another on separate conveyor lanes", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 260, x2: 300, y2: 260 },
    maxDistance: 55,
    velocitySmoothing: 0,
    iouWeight: 0,
    shapeWeight: 0,
  });
  const a = (x, y) => ({ x: x - 10, y: y - 10, width: 20, height: 20, score: 0.9 });
  const first = c.update([a(60, 60), a(140, 100)]);
  const idA = first.activeTracks.find(t => t.box.y < 80).id;
  const idB = first.activeTracks.find(t => t.box.y >= 80).id;

  c.update([a(85, 80), a(115, 80)]);
  const crossed = c.update([a(110, 100), a(90, 60)]);
  assert.equal(crossed.activeTracks.length, 2);
  assert.equal(crossed.activeTracks.find(t => t.box.x + 10 === 110).id, idA);
  assert.equal(crossed.activeTracks.find(t => t.box.x + 10 === 90).id, idB);
});


test("collapses near-identical duplicate detections without creating phantom tracks", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 200, x2: 300, y2: 200 },
    maxDistance: 60,
  });
  const weaker = { x: 40, y: 30, width: 30, height: 24, score: 0.82 };
  const stronger = { x: 40, y: 30, width: 30, height: 24, score: 0.97 };
  const first = c.update([weaker, stronger]);
  assert.equal(first.activeTracks.length, 1);
  assert.equal(first.activeTracks[0].box.score, 0.97);
  const next = c.update([stronger, { ...stronger, score: 0.91 }]);
  assert.equal(next.activeTracks.length, 1);
  assert.equal(next.activeTracks[0].id, first.activeTracks[0].id);
  assert.equal(next.total, 0);
});

test("counts a real crossing across a one-frame detector dropout exactly once", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 65,
    maxMissedFrames: 3,
    velocitySmoothing: 0,
    direction: "negative-to-positive",
  });
  const first = c.update([boxAt(80, 65)]);
  const id = first.activeTracks[0].id;
  c.update([boxAt(80, 85)]);
  assert.equal(c.update([]).total, 0);
  const crossed = c.update([boxAt(80, 125)]);
  assert.equal(crossed.total, 1);
  assert.equal(crossed.events.length, 1);
  assert.equal(crossed.events[0].trackId, id);
  assert.equal(c.update([boxAt(80, 145)]).total, 1);
  assert.equal(c.update([boxAt(80, 165)]).total, 1);
});

test("keeps IoU association finite for very large valid boxes and rejects overflowing box areas", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 0, x2: 100, y2: 0 },
    maxDistance: 1e155,
  });
  const huge = { x: 0, y: 0, width: 1e154, height: 1e154, score: 0.9 };
  const overflow = { x: 0, y: 0, width: 1e200, height: 1e200, score: 0.99 };
  const first = c.update([huge, { ...huge, score: 0.8 }, overflow]);
  assert.equal(first.activeTracks.length, 1);
  assert.equal(first.activeTracks[0].box.score, 0.9);
  const next = c.update([{ ...huge, score: 0.95 }, overflow]);
  assert.equal(next.activeTracks.length, 1);
  assert.equal(next.activeTracks[0].id, first.activeTracks[0].id);
  assert.equal(next.activeTracks[0].box.score, 0.95);
});


test("suppresses duplicate boxes by confidence while preserving source order for new track IDs", () => {
  const c = new RadiatorLineCounter({
    line: { x1: 0, y1: 220, x2: 400, y2: 220 },
    maxDistance: 60,
  });
  const leftWeak = { x: 20, y: 20, width: 20, height: 20, score: 0.72 };
  const right = { x: 220, y: 20, width: 20, height: 20, score: 0.81 };
  const leftStrong = { ...leftWeak, score: 0.96 };
  const result = c.update([leftWeak, right, leftStrong]);
  assert.equal(result.activeTracks.length, 2);
  assert.equal(result.activeTracks[0].box, right);
  assert.equal(result.activeTracks[1].box, leftStrong);
  assert.deepEqual(result.activeTracks.map(track => track.id), [1, 2]);
});


const maskedBox = (x, y, maskData) => ({
  x, y, width: 20, height: 20, score: 0.95,
  mask: { data: maskData, width: 4, height: 4 },
});

test("mask IoU distinguishes instances with identical bounding boxes", () => {
  const left = new Uint8Array([1,1,0,0, 1,1,0,0, 1,1,0,0, 1,1,0,0]);
  const right = new Uint8Array([0,0,1,1, 0,0,1,1, 0,0,1,1, 0,0,1,1]);
  assert.equal(maskIntersectionOverUnion(maskedBox(10,10,left), maskedBox(10,10,right)), 0);
  assert.equal(maskIntersectionOverUnion(maskedBox(10,10,left), maskedBox(10,10,left)), 1);
});

test("keeps stable identities for overlapping boxes using instance masks", () => {
  const leftMask = new Uint8Array([1,1,0,0, 1,1,0,0, 1,1,0,0, 1,1,0,0]);
  const rightMask = new Uint8Array([0,0,1,1, 0,0,1,1, 0,0,1,1, 0,0,1,1]);
  const counter = new RadiatorLineCounter({
    line: { x1: 0, y1: 100, x2: 200, y2: 100 },
    maxDistance: 50,
    velocitySmoothing: 0,
    iouWeight: 0,
    maskWeight: 100,
  });
  const first = counter.update([
    maskedBox(40, 40, leftMask),
    maskedBox(40, 40, rightMask),
  ]);
  assert.equal(first.activeTracks.length, 2);
  const idsByMask = new Map(first.activeTracks.map(track => [
    track.box.mask.data[0] > 0 ? "left" : "right", track.id,
  ]));
  const next = counter.update([
    maskedBox(40, 45, rightMask),
    maskedBox(40, 45, leftMask),
  ]);
  assert.equal(next.activeTracks.length, 2);
  assert.equal(next.activeTracks.find(track => track.box.mask.data[0] > 0).id, idsByMask.get("left"));
  assert.equal(next.activeTracks.find(track => track.box.mask.data[2] > 0).id, idsByMask.get("right"));
});
