import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../../app.js", import.meta.url), "utf8");
const start = source.indexOf("function csvCell(");
const xlsxStart = source.indexOf("function buildXlsxFiles(");
const end = source.indexOf("\nfunction renderCount(", start);
assert.notEqual(start, -1, "csvCell helper must exist in app.js");
assert.notEqual(end, -1, "csvCell helper must remain before renderCount");
const csvCell = vm.runInNewContext(source.slice(start, end) + "\ncsvCell");
assert.notEqual(xlsxStart, -1, "XLSX builder must exist in app.js");
const buildXlsxFiles = vm.runInNewContext(source.slice(xlsxStart, end) + "\nbuildXlsxFiles");

test("quotes commas, quotes and line breaks", () => {
  assert.equal(csvCell('part, "A"\nsecond'), '"part, ""A""\nsecond"');
});

test("neutralizes spreadsheet formula prefixes", () => {
  for (const value of ["=1+1", "+SUM(A1:A2)", "-2+3", "@SUM(A1)", "  =1+1", "\t@cmd"]) {
    assert.equal(csvCell(value).startsWith("\"'"), true, value);
  }
});

test("leaves ordinary labels and ISO dates unchanged", () => {
  assert.equal(csvCell("Radiator 1200"), '"Radiator 1200"');
  assert.equal(csvCell("2026-12-14T07:00:00.000Z"), '"2026-12-14T07:00:00.000Z"');
});

test("serializes nullish values as empty cells", () => {
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(undefined), '""');
});

test("builds a valid minimal XLSX package with escaped text and numeric cells", () => {
  const files = buildXlsxFiles([["عملیات", "تعداد"], ['A&B <test>', 42]]);
  assert.ok(files["[Content_Types].xml"].includes("spreadsheetml.sheet.main+xml"));
  assert.ok(files["_rels/.rels"].includes('Target="xl/workbook.xml"'));
  assert.ok(files["xl/_rels/workbook.xml.rels"].includes('Target="worksheets/sheet1.xml"'));
  const sheet = files["xl/worksheets/sheet1.xml"];
  assert.ok(sheet.includes("A&amp;B &lt;test&gt;"));
  assert.ok(sheet.includes('<c r="B2"><v>42</v></c>'));
  assert.ok(sheet.includes('t="inlineStr"'));
});
