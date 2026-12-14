/**
 * ONE·26 booking backup. Paste this into the Google Sheet: Extensions > Apps Script.
 * Steps: SETUP.md. Rows are only added or updated, never deleted.
 */
var SHEET_NAME = 'Bookings';
var READ_AT = 'copied_version';

/** Run once by hand: makes the secret and turns on the nightly copy. The secret appears in the log. */
function setUp() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('BACKUP_SECRET')) {
    props.setProperty('BACKUP_SECRET', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  }
  var exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'nightlyCopy'; });
  if (!exists) ScriptApp.newTrigger('nightlyCopy').timeBased().everyDays(1).atHour(2).create();
  Logger.log('BACKUP_SHEET_SECRET: ' + props.getProperty('BACKUP_SECRET'));
}

/** Called by the website with new and changed bookings. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('BACKUP_SECRET');
    if (!secret || req.secret !== secret) return reply_({ ok: false, error: 'Wrong secret' });
    lock.waitLock(8000);
    var saved = save_(req);
    SpreadsheetApp.flush();
    return reply_({ ok: true, saved: saved });
  } catch (err) {
    return reply_({ ok: false, error: String(err) });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function save_(req) {
  if (!req.rows.length) return 0;
  var sheet = sheet_();
  var header = req.columns.concat([READ_AT]);
  if (sheet.getLastRow() === 0) {
    write_(sheet, 1, [header]);
    sheet.setFrozenRows(1);
  }
  var current = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues();
  if (current[0].join('|') !== header.join('|')) throw new Error('The sheet columns do not match the website');

  var rowOf = {};
  for (var i = 1; i < current.length; i++) rowOf[current[i][0]] = i + 1;
  var added = [];
  req.rows.forEach(function (values) {
    var row = values.concat([String(req.readAt)]);
    var at = rowOf[values[0]];
    if (!at) added.push(row);
    // A slow, older copy must not replace a newer one.
    else if (Number(current[at - 1][header.length - 1] || 0) <= Number(req.readAt)) write_(sheet, at, [row]);
  });
  if (added.length) write_(sheet, current.length + 1, added);
  return req.rows.length;
}

/** Saves a dated CSV in a private Drive folder, in case someone edits the sheet by mistake. */
function nightlyCopy() {
  var sheet = sheet_();
  if (sheet.getLastRow() === 0) return;
  var rows = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues();
  var csv = rows.map(function (r) { return r.map(csvCell_).join(','); }).join('\r\n') + '\r\n';
  var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  folder_().createFile('bookings-' + day + '.csv', '﻿' + csv, MimeType.CSV);
}

function sheet_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  return book.getSheetByName(SHEET_NAME) || book.insertSheet(SHEET_NAME);
}

function folder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  var folder = DriveApp.createFolder('ONE26 booking backups');
  props.setProperty('FOLDER_ID', folder.getId());
  return folder;
}

/** Text format first: otherwise Sheets turns UTRs and phone numbers into numbers and drops zeros. */
function write_(sheet, row, values) {
  // A new sheet has 1,000 rows, and writing below the last one fails.
  var missing = row + values.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing + 200);
  sheet.getRange(row, 1, values.length, values[0].length).setNumberFormat('@').setValues(values);
}

function csvCell_(value) {
  var v = String(value);
  if (/^[=+\-@\t\r]/.test(v) && !/^\+\d+$/.test(v)) v = "'" + v;
  return '"' + v.replace(/"/g, '""') + '"';
}

function reply_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
