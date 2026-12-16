import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../../sw.js", import.meta.url), "utf8");

function createWorker(network = async () => new Response("network"), { failPut = false } = {}) {
  const keyOf = key => { const value = typeof key === "string" ? key : key.url; return new URL(value, "https://example.test/").href; };
  const handlers = {}, stores = new Map();
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async addAll(paths) { for (const path of paths) store.set(keyOf(path), new Response(path)); },
        async match(key) { return store.get(keyOf(key)); },
        async put(key, value) { if (failPut) throw new Error("storage quota exceeded"); store.set(keyOf(key), value); },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(key) {
      for (const store of stores.values()) {
        const value = store.get(typeof key === "string" ? key : key.url);
        if (value) return value;
      }
    },
  };
  const self = {
    location: { origin: "https://example.test" }, clients: { claim: async () => {} },
    addEventListener(type, callback) { handlers[type] = callback; }, skipWaiting: async () => {},
  };
  vm.runInNewContext(source, { self, caches, fetch: network, URL, Response, Promise });
  return { handlers, caches };
}

async function install(worker) {
  let pending;
  worker.handlers.install({ waitUntil(value) { pending = value; } });
  await pending;
}

async function request(worker, req) {
  let pending;
  worker.handlers.fetch({ request: req, respondWith(value) { pending = value; } });
  assert.ok(pending);
  return pending;
}

test("navigation uses network and updates cached app shell", async () => {
  const worker = createWorker(async () => new Response("fresh app shell"));
  const response = await request(worker, { method: "GET", mode: "navigate", url: "https://example.test/app/" });
  assert.equal(await response.text(), "fresh app shell");
  const cache = await worker.caches.open("armco-v11");
  assert.equal(await (await cache.match("https://example.test/app/")).text(), "fresh app shell");
});

test("navigation falls back to precached index when offline", async () => {
  const worker = createWorker(async () => { throw new Error("offline"); });
  await install(worker);
  const response = await request(worker, { method: "GET", mode: "navigate", url: "https://example.test/" });
  assert.equal(await response.text(), "./");
});

test("same-origin static assets are served cache-first", async () => {
  let networkCalls = 0;
  const worker = createWorker(async () => { networkCalls++; return new Response("network"); });
  await install(worker);
  const response = await request(worker, { method: "GET", mode: "cors", url: "https://example.test/app.js" });
  assert.equal(await response.text(), "./app.js");
  assert.equal(networkCalls, 0);
});

test("install precaches all declared PWA launcher icons including Android PNG", async () => {
  const worker = createWorker();
  await install(worker);
  const cache = await worker.caches.open("armco-v11");
  for (const icon of [
    "./icons/radiator.svg",
    "./icons/radiator-192.svg",
    "./icons/radiator-192.png",
    "./icons/radiator-512.svg",
    "./icons/radiator-maskable.svg",
    "./assets/automotive-radiator.webp",
    "./ai/web/backup.js",
  ]) {
    const response = await cache.match(icon);
    assert.ok(response, `missing precached launcher icon: ${icon}`);
  }
});

test("trained ONNX model is cached after download and available offline", async () => {
  let online = true;
  const worker = createWorker(async () => {
    if (!online) throw new Error("offline");
    return new Response("trained-model-bytes");
  });
  const url = "https://example.test/ai/artifacts/radiator_detector.onnx";
  const first = await request(worker, { method: "GET", mode: "cors", url });
  assert.equal(await first.text(), "trained-model-bytes");
  online = false;
  const second = await request(worker, { method: "GET", mode: "cors", url });
  assert.equal(await second.text(), "trained-model-bytes");
});

test("model download remains usable when browser cache storage is full", async () => {
  const worker = createWorker(async () => new Response("model-from-network"), { failPut: true });
  const url = "https://example.test/ai/artifacts/radiator_detector.onnx";
  const response = await request(worker, { method: "GET", mode: "cors", url });
  assert.equal(await response.text(), "model-from-network");
});
