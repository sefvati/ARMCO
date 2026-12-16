import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../../app.js", import.meta.url), "utf8");

test("normalizes persisted reports and discards corrupt entries", () => {
  const start = source.indexOf("function normalizeRecords(");
  const end = source.indexOf("\nfunction loadRecords(", start);
  assert.notEqual(start, -1, "normalizeRecords must exist");
  assert.notEqual(end, -1, "normalizeRecords must remain before loadRecords");
  const normalize = vm.runInNewContext(source.slice(start, end) + "\nnormalizeRecords");
  const result = normalize([
    { op: "Heater 405", count: "12", date: "1405/09/25", memo: "شیفت صبح" },
    null,
    "invalid",
    { op: "bad", count: -1 },
    { op: "bad", count: "not-a-number" },
    { op: "bad", count: 4, memo: null },
    { op: "valid-family", productFamily: "heater-pride", count: 8 }
  ]);
  assert.equal(result.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), [
    { op: "Heater 405", productFamily: "unspecified", count: 12, date: "1405/09/25", memo: "شیفت صبح" },
    { op: "bad", productFamily: "unspecified", count: 4, date: "تاریخ نامشخص", memo: "" },
    { op: "valid-family", productFamily: "heater-pride", count: 8, date: "تاریخ نامشخص", memo: "" }
  ]);
});

test("report save commits to memory only after durable storage succeeds", () => {
  const handler = source.slice(source.indexOf('$("saveRecord").onclick='), source.indexOf('$("clearRecords").onclick='));
  assert.ok(handler.indexOf('localStorage.setItem("rc_records"') < handler.indexOf("records=nextRecords"));
  assert.match(handler, /گزارش به‌عنوان ذخیره‌شده ثبت نشد/);
});

test("report clearing retains in-memory records if storage removal fails", () => {
  const handler = source.slice(source.indexOf('$("clearRecords").onclick='), source.indexOf('$("exportCsv").onclick='));
  assert.ok(handler.indexOf('localStorage.removeItem("rc_records")') < handler.indexOf("records=[]"));
  assert.match(handler, /اطلاعات فعلی حفظ شدند/);
});


test("CSV export includes the backward-compatible product family column", () => {
  const start = source.indexOf('$("exportCsv").onclick=');
  const end = source.indexOf("\nfunction download", start);
  const handler = source.slice(start, end);
  assert.match(handler, /"خانواده محصول"/);
  assert.match(handler, /familyNames\[r\.productFamily\]/);
});


test("report family breakdown is derived from saved records", () => {
  const start = source.indexOf("function renderRecords()");
  const end = source.indexOf("\nfunction stop(", start);
  const renderer = source.slice(start, end);
  assert.match(renderer, /familyTotals/);
  assert.match(renderer, /recordFamilySummary/);
  assert.match(renderer, /familyLabels/);
});

test("report filters constrain totals, family breakdown and CSV export", () => {
  assert.match(source, /function getFilteredRecords\(\)/);
  assert.match(source, /recordFamilyFilter/);
  assert.match(source, /recordOperationFilter/);
  assert.match(source, /const visible=getFilteredRecords\(\)/);
  assert.match(source, /visible\.map\(r=>\[r\.op,familyNames/);
  assert.match(source, /clearRecordFilters/);
});
