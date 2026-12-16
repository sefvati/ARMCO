import test from "node:test";
import assert from "node:assert/strict";
import { createBackup, parseBackup } from "./backup.js";

function memoryStorage(values = {}) {
  return {
    getItem(key) { return Object.hasOwn(values, key) ? values[key] : null; }
  };
}

test("backup round-trips production records, settings and image blobs", async () => {
  const blob = new Blob([new Uint8Array([0, 1, 2, 255])], { type: "image/jpeg" });
  const backup = await createBackup({
    storage: memoryStorage({
      rc_current_count: "17",
      rc_records: JSON.stringify([{ op: "Heater 405", count: 17, date: "2026-12-16", memo: "shift A" }]),
      rc_ai_line_settings: JSON.stringify({ position: 45, direction: "both" })
    }),
    samples: [{ label: "Heater Pride", date: "2026-12-16T00:00:00Z", blob }]
  });
  const restored = await parseBackup(backup);
  assert.equal(restored.app.currentCount, "17");
  assert.equal(JSON.parse(restored.app.records)[0].op, "Heater 405");
  assert.equal(JSON.parse(restored.app.lineSettings).position, 45);
  assert.deepEqual([...new Uint8Array(await restored.samples[0].blob.arrayBuffer())], [0, 1, 2, 255]);
  assert.equal(restored.samples[0].label, "Heater Pride");
});

test("rejects malformed, unsupported and unsafe backup data", async () => {
  await assert.rejects(parseBackup("{"), /JSON/);
  await assert.rejects(parseBackup(JSON.stringify({ format: "ARMCO_BACKUP", version: 99 })), /نسخه/);
  const invalid = {
    format: "ARMCO_BACKUP", version: 1,
    app: { currentCount: "-1", records: "[]", lineSettings: "{}" }, samples: []
  };
  await assert.rejects(parseBackup(JSON.stringify(invalid)), /تعداد جاری/);
  invalid.app.currentCount = "0";
  invalid.app.records = '[{"count":-5}]';
  await assert.rejects(parseBackup(JSON.stringify(invalid)), /سوابق/);
});

test("rejects corrupted image base64 in a backup", async () => {
  const invalid = {
    format: "ARMCO_BACKUP", version: 1,
    app: { currentCount: "0", records: "[]", lineSettings: "{}" },
    samples: [{ label: "sample", date: "", type: "image/jpeg", data: "%%%" }]
  };
  await assert.rejects(parseBackup(JSON.stringify(invalid)), /رمزگذاری تصویر/);
});
