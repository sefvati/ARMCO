import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../../sw.js", import.meta.url), "utf8");

function createWorker(network = async () => new Response("network")) {
  const handlers = {}, stores = new Map();
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async addAll(paths) { for (const path of paths) store.set(path, new Response(path)); },
        async match(key) { return store.get(typeof key === "string" ? key : key.url); },
        async put(key, value) { store.set(typeof key === "string" ? key : key.url, value); },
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

async function install(worker) {\n  let pending;\n  worker.handlers.install({ waitUntil(value) { pending = value; } });\n  await pending;\n}\n\nasync function request(worker, req) {
  let pending;
  worker.handlers.fetch({ request: req, respondWith(value) { pending = value; } });
  assert.ok(pending);
  return pending;
}

test("navigation uses network and updates cached app shell", async () => {
  const worker = createWorker(async () => new Response("fresh app shell"));
  const response = await request(worker, { method: "GET", mode: "navigate", url: "https://example.test/app/" });
  assert.equal(await response.text(), "fresh app shell");
  const cache = await worker.caches.open("radiator-counter-v11");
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
  await worker.handlers.install({ waitUntil(promise) { return promise; } });
  const response = await request(worker, { method: "GET", mode: "cors", url: "https://example.test/app.js" });
  assert.equal(await response.text(), "./app.js");
  assert.equal(networkCalls, 0);
});
