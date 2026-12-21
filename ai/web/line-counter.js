/**
 * Velocity-aware lightweight tracker and virtual-line counter.
 * Coordinates are pixels in the same source-frame coordinate space.
 * Intended as a controlled-scene baseline, not a production MOT system.
 */

function centerOf(box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function signedSide(point, line) {
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  return dx * (point.y - line.y1) - dy * (point.x - line.x1);
}

/**
 * Binary-mask IoU for instance-aware association. Returns null when masks
 * cannot be compared safely, allowing the tracker to fall back to box IoU.
 * Masks must share the same source-frame raster dimensions.
 */
export function maskIntersectionOverUnion(a, b) {
  const left = a?.mask, right = b?.mask;
  if (!left || !right || left.width !== right.width || left.height !== right.height
    || !Number.isInteger(left.width) || left.width < 1
    || !Number.isInteger(left.height) || left.height < 1) return null;
  const leftData = left.data, rightData = right.data;
  const size = left.width * left.height;
  if (!ArrayBuffer.isView(leftData) || leftData instanceof DataView
    || !ArrayBuffer.isView(rightData) || rightData instanceof DataView
    || leftData.length !== size || rightData.length !== size) return null;
  let intersection = 0, union = 0;
  for (let i = 0; i < size; i++) {
    const l = Number(leftData[i]) > 0, r = Number(rightData[i]) > 0;
    if (l || r) union++;
    if (l && r) intersection++;
  }
  return union ? intersection / union : 0;
}

function intersectionOverUnion(a, b) {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  const scale = Math.max(areaA, areaB);
  if (!Number.isFinite(intersection) || !Number.isFinite(scale) || scale <= 0) return 0;
  // Normalize before adding areas so large, but finite, boxes cannot overflow
  // the union calculation and poison the global assignment cost matrix.
  const unionScaled = areaA / scale + areaB / scale - intersection / scale;
  return unionScaled > 0 ? (intersection / scale) / unionScaled : 0;
}


function minimumCostAssignment(costs) {
  const rows = costs.length;
  if (!rows) return [];
  const columns = costs[0].length;
  const u = new Array(rows + 1).fill(0);
  const v = new Array(columns + 1).fill(0);
  const p = new Array(columns + 1).fill(0);
  const way = new Array(columns + 1).fill(0);

  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(columns + 1).fill(Infinity);
    const used = new Array(columns + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= columns; j++) {
        if (used[j]) continue;
        const current = costs[i0 - 1][j - 1] - u[i0] - v[j];
        if (current < minv[j]) {
          minv[j] = current;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= columns; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = new Array(rows).fill(-1);
  for (let j = 1; j <= columns; j++) {
    if (p[j] > 0) assignment[p[j] - 1] = j - 1;
  }
  return assignment;
}


function reidentifyArchivedTracks(lostTracks, detections, frameIndex, {
  windowFrames = 30, maxDistance = 90, maxLostTracks = 100, ambiguityMargin = 8,
} = {}) {
  const retained = lostTracks.filter(x => frameIndex - x.lastSeenFrame <= windowFrames)
    .sort((x, y) => y.lastSeenFrame - x.lastSeenFrame).slice(0, maxLostTracks);
  if (!retained.length || !detections.length) return { matches: [], retained };
  const unmatchedCost = maxDistance * 2;
  const costs = retained.map(track => {
    const age = frameIndex - track.lastSeenFrame;
    const cx = (track.box.x1 + track.box.x2) / 2, cy = (track.box.y1 + track.box.y2) / 2;
    const w = track.box.x2 - track.box.x1, h = track.box.y2 - track.box.y1;
    return detections.map(det => {
      const b = det.box, x = (b.x1 + b.x2) / 2, y = (b.y1 + b.y2) / 2;
      const predicted = Math.hypot(x - (cx + track.vx * age), y - (cy + track.vy * age));
      const displacement = Math.hypot(x - cx, y - cy);
      const shape = Math.abs(Math.log((b.x2 - b.x1) / w)) + Math.abs(Math.log((b.y2 - b.y1) / h));
      // Re-identification must follow the motion prediction. Taking the smaller
      // of predicted and raw displacement can reverse identities when objects
      // move toward or past one another during an occlusion.
      const distance = predicted;
      return distance > maxDistance + 2 * age || shape > 0.9 ? unmatchedCost + 1 : distance + shape * 24 + age * 0.05;
    }).concat(new Array(retained.length).fill(unmatchedCost));
  });
  const assignment = minimumCostAssignment(costs), pairs = [];
  for (let i = 0; i < assignment.length; i++) {
    const j = assignment[i];
    if (j >= 0 && j < detections.length && costs[i][j] < unmatchedCost) pairs.push([i, j]);
  }
  const matches = [], used = new Set();
  for (const [i,j] of pairs) {
    const chosen = costs[i][j];
    const otherTrack = costs.reduce((v,row,k) => k === i ? v : Math.min(v,row[j]), Infinity);
    const otherDetection = costs[i].slice(0,detections.length).reduce((v,x,k) => k === j ? v : Math.min(v,x), Infinity);
    if ((otherTrack < unmatchedCost && otherTrack - chosen < ambiguityMargin)
      || (otherDetection < unmatchedCost && otherDetection - chosen < ambiguityMargin)) continue;
    const old = retained[i], box = detections[j].box;
    const ox = (old.box.x1 + old.box.x2)/2, oy = (old.box.y1 + old.box.y2)/2;
    const nx = (box.x1 + box.x2)/2, ny = (box.y1 + box.y2)/2;
    const elapsed = Math.max(1, frameIndex - old.lastSeenFrame);
    matches.push({ track: { ...old, previousCenter: {x:ox,y:oy}, vx: old.vx * 0.5 + (nx-ox)/elapsed * 0.5,
      vy: old.vy * 0.5 + (ny-oy)/elapsed * 0.5, box, lastSeenFrame: frameIndex }, detectionIndex:j });
    used.add(i);
  }
  return { matches, retained: retained.filter((_,i) => !used.has(i)) };
}

export class RadiatorLineCounter {
  constructor({
    line,
    maxDistance = 90,
    maxMissedFrames = 8,
    minConfidence = 0.35,
    direction = "negative-to-positive",
    velocitySmoothing = 0.65,
    iouWeight = 18,
    shapeWeight = 20,
    maskWeight = 28,
    reidWindowFrames = 30,
    reidMaxDistance = maxDistance,
    maxLostTracks = 100,
  }) {
    if (!line || ![line.x1, line.y1, line.x2, line.y2].every(Number.isFinite)) {
      throw new TypeError("A line with finite x1,y1,x2,y2 coordinates is required.");
    }
    const lineDx = line.x2 - line.x1;
    const lineDy = line.y2 - line.y1;
    const lineLengthSquared = lineDx * lineDx + lineDy * lineDy;
    if (!Number.isFinite(lineDx) || !Number.isFinite(lineDy)
      || !Number.isFinite(lineLengthSquared) || lineLengthSquared <= 0) {
      throw new TypeError("Counting line must have a finite, non-zero length.");
    }
    if (!(maxDistance > 0) || !Number.isFinite(maxDistance)
      || !Number.isInteger(maxMissedFrames) || maxMissedFrames < 0) {
      throw new TypeError("maxDistance must be finite and positive; maxMissedFrames must be a non-negative integer.");
    }
    if (!Number.isFinite(minConfidence) || minConfidence < 0 || minConfidence > 1) {
      throw new TypeError("minConfidence must be a finite value between 0 and 1.");
    }
    if (!["negative-to-positive", "positive-to-negative", "both"].includes(direction)) {
      throw new TypeError("Unsupported crossing direction.");
    }
    if (!Number.isFinite(velocitySmoothing) || velocitySmoothing < 0 || velocitySmoothing >= 1
      || !Number.isFinite(iouWeight) || iouWeight < 0
      || !Number.isFinite(shapeWeight) || shapeWeight < 0
      || !Number.isFinite(maskWeight) || maskWeight < 0) {
      throw new TypeError("velocitySmoothing must be finite in [0,1); iouWeight and shapeWeight must be finite and non-negative.");
    }
    this.line = { ...line };
    this.maxDistance = maxDistance;
    this.maxMissedFrames = maxMissedFrames;
    this.minConfidence = minConfidence;
    this.direction = direction;
    this.velocitySmoothing = velocitySmoothing;
    this.iouWeight = iouWeight;
    this.shapeWeight = shapeWeight;
    this.maskWeight = maskWeight;
    if (!Number.isInteger(reidWindowFrames) || reidWindowFrames < 1
      || !Number.isFinite(reidMaxDistance) || reidMaxDistance <= 0
      || !Number.isInteger(maxLostTracks) || maxLostTracks < 1) {
      throw new TypeError("reidWindowFrames and maxLostTracks must be positive integers; reidMaxDistance must be finite and positive.");
    }
    this.reidWindowFrames = reidWindowFrames;
    this.reidMaxDistance = reidMaxDistance;
    this.maxLostTracks = maxLostTracks;
    this.frameIndex = 0;
    this.lostTracks = [];
    this.tracks = new Map();
    this.nextId = 1;
    this.total = 0;
  }

  update(detections = []) {
    if (!Array.isArray(detections)) {
      throw new TypeError("detections must be an array.");
    }
    this.frameIndex += 1;
    // Validate once, then consider high-confidence boxes first. This preserves
    // the previous strongest-box-wins rule while avoiding repeated comparisons
    // against weaker duplicates in dense detector output. Restore source order
    // afterwards so first-seen track IDs remain deterministic.
    const candidates = [];
    for (let index = 0; index < detections.length; index++) {
      const d = detections[index];
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y)
        || !Number.isFinite(d.width) || !Number.isFinite(d.height)
        || d.width <= 0 || d.height <= 0
        || !Number.isFinite(d.x + d.width) || !Number.isFinite(d.y + d.height)
        || !Number.isFinite(d.width * d.height)
        || !Number.isFinite(d.score) || d.score < this.minConfidence || d.score > 1) continue;
      candidates.push({ detection: d, center: centerOf(d), sourceIndex: index });
    }
    const ranked = candidates.slice().sort((a, b) =>
      b.detection.score - a.detection.score || a.sourceIndex - b.sourceIndex);
    const kept = [];
    for (const candidate of ranked) {
      let duplicate = false;
      for (const stronger of kept) {
        const maskOverlap = maskIntersectionOverUnion(candidate.detection, stronger.detection);
        const overlap = maskOverlap == null
          ? intersectionOverUnion(candidate.detection, stronger.detection) : maskOverlap;
        if (overlap > 0.98) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) kept.push(candidate);
    }
    const valid = kept.sort((a, b) => a.sourceIndex - b.sourceIndex);

    // Solve the whole frame assignment together. Dummy columns let a track
    // remain unmatched instead of stealing a detection from a better global match.
    const trackEntries = [...this.tracks.entries()];
    const unmatchedCost = this.maxDistance * 1.05;
    const invalidCost = unmatchedCost + this.maxDistance * 1000;

    // A single oversized detection may be the detector's merged view of two
    // radiators. Do not attach it to either identity or create a third track:
    // keep the existing tracks alive through their normal missed-frame window.
    const mergedDetectionIndices = new Set();
    for (let index = 0; index < valid.length; index++) {
      const box = valid[index].detection;
      const covered = trackEntries.filter(([, track]) => {
        const elapsed = track.missed + 1;
        const px = track.center.x + track.velocity.x * elapsed;
        const py = track.center.y + track.velocity.y * elapsed;
        return Math.abs(px - valid[index].center.x) <= box.width / 2 + track.box.width / 2
          && Math.abs(py - valid[index].center.y) <= box.height / 2 + track.box.height / 2;
      });
      if (covered.length < 2) continue;
      const typicalWidth = covered.reduce((sum, [, track]) => sum + track.box.width, 0) / covered.length;
      const typicalHeight = covered.reduce((sum, [, track]) => sum + track.box.height, 0) / covered.length;
      if (box.width > typicalWidth * 1.8 || box.height > typicalHeight * 1.8) {
        mergedDetectionIndices.add(index);
      }
    }
    const costs = trackEntries.map(([, track]) => {
      const elapsed = track.missed + 1;
      const predicted = {
        x: track.center.x + track.velocity.x * elapsed,
        y: track.center.y + track.velocity.y * elapsed,
      };
      const gate = this.maxDistance * Math.min(2.5, 1 + track.missed * 0.2);
      const detectionCosts = valid.map((item, index) => {
        if (mergedDetectionIndices.has(index)) return invalidCost;
        const distance = Math.hypot(item.center.x - predicted.x, item.center.y - predicted.y);
        if (distance > gate) return invalidCost;
        const widthMismatch = Math.abs(Math.log(track.box.width / item.detection.width));
        const heightMismatch = Math.abs(Math.log(track.box.height / item.detection.height));
        const shapePenalty = (widthMismatch + heightMismatch) * this.shapeWeight;
        const maskOverlap = maskIntersectionOverUnion(track.box, item.detection);
        const overlap = maskOverlap == null
          ? intersectionOverUnion(track.box, item.detection) : maskOverlap;
        const overlapWeight = maskOverlap == null ? this.iouWeight : this.maskWeight;
        return distance - overlap * overlapWeight + shapePenalty;
      });
      return detectionCosts.concat(new Array(trackEntries.length).fill(unmatchedCost));
    });
    const assignment = minimumCostAssignment(costs);
    const matchedTracks = new Set();
    const matchedDetections = new Set(mergedDetectionIndices);
    const matches = [];
    for (let row = 0; row < trackEntries.length; row++) {
      const index = assignment[row];
      if (index < 0 || index >= valid.length || costs[row][index] >= unmatchedCost) continue;
      const [id] = trackEntries[row];
      matchedTracks.add(id);
      matchedDetections.add(index);
      matches.push({ id, index });
    }

    const events = [];
    for (const match of matches) {
      const track = this.tracks.get(match.id);
      const current = valid[match.index];
      const elapsed = track.missed + 1;
      const measuredVelocity = {
        x: (current.center.x - track.center.x) / elapsed,
        y: (current.center.y - track.center.y) / elapsed,
      };
      const crossingStart = track.lastNonZeroCenter || track.center;
      if (!track.counted && this.crossed(crossingStart, current.center)) {
        track.counted = true;
        this.total += 1;
        events.push({ type: "radiator_counted", trackId: match.id, total: this.total });
      }
      const alpha = this.velocitySmoothing;
      track.velocity = {
        x: alpha * track.velocity.x + (1 - alpha) * measuredVelocity.x,
        y: alpha * track.velocity.y + (1 - alpha) * measuredVelocity.y,
      };
      track.previousCenter = track.center;
      if (signedSide(current.center, this.line) !== 0) {
        track.lastNonZeroCenter = current.center;
      }
      track.center = current.center;
      track.box = current.detection;
      track.score = current.detection.score;
      track.missed = 0;
      track.age += elapsed;
    }

    for (const [id, track] of this.tracks) {
      if (!matchedTracks.has(id)) track.missed += 1;
      if (track.missed > this.maxMissedFrames) {
        this.lostTracks.push({ id, box: { x1: track.box.x, y1: track.box.y,
          x2: track.box.x + track.box.width, y2: track.box.y + track.box.height },
          vx: track.velocity.x, vy: track.velocity.y,
          lastSeenFrame: Math.max(0, this.frameIndex - track.missed),
          counted: track.counted, age: track.age,
          lastNonZeroCenter: track.lastNonZeroCenter || track.center });
        this.tracks.delete(id);
      }
    }
    const remaining = valid.map((item,index) => ({item,index})).filter(x => !matchedDetections.has(x.index));
    const recovery = reidentifyArchivedTracks(this.lostTracks,
      remaining.map(x => ({box:{x1:x.item.detection.x,y1:x.item.detection.y,
        x2:x.item.detection.x+x.item.detection.width,y2:x.item.detection.y+x.item.detection.height}})),
      this.frameIndex, {windowFrames:this.reidWindowFrames,maxDistance:this.reidMaxDistance,maxLostTracks:this.maxLostTracks});
    this.lostTracks = recovery.retained;
    for (const match of recovery.matches) {
      const old = match.track, {item,index} = remaining[match.detectionIndex];
      const previous = old.lastNonZeroCenter || old.previousCenter
        || {x:(old.box.x1+old.box.x2)/2,y:(old.box.y1+old.box.y2)/2};
      if (!old.counted && this.crossed(previous,item.center)) {
        old.counted = true; this.total += 1;
        events.push({type:"radiator_counted",trackId:old.id,total:this.total});
      }
      this.tracks.set(old.id,{id:old.id,center:item.center,previousCenter:previous,
        lastNonZeroCenter: signedSide(item.center, this.line) !== 0 ? item.center : previous,
        velocity:{x:old.vx,y:old.vy},box:item.detection,score:item.detection.score,
        missed:0,age:(old.age||0)+Math.max(1,this.frameIndex-old.lastSeenFrame),counted:Boolean(old.counted)});
      matchedDetections.add(index);
    }

    for (let index = 0; index < valid.length; index++) {
      if (matchedDetections.has(index)) continue;
      const item = valid[index];
      const id = this.nextId++;
      this.tracks.set(id, {
        id,
        center: item.center,
        previousCenter: null,
        lastNonZeroCenter: signedSide(item.center, this.line) !== 0 ? item.center : null,
        velocity: { x: 0, y: 0 },
        box: item.detection,
        score: item.detection.score,
        missed: 0,
        age: 1,
        counted: false,
      });
    }

    return {
      total: this.total,
      activeTracks: [...this.tracks.values()].map(track => ({
        id: track.id,
        box: track.box,
        counted: track.counted,
        missed: track.missed,
        velocity: { ...track.velocity },
      })),
      events,
    };
  }

  crossed(previousPoint, currentPoint) {
    const previousSide = signedSide(previousPoint, this.line);
    const currentSide = signedSide(currentPoint, this.line);
    if (previousSide === 0 || currentSide === 0) return false;
    const negToPos = previousSide < 0 && currentSide > 0;
    const posToNeg = previousSide > 0 && currentSide < 0;
    const allowedDirection = this.direction === "both"
      ? negToPos || posToNeg
      : this.direction === "negative-to-positive" ? negToPos : posToNeg;
    if (!allowedDirection) return false;

    // Check the actual intersection with the finite counting segment.
    // A crossing of the infinite line extension must not count.
    const ratio = previousSide / (previousSide - currentSide);
    const intersectionX = previousPoint.x + ratio * (currentPoint.x - previousPoint.x);
    const intersectionY = previousPoint.y + ratio * (currentPoint.y - previousPoint.y);
    const lineX = this.line.x2 - this.line.x1;
    const lineY = this.line.y2 - this.line.y1;
    const lengthSquared = lineX * lineX + lineY * lineY;
    const projection = ((intersectionX - this.line.x1) * lineX
      + (intersectionY - this.line.y1) * lineY) / lengthSquared;
    return projection >= 0 && projection <= 1;
  }

  reset() {
    this.tracks.clear();
    this.lostTracks = [];
    this.frameIndex = 0;
    this.nextId = 1;
    this.total = 0;
  }
}
