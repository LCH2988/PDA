/**
 * 社團法人台灣帕金森病友權益促進會（TPDA）官網即時雲端資料庫橋接腳本
 *
 * 【安裝步驟（約 60 秒完成）】
 * 1. 開啟試算表「TPDA_官網即時雲端資料庫（全站互動同步總表）」：
 *    https://docs.google.com/spreadsheets/d/1b5yT7YqdxhLcU3xS5WoLdntDElNIiLh8fUJcWZg5UMY/edit
 * 2. 點選上方選單：「擴充功能」→「Apps Script」
 * 3. 將編輯器原本的程式碼全部清空，貼上本檔案全部程式碼，按下儲存（Ctrl+S）
 * 4. 點選右上角「部署」→「新增部署作業」：
 *    - 類型選「網頁應用程式」
 *    - 執行身分選「我（kk.liu2988@gmail.com）」
 *    - 誰可以存取選「所有人」
 * 5. 按下「部署」並完成授權後，複製「網頁應用程式網址（https://script.google.com/macros/s/.../exec）」
 * 6. 貼到官網管理後台「☁️ 雲端資料庫設定」欄位中並按下「儲存並立即同步」，全站即完成 Google 雲端即時互動資料庫連線！
 */

const STATE_SHEET_NAME = '_SYSTEM_STATE';
const CHUNK_SIZE = 45000;

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function readStateFromSheet(ss) {
  const sheet = ss.getSheetByName(STATE_SHEET_NAME);
  if (!sheet) return null;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const values = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
  const chunks = [];
  for (let i = 0; i < values.length; i++) {
    const payload = values[i][2];
    if (payload !== '' && payload !== null && payload !== undefined) {
      chunks.push(String(payload));
    }
  }
  if (!chunks.length) return null;
  try {
    return JSON.parse(chunks.join(''));
  } catch (err) {
    return null;
  }
}

function writeStateToSheet(ss, stateObj) {
  const sheet = getOrCreateSheet(ss, STATE_SHEET_NAME);
  const raw = JSON.stringify(stateObj);
  const nowStr = new Date().toISOString();
  const rows = [['chunkIndex', 'updatedAt', 'payload']];
  for (let i = 0; i < raw.length; i += CHUNK_SIZE) {
    rows.push([Math.floor(i / CHUNK_SIZE), nowStr, raw.slice(i, i + CHUNK_SIZE)]);
  }
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
}

function writeReadableTables(ss, tables) {
  if (!tables || typeof tables !== 'object') return;
  const tabNames = Object.keys(tables);
  for (let i = 0; i < tabNames.length; i++) {
    const name = tabNames[i];
    const rows = tables[name];
    if (!Array.isArray(rows) || !rows.length) continue;
    const sheet = getOrCreateSheet(ss, name);
    const colCount = rows[0].length;
    const normalized = rows.map(function (r) {
      const arr = Array.isArray(r) ? r.slice(0, colCount) : [];
      while (arr.length < colCount) arr.push('');
      return arr;
    });
    sheet.clearContents();
    sheet.getRange(1, 1, normalized.length, colCount).setValues(normalized);
  }
  const dash = ss.getSheetByName('總覽儀表板');
  if (dash) {
    const twTime = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss');
    dash.getRange('D1').setValue('最後更新：' + twTime);
  }
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'ping';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        serverTime: new Date().toISOString(),
      });
    }
    if (action === 'loadState') {
      const state = readStateFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetId: ss.getId(),
        state: state,
      });
    }
    return jsonResponse({ ok: false, error: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const bodyText = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(bodyText);
    const action = body.action || 'saveState';
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'saveState') {
      if (!body.state || typeof body.state !== 'object') {
        return jsonResponse({ ok: false, error: 'Missing state payload' });
      }
      writeStateToSheet(ss, body.state);
      if (body.tables) {
        writeReadableTables(ss, body.tables);
      }
      return jsonResponse({
        ok: true,
        spreadsheetId: ss.getId(),
        syncedAt: new Date().toISOString(),
      });
    }

    return jsonResponse({ ok: false, error: 'Unsupported POST action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}
