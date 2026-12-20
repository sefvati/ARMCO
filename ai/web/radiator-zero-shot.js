/**
 * Zero-shot automotive radiator detector for ARMCO.
 * Uses the public OWLv2 ONNX model through Transformers.js in the browser.
 * First load requires an internet connection; model assets are cached by the browser.
 * This is a general open-vocabulary detector, not a radiator-specific trained model.
 */
let detectorPromise = null;
const MODEL = "Xenova/owlv2-base-patch16";
const LABELS = [
  "a car radiator",
  "an automotive radiator",
  "a vehicle cooling radiator",
  "a car heater core"
];
const MIN_SCORE = 0.22;

export class RadiatorZeroShotDetector {
  constructor() {
    this.detector = null;
    this.executionProvider = "WebGPU/WASM";
    this.canvas = document.createElement("canvas");
    this.context = this.canvas.getContext("2d", { willReadFrequently: false });
    if (!this.context) throw new Error("مرورگر امکان پردازش تصویر را فراهم نکرد.");
  }

  async load() {
    if (!detectorPromise) {
      detectorPromise = (async () => {
        const { pipeline, env } = await import(
          "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2"
        );
        env.allowLocalModels = false;
        env.useBrowserCache = true;
        return pipeline("zero-shot-object-detection", MODEL, {
          dtype: "q8",
          device: navigator.gpu ? "webgpu" : "wasm"
        });
      })().catch(error => {
        detectorPromise = null;
        throw error;
      });
    }
    this.detector = await detectorPromise;
    return this;
  }

  async detect(source) {
    if (!this.detector) throw new Error("ابتدا مدل تشخیص را بارگذاری کنید.");
    const width = source.videoWidth || source.naturalWidth || source.width;
    const height = source.videoHeight || source.naturalHeight || source.height;
    if (!width || !height) return [];
    // Limit inference resolution to reduce memory pressure on Android phones.
    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));
    this.canvas.width = outW;
    this.canvas.height = outH;
    this.context.drawImage(source, 0, 0, outW, outH);
    const predictions = await this.detector(this.canvas, LABELS, {
      threshold: MIN_SCORE,
      percentage: false
    });
    const best = [];
    for (const item of predictions || []) {
      const box = item.box || {};
      const left = Math.max(0, Math.min(width, Number(box.xmin) / scale));
      const top = Math.max(0, Math.min(height, Number(box.ymin) / scale));
      const right = Math.max(0, Math.min(width, Number(box.xmax) / scale));
      const bottom = Math.max(0, Math.min(height, Number(box.ymax) / scale));
      const score = Number(item.score);
      if (!Number.isFinite(score) || score < MIN_SCORE || right <= left || bottom <= top) continue;
      best.push({
        classId: 0,
        label: "radiator",
        score,
        x: left, y: top, width: right - left, height: bottom - top,
        x1: left, y1: top, x2: right, y2: bottom
      });
    }
    return best;
  }

  async dispose() {
    // Keep the shared pipeline in memory for quick camera restarts.
    this.canvas.width = this.canvas.height = 1;
  }
}
