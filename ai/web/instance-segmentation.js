/**
 * Generic instance-segmentation output contract for ARMCO.
 *
 * This module does not run a neural network. It validates and normalizes
 * per-instance masks/polygons emitted by a segmentation model so the tracking
 * and counting pipeline can consume visible objects of different classes.
 * Coordinates are expressed in the source-frame pixel space.
 */

function polygonArea(points) {
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    twiceArea += current.x * next.y - next.x * current.y;
  }
  return Math.abs(twiceArea) / 2;
}

function normalizePolygon(polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return null;
  const points = polygon.map(point => {
    if (Array.isArray(point) && point.length >= 2) {
      return { x: Number(point[0]), y: Number(point[1]) };
    }
    if (point && typeof point === "object") {
      return { x: Number(point.x), y: Number(point.y) };
    }
    return null;
  });
  if (points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return null;
  }
  return points;
}

function boundsFromPolygon(points) {
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const x1 = Math.min(...xs), y1 = Math.min(...ys);
  const x2 = Math.max(...xs), y2 = Math.max(...ys);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1, x1, y1, x2, y2 };
}

function boundsFromMask(data, width, height) {
  if (!ArrayBuffer.isView(data) || data instanceof DataView
    || !Number.isInteger(width) || width < 1
    || !Number.isInteger(height) || height < 1
    || data.length !== width * height) return null;

  let minX = width, minY = height, maxX = -1, maxY = -1, area = 0;
  for (let index = 0; index < data.length; index++) {
    if (!(Number(data[index]) > 0)) continue;
    const x = index % width, y = Math.floor(index / width);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    area++;
  }
  if (!area) return null;
  return {
    bounds: {
      x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1,
      x1: minX, y1: minY, x2: maxX + 1, y2: maxY + 1,
    },
    area,
  };
}

function clipBounds(bounds, frameWidth, frameHeight) {
  if (frameWidth == null && frameHeight == null) return bounds;
  if (!Number.isFinite(frameWidth) || frameWidth <= 0
    || !Number.isFinite(frameHeight) || frameHeight <= 0) {
    throw new TypeError("frameWidth and frameHeight must both be positive when clipping is enabled.");
  }
  const x1 = Math.max(0, Math.min(frameWidth, bounds.x1));
  const y1 = Math.max(0, Math.min(frameHeight, bounds.y1));
  const x2 = Math.max(0, Math.min(frameWidth, bounds.x2));
  const y2 = Math.max(0, Math.min(frameHeight, bounds.y2));
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1, x1, y1, x2, y2 };
}

/**
 * Convert segmentation predictions into the box + identity metadata contract
 * used by ARMCO's tracker. A visible mask is preferred over a bounding box:
 * two touching/overlapping objects can then retain separate instance masks.
 */
export function normalizeInstancePredictions(predictions, {
  confidenceThreshold = 0.35,
  minVisiblePixels = 4,
  maxInstances = 300,
  frameWidth = null,
  frameHeight = null,
} = {}) {
  if (!Array.isArray(predictions)) throw new TypeError("predictions must be an array.");
  if (!Number.isFinite(confidenceThreshold) || confidenceThreshold < 0 || confidenceThreshold > 1) {
    throw new TypeError("confidenceThreshold must be between 0 and 1.");
  }
  if (!Number.isInteger(minVisiblePixels) || minVisiblePixels < 1
    || !Number.isInteger(maxInstances) || maxInstances < 1) {
    throw new TypeError("minVisiblePixels and maxInstances must be positive integers.");
  }
  if ((frameWidth == null) !== (frameHeight == null)) {
    throw new TypeError("frameWidth and frameHeight must be provided together.");
  }

  const normalized = [];
  for (const prediction of predictions) {
    if (!prediction || typeof prediction !== "object") continue;
    const score = Number(prediction.score ?? prediction.confidence);
    const classId = Number(prediction.classId ?? prediction.class_id ?? 0);
    if (!Number.isFinite(score) || score < confidenceThreshold || score > 1
      || !Number.isInteger(classId) || classId < 0) continue;

    const mask = prediction.mask && typeof prediction.mask === "object" ? prediction.mask : null;
    const maskData = mask?.data ?? prediction.maskData;
    const maskWidth = Number(mask?.width ?? prediction.maskWidth);
    const maskHeight = Number(mask?.height ?? prediction.maskHeight);
    const hasMask = maskData != null;
    let bounds, visibleArea, polygon = null;

    if (hasMask) {
      const measured = boundsFromMask(maskData, maskWidth, maskHeight);
      if (!measured || measured.area < minVisiblePixels) continue;
      bounds = measured.bounds;
      visibleArea = measured.area;
    } else {
      polygon = normalizePolygon(prediction.polygon);
      if (!polygon) continue;
      visibleArea = polygonArea(polygon);
      if (!Number.isFinite(visibleArea) || visibleArea < minVisiblePixels) continue;
      bounds = boundsFromPolygon(polygon);
    }

    bounds = clipBounds(bounds, frameWidth, frameHeight);
    if (!bounds) continue;

    const visibility = prediction.visibility == null ? null : Number(prediction.visibility);
    normalized.push({
      ...bounds,
      classId,
      label: String(prediction.label ?? prediction.className ?? `class_${classId}`),
      score,
      visibleArea,
      visibility: Number.isFinite(visibility) && visibility >= 0 && visibility <= 1
        ? visibility : null,
      polygon,
      mask: hasMask ? { data: maskData, width: maskWidth, height: maskHeight } : null,
    });
    if (normalized.length >= maxInstances) break;
  }
  return normalized;
}
