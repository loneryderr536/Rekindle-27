import { readFileSync } from "node:fs";
import { beforeEach, expect, test } from "vitest";

// Runs docs/backup/Code.gs against small stand-ins for Google's services.
const source = readFileSync("docs/backup/Code.gs", "utf8");
const SECRET = "a-long-enough-test-secret";
const COLUMNS = ["booking_code", "status", "utr"];

type Script = { doPost(e: object): { text: string }; nightlyCopy(): void };
let grid: string[][];
let maxRows: number;
let formats: string[];
let files: { name: string; text: string }[];
let locked: boolean;
let script: Script;

function sheet() {
  return {
    getLastRow: () => grid.length,
    getMaxRows: () => maxRows,
    insertRowsAfter: (after: number, n: number) => { expect(after).toBe(maxRows); maxRows += n; },
    getLastColumn: () => Math.max(0, ...grid.map((r) => r.length)),
    getRange: (row: number, col: number, rows: number, cols: number) => {
      if (row + rows - 1 > maxRows) throw new Error("The coordinates of the range are outside the dimensions of the sheet.");
      const range = {
        setNumberFormat: (f: string) => { formats.push(f); return range; },
        getDisplayValues: () => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => grid[row - 1 + r]?.[col - 1 + c] ?? "")),
        setValues: (v: unknown[][]) => {
          expect(locked).toBe(true);
          expect(formats.at(-1)).toBe("@"); // text first, or Sheets drops leading zeros
          expect([v.length, v[0].length]).toEqual([rows, cols]);
          v.forEach((r, i) => { grid[row - 1 + i] = r.map(String); });
          return range;
        },
      };
      return range;
    },
    setFrozenRows: () => {},
  };
}

beforeEach(() => {
  maxRows = 1000; grid = []; formats = []; files = []; locked = false;
  const props = new Map([["BACKUP_SECRET", SECRET]]);
  const s = sheet();
  const folder = { getId: () => "f1", createFile: (name: string, text: string) => files.push({ name, text }) };
  const services = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => void props.set(k, v) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { locked = true; }, hasLock: () => locked, releaseLock: () => { locked = false; } }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => s, insertSheet: () => s }), flush: () => {} },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }) },
    DriveApp: { createFolder: () => folder, getFolderById: () => folder },
    Utilities: { formatDate: () => "2026-12-14", getUuid: () => "uuid" },
    MimeType: { CSV: "text/csv" },
  };
  script = new Function(...Object.keys(services), `${source}\nreturn { doPost, nightlyCopy };`)(...Object.values(services)) as Script;
});

const post = (rows: string[][], readAt = 1000, extra: object = {}) =>
  JSON.parse(script.doPost({ postData: { contents: JSON.stringify({ secret: SECRET, readAt, columns: COLUMNS, rows, ...extra }) } }).text) as { ok: boolean; saved?: number; error?: string };

test("a wrong or missing secret changes nothing", () => {
  expect(post([["A1", "paid", ""]], 1, { secret: "nope" })).toMatchObject({ ok: false });
  expect(post([["A1", "paid", ""]], 1, { secret: undefined })).toMatchObject({ ok: false });
  expect(grid).toEqual([]);
});

test("a booking sent twice stays one row and others are untouched", () => {
  expect(post([["A1", "verifying", "012345678901"], ["B2", "paid", "1"]], 1000)).toEqual({ ok: true, saved: 2 });
  expect(post([["A1", "paid", "012345678901"], ["C3", "pending", ""]], 2000)).toEqual({ ok: true, saved: 2 });
  expect(grid.map((r) => r.slice(0, 3))).toEqual([
    COLUMNS, ["A1", "paid", "012345678901"], ["B2", "paid", "1"], ["C3", "pending", ""],
  ]);
  expect(locked).toBe(false);
});

test("bookings past a new sheet's 1,000 rows are still added", () => {
  const some = (from: number, n: number) => Array.from({ length: n }, (_, i) => [`C${from + i}`, "paid", ""]);
  for (let i = 0; i < 1400; i += 200) expect(post(some(i, 200), 1000 + i)).toEqual({ ok: true, saved: 200 });
  expect(grid).toHaveLength(1401);
  expect(grid[1400][0]).toBe("C1399");
});

test("an older copy never replaces a newer one", () => {
  post([["A1", "paid", ""]], 2000);
  expect(post([["A1", "verifying", ""]], 1000)).toMatchObject({ ok: true });
  expect(grid[1][1]).toBe("paid");
});

test("an empty request removes nothing", () => {
  post([["A1", "paid", ""]]);
  expect(post([], 3000)).toEqual({ ok: true, saved: 0 });
  expect(grid).toHaveLength(2);
});

test("a sheet with other columns is refused rather than mixed up", () => {
  post([["A1", "paid", ""]]);
  expect(post([["A1", "x"]], 3000, { columns: ["booking_code", "status"] })).toMatchObject({ ok: false, error: expect.stringMatching(/columns/i) });
  expect(grid[1][1]).toBe("paid");
});

test("the nightly copy is a dated CSV with awkward text kept safe", () => {
  post([["A1", "=cmd", 'say "hi", ok'], ["B2", "+919876543210", ""]]);
  script.nightlyCopy();
  expect(files).toEqual([{ name: "bookings-2026-12-14.csv", text: expect.any(String) }]);
  expect(files[0].text).toContain(`"A1","'=cmd","say ""hi"", ok"`);
  expect(files[0].text).toContain(`"B2","+919876543210",""`);
});
