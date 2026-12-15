import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const moduleSource = await readFile(new URL("./radiator-inference.js", import.meta.url), "utf8");
const { decodeYolo26 } = await import(`data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`);

const base = {
  inputWidth: 640,
  inputHeight: 640,
  originalWidth: 640,
  originalHeight: 640,
  scale: 1,
  confidenceThreshold: 0.35,
  classId: 0,
};

test("decodes a valid radiator box", () => {
  const result = decodeYolo26([[[10, 20, 110, 220, 0.9, 0]]], base);
  assert.equal(result.length, 1);
  assert.deepEqual(
    { x: result[0].x, y: result[0].y, width: result[0].width, height: result[0].height },
    { x: 10, y: 20, width: 100, height: 200 },
  );
});

test("filters low confidence and other classes", () => {
  const result = decodeYolo26([[[0, 0, 20, 20, 0.2, 0], [0, 0, 20, 20, 0.95, 1]]], base);
  assert.equal(result.length, 0);
});

test("reverses letterbox padding and scale", () => {
  const result = decodeYolo26([[[160, 80, 480, 400, 0.8, 0]]], {
    ...base,
    inputWidth: 640,
    inputHeight: 640,
    originalWidth: 1280,
    originalHeight: 640,
    scale: 0.5,
    padX: 0,
    padY: 160,
  });
  assert.equal(result.length, 1);
  assert.deepEqual(
    { x: result[0].x, y: result[0].y, width: result[0].width, height: result[0].height },
    { x: 320, y: 0, width: 640, height: 480 },
  );
});

test("accepts flat Float32Array output and rejects malformed shape", () => {
  const result = decodeYolo26(new Float32Array([1, 2, 11, 12, 0.8, 0]), base);
  assert.equal(result.length, 1);
  assert.throws(() => decodeYolo26(new Float32Array([1, 2, 3]), base), /divisible by 6/);
});


test("reuses the preprocessing buffer across consecutive inference frames", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const originalDocument = globalThis.document;
  let frame = 0;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            fillRect() {},
            drawImage() {},
            getImageData(_x, _y, width, height) {
              const data = new Uint8ClampedArray(width * height * 4);
              for (let i = 0; i < data.length; i += 4) {
                data[i + (frame % 2)] = 255;
                data[i + 3] = 255;
              }
              frame++;
              return { data };
            },
          };
        },
      };
    },
  };
  const tensorInputs = [];
  class Tensor {
    constructor(_type, data, dims) {
      this.data = data;
      this.dims = dims;
      tensorInputs.push(data);
    }
  }
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async run() {
      return { output: { data: new Float32Array([1, 1, 5, 5, 0.9, 0]) } };
    },
    async release() {},
  };
  const ort = {
    Tensor,
    InferenceSession: { async create() { return session; } },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model", inputSize: 32 });
    await detector.load();
    const source = { videoWidth: 8, videoHeight: 8 };
    assert.equal((await detector.detect(source)).length, 1);
    const firstBuffer = tensorInputs[0];
    assert.equal((await detector.detect(source)).length, 1);
    assert.equal(tensorInputs.length, 2);
    assert.equal(tensorInputs[1], firstBuffer);
    assert.deepEqual([...tensorInputs[1].slice(0, 3)], [0, 0, 0]);
    assert.deepEqual([...tensorInputs[1].slice(32 * 32, 32 * 32 + 3)], [1, 1, 1]);
    await detector.dispose();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});


test("rejects ONNX outputs whose final dimension is not six", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            fillRect() {},
            drawImage() {},
            getImageData(_x, _y, width, height) {
              return { data: new Uint8ClampedArray(width * height * 4) };
            },
          };
        },
      };
    },
  };
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async run() {
      return { output: { data: new Float32Array(60), dims: [1, 6, 10] } };
    },
    async release() {},
  };
  const ort = {
    Tensor: class { constructor() {} },
    InferenceSession: { async create() { return session; } },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model", inputSize: 32 });
    await detector.load();
    await assert.rejects(
      detector.detect({ videoWidth: 8, videoHeight: 8 }),
      /last dimension must be 6/,
    );
    await detector.dispose();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});


test("rejects ONNX output tensors whose declared dimensions do not match their data", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        getContext() {
          return {
            fillRect() {},
            drawImage() {},
            getImageData(_x, _y, width, height) {
              return { data: new Uint8ClampedArray(width * height * 4) };
            },
          };
        },
      };
    },
  };
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async run() {
      return { output: { data: new Float32Array(6), dims: [1, 10, 6] } };
    },
    async release() {},
  };
  const ort = {
    Tensor: class { constructor() {} },
    InferenceSession: { async create() { return session; } },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model", inputSize: 32 });
    await detector.load();
    await assert.rejects(
      detector.detect({ videoWidth: 8, videoHeight: 8 }),
      /shape requires 60 values but tensor contains 6/,
    );
    await detector.dispose();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});


test("falls back to WASM when WebGPU session initialization fails", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const originalNavigator = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { gpu: {} },
  });
  const providers = [];
  const session = { inputNames: ["images"], outputNames: ["output"], async release() {} };
  const ort = {
    Tensor: class {},
    InferenceSession: {
      async create(_url, options) {
        const provider = options.executionProviders[0];
        providers.push(provider);
        if (provider === "webgpu") throw new Error("GPU adapter unavailable");
        return session;
      },
    },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model" });
    await detector.load();
    assert.deepEqual(providers, ["webgpu", "wasm"]);
    assert.equal(detector.executionProvider, "wasm");
    await detector.dispose();
  } finally {
    if (originalNavigator === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: originalNavigator,
    });
  }
});


test("releases an unusable ONNX session when model metadata is invalid", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  let released = false;
  const ort = {
    Tensor: class {},
    InferenceSession: {
      async create() {
        return {
          inputNames: [],
          outputNames: ["output"],
          async release() { released = true; },
        };
      },
    },
  };
  const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model" });
  await assert.rejects(detector.load(), /ONNX model has no input/);
  assert.equal(released, true);
  assert.equal(detector.session, null);
});


test("rejects invalid detector configuration before creating a session", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const ort = { Tensor: class {}, InferenceSession: { async create() { throw new Error("must not be called"); } } };
  for (const options of [
    { modelUrl: "", inputSize: 640, confidenceThreshold: 0.4, pattern: /modelUrl/ },
    { modelUrl: "mock:model", inputSize: 640, confidenceThreshold: 1.1, pattern: /confidenceThreshold/ },
    { modelUrl: "mock:model", inputSize: 0, confidenceThreshold: 0.4, pattern: /inputSize/ },
    { modelUrl: "mock:model", inputSize: 640.5, confidenceThreshold: 0.4, pattern: /inputSize/ },
  ]) {
    assert.throws(
      () => new RadiatorOnnxDetector({ ort, modelUrl: options.modelUrl, inputSize: options.inputSize, confidenceThreshold: options.confidenceThreshold }),
      options.pattern,
    );
  }
});


test("rejects non-finite or non-positive camera frame dimensions before canvas work", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  let canvasCreated = false;
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      canvasCreated = true;
      throw new Error("canvas should not be created for invalid dimensions");
    },
  };
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async run() { throw new Error("inference should not run"); },
    async release() {},
  };
  const ort = {
    Tensor: class {},
    InferenceSession: { async create() { return session; } },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model", inputSize: 32 });
    await detector.load();
    for (const source of [
      { videoWidth: 0, videoHeight: 8 },
      { videoWidth: 8, videoHeight: Infinity },
      { videoWidth: NaN, videoHeight: 8 },
      { videoWidth: -8, videoHeight: 8 },
      null,
    ]) {
      await assert.rejects(detector.detect(source), /Source|dimensions/);
    }
    assert.equal(canvasCreated, false);
    await detector.dispose();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});


test("clips boxes to the source frame and discards boxes outside the image", () => {
  const result = decodeYolo26([
    [-20, 10, 120, 80, 0.9, 0],
    [700, 10, 760, 80, 0.9, 0],
    [10, 10, 20, 20, 0.9, 0],
  ], { ...base, originalWidth: 100, originalHeight: 100 });
  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map(({ x, y, width, height }) => ({ x, y, width, height })),
    [
      { x: 0, y: 10, width: 100, height: 70 },
      { x: 10, y: 10, width: 10, height: 10 },
    ],
  );
});

test("rejects malformed rows and non-finite confidence values without emitting detections", () => {
  const result = decodeYolo26([
    null,
    [1, 2, 3],
    [1, 2, 20, 20, NaN, 0],
    [1, 2, 20, 20, 1.2, 0],
    [1, 2, 20, 20, 0.9, 0.5],
    [20, 20, 10, 30, 0.9, 0],
  ], base);
  assert.equal(result.length, 0);
});

test("keeps detections exactly at the configured confidence threshold", () => {
  const result = decodeYolo26([
    [10, 10, 30, 30, 0.35, 0],
    [40, 40, 60, 60, 0.349, 0],
  ], base);
  assert.equal(result.length, 1);
  assert.equal(result[0].score, 0.35);
});

test("rejects invalid letterbox geometry before decoding", () => {
  for (const options of [
    { ...base, scale: 0 },
    { ...base, scale: Infinity },
    { ...base, originalWidth: 0 },
    { ...base, padX: -1 },
    { ...base, padY: NaN },
  ]) {
    assert.throws(() => decodeYolo26([], options), /Invalid/);
  }
});


test("reuses the preprocessing tensor buffer across frames and releases it on dispose", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            fillRect() {},
            drawImage() {},
            getImageData(_x, _y, width, height) {
              return { data: new Uint8ClampedArray(width * height * 4) };
            },
          };
        },
      };
    },
  };
  const tensors = [];
  let released = false;
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async run(feeds) {
      tensors.push(feeds.images.data);
      return { output: { data: new Float32Array(6), dims: [1, 1, 6] } };
    },
    async release() { released = true; },
  };
  const ort = {
    Tensor: class { constructor(_type, data) { this.data = data; } },
    InferenceSession: { async create() { return session; } },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model", inputSize: 32 });
    await detector.load();
    await detector.detect({ videoWidth: 64, videoHeight: 48 });
    await detector.detect({ videoWidth: 64, videoHeight: 48 });
    assert.equal(tensors.length, 2);
    assert.equal(tensors[0], tensors[1], "the same Float32Array should be reused between frames");
    assert.equal(tensors[0].length, 3 * 32 * 32);
    await detector.dispose();
    assert.equal(released, true);
    assert.equal(detector.inputBuffer, null);
    assert.equal(detector.canvas, null);
    assert.equal(detector.context, null);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test("loads a fetched binary model without issuing a second URL request", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const modelBytes = new Uint8Array([1, 2, 3, 4]).buffer;
  let receivedModel;
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async release() {},
  };
  const ort = {
    Tensor: class {},
    InferenceSession: {
      async create(model, options) {
        receivedModel = model;
        assert.deepEqual(options.executionProviders, ["wasm"]);
        return session;
      },
    },
  };
  const detector = new RadiatorOnnxDetector({
    ort,
    modelData: modelBytes,
    confidenceThreshold: 0.4,
  });
  await detector.load();
  assert.equal(receivedModel, modelBytes);
  assert.equal(detector.modelData, null);
  await detector.dispose();
});


test("disposes input and output tensors after successful and failed inference", async () => {
  const { RadiatorOnnxDetector } = await import(
    `data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`
  );
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return { fillRect() {}, drawImage() {}, getImageData(_x, _y, width, height) {
            return { data: new Uint8ClampedArray(width * height * 4) };
          } };
        },
      };
    },
  };
  let inputDisposed = 0;
  let outputDisposed = 0;
  let runs = 0;
  const session = {
    inputNames: ["images"],
    outputNames: ["output"],
    async run() {
      runs++;
      return { output: {
        data: new Float32Array([1, 1, 5, 5, 0.9, 0]),
        dims: runs === 1 ? [1, 1, 6] : [1, 1, 5],
        dispose() { outputDisposed++; },
      } };
    },
    async release() {},
  };
  const ort = {
    Tensor: class { constructor() {} dispose() { inputDisposed++; } },
    InferenceSession: { async create() { return session; } },
  };
  try {
    const detector = new RadiatorOnnxDetector({ ort, modelUrl: "mock:model", inputSize: 32 });
    await detector.load();
    assert.equal((await detector.detect({ videoWidth: 8, videoHeight: 8 })).length, 1);
    await assert.rejects(detector.detect({ videoWidth: 8, videoHeight: 8 }), /last dimension must be 6/);
    assert.equal(inputDisposed, 2, "input tensors must be disposed after every run");
    assert.equal(outputDisposed, 2, "output tensors must be disposed even when validation fails");
    await detector.dispose();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
