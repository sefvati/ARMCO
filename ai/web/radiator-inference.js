/**
 * Browser-side inference adapter for a single-class YOLO26 detection ONNX export.
 *
 * Expected export: Ultralytics YOLO26 detect, ONNX, fixed NCHW input, nms=False.
 * Expected output: [1, maxDet, 6] rows: x1,y1,x2,y2,confidence,classId.
 *
 * The main page loads the published radiator model automatically from
 * ai/artifacts/radiator_detector.onnx; no image or model selection is needed
 * during normal counting. A real radiator-trained checkpoint and output
 * verification are still required before automatic detection can operate.
 */

export function decodeYolo26(output, options = {}) {
  const {
    inputWidth,
    inputHeight,
    originalWidth,
    originalHeight,
    scale,
    padX = 0,
    padY = 0,
    confidenceThreshold = 0.35,
    classId = 0,
  } = options;

  if (!output || typeof output.length !== "number") {
    throw new TypeError("Model output must be a flat or nested numeric tensor.");
  }
  if (!Number.isFinite(confidenceThreshold) || confidenceThreshold < 0 || confidenceThreshold > 1) {
    throw new TypeError("confidenceThreshold must be between 0 and 1.");
  }
  if (!Number.isInteger(classId) || classId < 0) {
    throw new TypeError("classId must be a non-negative integer.");
  }
  for (const [name, value] of Object.entries({
    inputWidth, inputHeight, originalWidth, originalHeight, scale,
  })) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new TypeError(`Invalid ${name}: expected a positive number.`);
    }
  }

  for (const [name, value] of Object.entries({ padX, padY })) {
    if (!Number.isFinite(value) || value < 0) {
      throw new TypeError(`Invalid ${name}: expected a finite non-negative number.`);
    }
  }

  // Accept a Float32Array, or the common [1, detections, 6] nested array.
  let rows;
  if (ArrayBuffer.isView(output)) {
    if (output.length % 6 !== 0) throw new Error("YOLO26 output length must be divisible by 6.");
    rows = [];
    for (let i = 0; i < output.length; i += 6) {
      rows.push([output[i], output[i + 1], output[i + 2], output[i + 3], output[i + 4], output[i + 5]]);
    }
  } else {
    rows = output;
    if (Array.isArray(rows) && rows.length === 1 && Array.isArray(rows[0])) rows = rows[0];
  }

  if (!Array.isArray(rows)) throw new TypeError("Unsupported YOLO26 output layout.");
  const detections = [];
  for (const row of rows) {
    if (!row || row.length < 6) continue;
    const [x1, y1, x2, y2, score, rawClass] = row;
    if (![x1, y1, x2, y2, score, rawClass].every(Number.isFinite)) continue;
    // Reject malformed confidence/class values instead of silently rounding them.
    if (score < 0 || score > 1 || !Number.isInteger(rawClass)) continue;
    if (rawClass !== classId || score < confidenceThreshold) continue;

    // Undo letterbox: model coordinates -> original image coordinates.
    const left = Math.max(0, Math.min(originalWidth, (x1 - padX) / scale));
    const top = Math.max(0, Math.min(originalHeight, (y1 - padY) / scale));
    const right = Math.max(0, Math.min(originalWidth, (x2 - padX) / scale));
    const bottom = Math.max(0, Math.min(originalHeight, (y2 - padY) / scale));
    if (right <= left || bottom <= top) continue;

    detections.push({
      classId,
      label: "radiator",
      score,
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
      x1: left,
      y1: top,
      x2: right,
      y2: bottom,
    });
  }
  return detections;
}

export class RadiatorOnnxDetector {
  constructor({ ort, modelUrl, modelData = null, confidenceThreshold = 0.35, inputSize = 640 }) {
    if (!ort?.InferenceSession || !ort?.Tensor) {
      throw new TypeError("Pass ONNX Runtime Web as the ort dependency.");
    }
    if ((!modelData && (typeof modelUrl !== "string" || !modelUrl.trim()))
      || (modelData && !(modelData instanceof ArrayBuffer) && !ArrayBuffer.isView(modelData))) {
      throw new TypeError("Pass a non-empty modelUrl or binary modelData (ArrayBuffer/TypedArray).");
    }
    if (!Number.isFinite(confidenceThreshold) || confidenceThreshold < 0 || confidenceThreshold > 1) {
      throw new TypeError("confidenceThreshold must be between 0 and 1.");
    }
    if (!Number.isInteger(inputSize) || inputSize < 32) {
      throw new TypeError("inputSize must be an integer of at least 32 pixels.");
    }
    this.ort = ort;
    this.modelUrl = modelUrl;
    this.modelData = modelData;
    this.confidenceThreshold = confidenceThreshold;
    this.inputSize = inputSize;
    this.session = null;
    this.canvas = null;
    this.context = null;
    this.inputBuffer = null;
  }

  async load() {
    // Prefer GPU acceleration when the browser exposes WebGPU, but never
    // make WebGPU a hard requirement: many Android browsers need the WASM path.
    const providers = [];
    if (typeof navigator !== "undefined" && navigator.gpu) providers.push("webgpu");
    providers.push("wasm");
    let lastError;
    for (const provider of providers) {
      try {
        this.session = await this.ort.InferenceSession.create(this.modelData || this.modelUrl, {
          executionProviders: [provider],
          graphOptimizationLevel: "all",
        });
        this.executionProvider = provider;
        this.modelData = null;
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!this.session) {
      throw new Error(`Could not initialize ONNX Runtime (WebGPU/WASM): ${lastError?.message || lastError || "unknown error"}`);
    }
    const input = this.session.inputNames?.[0];
    const output = this.session.outputNames?.[0];
    if (!input || !output) {
      const reason = !input ? "ONNX model has no input." : "ONNX model has no output.";
      await this.session.release();
      this.session = null;
      throw new Error(reason);
    }
    this.inputName = input;
    this.outputName = output;
    return this;
  }

  async detect(source) {
    if (!this.session) throw new Error("Call load() before detect().");
    if (!source || typeof source !== "object") {
      throw new TypeError("Source must be a video, image, or canvas element.");
    }
    const originalWidth = source.videoWidth || source.naturalWidth || source.width;
    const originalHeight = source.videoHeight || source.naturalHeight || source.height;
    if (!Number.isFinite(originalWidth) || !Number.isFinite(originalHeight) ||
        originalWidth <= 0 || originalHeight <= 0) {
      throw new Error("Source image dimensions must be finite positive numbers.");
    }

    const size = this.inputSize;
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.width = size;
      this.canvas.height = size;
      this.context = this.canvas.getContext("2d", { willReadFrequently: true });
      if (!this.context) throw new Error("Could not create a 2D canvas context for camera preprocessing.");
    }
    const canvas = this.canvas;
    const context = this.context;
    const scale = Math.min(size / originalWidth, size / originalHeight);
    const resizedWidth = Math.round(originalWidth * scale);
    const resizedHeight = Math.round(originalHeight * scale);
    const padX = (size - resizedWidth) / 2;
    const padY = (size - resizedHeight) / 2;

    context.fillStyle = "rgb(114,114,114)";
    context.fillRect(0, 0, size, size);
    context.drawImage(source, padX, padY, resizedWidth, resizedHeight);

    const rgba = context.getImageData(0, 0, size, size).data;
    const planeSize = size * size;
    if (!this.inputBuffer || this.inputBuffer.length !== 3 * planeSize) {
      this.inputBuffer = new Float32Array(3 * planeSize);
    }
    const input = this.inputBuffer;
    for (let pixel = 0; pixel < planeSize; pixel++) {
      const offset = pixel * 4;
      input[pixel] = rgba[offset] / 255;
      input[planeSize + pixel] = rgba[offset + 1] / 255;
      input[2 * planeSize + pixel] = rgba[offset + 2] / 255;
    }

    const tensor = new this.ort.Tensor("float32", input, [1, 3, size, size]);
    let results;
    try {
      results = await this.session.run({ [this.inputName]: tensor });
    const output = results[this.outputName];
    if (!output?.data) throw new Error("Expected ONNX output tensor was not returned.");
    if (!ArrayBuffer.isView(output.data)) throw new Error("ONNX output data must be a typed numeric array.");
    if (output.data.length % 6 !== 0) throw new Error("Incompatible ONNX output: expected rows of 6 values (x1,y1,x2,y2,confidence,classId).");
    if (Array.isArray(output.dims) && output.dims.length) {
      if (output.dims.length !== 3) {
        throw new Error(`Incompatible ONNX output shape [${output.dims.join(",")}]: expected [1, maxDet, 6].`);
      }
      if (output.dims[2] !== 6) {
        throw new Error(`Incompatible ONNX output shape [${output.dims.join(",")}]: last dimension must be 6.`);
      }
      if (output.dims[0] !== 1) {
        throw new Error(`Incompatible ONNX output batch size ${output.dims[0]}: expected 1.`);
      }
      if (!Number.isInteger(output.dims[1]) || output.dims[1] <= 0) {
        throw new Error("Incompatible ONNX output: maxDet dimension must be a positive integer.");
      }
      const expectedValues = output.dims[0] * output.dims[1] * output.dims[2];
      if (expectedValues !== output.data.length) {
        throw new Error(`Incompatible ONNX output shape [${output.dims.join(",")}]: shape requires ${expectedValues} values but tensor contains ${output.data.length}.`);
      }
    }

      return decodeYolo26(output.data, {
        inputWidth: size,
        inputHeight: size,
        originalWidth,
        originalHeight,
        scale,
        padX,
        padY,
        confidenceThreshold: this.confidenceThreshold,
        classId: 0,
      });
    } finally {
      // ONNX Runtime tensors can own GPU resources; release them on every path.
      const tensors = new Set([tensor, ...Object.values(results || {})]);
      for (const value of tensors) {
        try {
          if (typeof value?.dispose === "function") value.dispose();
        } catch (_) {
          // Cleanup must not hide the inference or decoding error.
        }
      }
    }
  }

  async dispose() {
    if (this.session) await this.session.release();
    this.session = null;
    this.canvas = null;
    this.context = null;
    this.inputBuffer = null;
  }
}
