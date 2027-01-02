/**
 * ============================================================================
 * 01_GAS_Core_Router_and_Schema.gs
 * 台灣帕金森病友權益促進會 (TPDA) 整合式管理與 AI 服務系統 - 核心路由與資料庫
 * ============================================================================
 * 職責：
 * 1. 全中文 Google Sheets 工作表自動初始化 (initTpdaDatabase)
 * 2. doGet / doPost 統一 API 路由 (完全相容官網 index.html 與五大模組管理後台)
 * 3. LockService 併發鎖保護 (withScriptLock_)、公式注入防護 (sanitizeCell_)
 * 4. 三軌身分驗證：LINE LIFF Access Token ＋ 免 LINE 姓名手機 (memberLogin/sessionToken) ＋ ADMIN_API_TOKEN
 * 5. 官網「急修即改 (SAVE_CMS / publicCms)」與系統健康檢查 (checkSystemHealth)
 * ============================================================================
 */

const TPDA_CONFIG = Object.freeze({
  TZ: 'Asia/Taipei',
  ORG_NAME: '台灣帕金森病友權益促進會',
  ORG_LEGAL_NAME: '社團法人台灣帕金森病友權益促進會',
  REG_NO: '1080027359',
  TAX_ID: '85202581',
  LOVE_CODE: '8730',
  CHECKIN_PIN: '8730',
  LINE_HELPER_URL: 'https://line.me/R/ti/p/@192rbroc',
  GEMINI_MODEL: 'gemini-2.5-flash',
  LOCK_TIMEOUT_MS: 20000,
  SHEETS: {
    SETTINGS: '#A1_主檔設定',
    ROLES: '#A2_權限設定',
    MEMBERS: '#M1_會員名冊',
    FIN_IN: '#F1_財務收入',
    FIN_OUT: '#F2_財務支出',
    EVENTS: '#E1_活動總表',
    EVENT_REGS: '#E2_活動報名與報到',
    VOLUNTEERS: '#V1_志工名冊',
    VOL_SHIFTS: '#V2_志工排班與時數',
    AI_SCHOOL: '#AI1_每日小學堂課程',
    AI_REHAB: '#AI2_每日復健課程',
    AI_QA_LOG: '#Q1_AI問答紀錄',
    AUDIT_LOG: '#S1_系統操作紀錄'
  }
});

const SHEET_SCHEMAS = {
  '#A1_主檔設定': ['設定鍵', '設定值', '說明', '最後更新時間'],
  '#A2_權限設定': ['LINE_UID', '電子郵件', '手機號碼', '姓名', '角色權限', '狀態', '備註', '更新時間'],
  '#M1_會員名冊': [
    '會員編號', '姓名', '身分證後四碼', '聯絡電話', '電子郵件', '居住縣市',
    '會員類別', '身分別', '入會日期', '會費有效年度', 'LINE_UID', 'LINE暱稱',
    '活力總積分', '連續打卡天數', '狀態', '備註', '建立時間', '更新時間'
  ],
  '#F1_財務收入': [
    '收據字號', '入帳日期', '科目類別', '捐款或繳費人', '金額', '付款方式',
    '帳號後五碼', '專案名稱', '收據PDF連結', '經手人', '狀態', '備註', '建立時間', '更新時間'
  ],
  '#F2_財務支出': [
    '傳票編號', '支出日期', '會計科目', '受款人或廠商', '金額', '付款方式',
    '專案名稱', '憑證說明', '核准狀態', '經手人', '狀態', '備註', '建立時間', '更新時間'
  ],
  '#E1_活動總表': [
    '活動編號', '活動名稱', '活動類型', '主辦或揪團人', '開始日期', '開始時間',
    '結束時間', '活動地點', '名額上限', '已報名人數', '已報到人數', '審核狀態',
    '活動說明', '建立時間', '更新時間'
  ],
  '#E2_活動報名與報到': [
    '報名編號', '活動編號', '活動名稱', '報名者姓名', '聯絡電話', '身分別',
    '飲食或無障礙需求', 'LINE_UID', '報名狀態', '報到狀態', '報到時間', '備註', '建立時間'
  ],
  '#V1_志工名冊': [
    '志工編號', '姓名', '聯絡電話', '電子郵件', '服務組別', '專長與證照',
    '可服務時段', 'LINE_UID', '累計時數', '狀態', '加入日期', '備註', '更新時間'
  ],
  '#V2_志工排班與時數': [
    '排班編號', '活動編號', '任務名稱', '服務日期', '起訖時間', '志工編號',
    '志工姓名', '服務時數', '核銷狀態', '核定人員', '服務心得', '狀態', '建立時間', '更新時間'
  ],
  '#AI1_每日小學堂課程': [
    '課程編號', '排程日期', '主題代碼', '主題名稱', '課程標題', '副標題',
    '重點內容JSON', '病友心聲', '家屬體貼指南', '測驗題目', '測驗選項JSON',
    '正確答案索引', '測驗解析', '來源模型', '狀態', '建立時間'
  ],
  '#AI2_每日復健課程': [
    '練功編號', '排程日期', '分類代碼', '分類名稱', '課程標題', '訓練目標',
    '動作步驟JSON', '安全提醒', '建議秒數', '來源模型', '狀態', '建立時間'
  ],
  '#Q1_AI問答紀錄': [
    '紀錄編號', '提問時間', '使用者身分', '引導分類', '提問內容', 'AI回覆內容',
    '是否含醫療免責', '是否需人工追蹤', '處理狀態', 'LINE_UID', '工作人員回覆'
  ],
  '#S1_系統操作紀錄': ['紀錄時間', '操作者', '角色', '動作代碼', '目標編號', '摘要', '結果']
};

/* ==========================================================================
 * 1. 試算表存取與初始化
 * ========================================================================== */

function getSpreadsheet_() {
  const ssId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (ssId) return SpreadsheetApp.openById(ssId);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('找不到綁定的 Google 試算表，請先在指令碼屬性設定 SPREADSHEET_ID。');
  return active;
}

function initTpdaDatabase() {
  return withScriptLock_(() => {
    const ss = getSpreadsheet_();
    const created = [];
    Object.keys(SHEET_SCHEMAS).forEach((name) => {
      let sh = ss.getSheetByName(name);
      if (!sh) {
        sh = ss.insertSheet(name);
        created.push(name);
      }
      if (sh.getLastRow() === 0) {
        const headers = SHEET_SCHEMAS[name];
        sh.getRange(1, 1, 1, headers.length).setValues([headers]);
        sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#0F3D5E').setFontColor('#FFFFFF');
        sh.setFrozenRows(1);
      }
    });

    const settingSh = ss.getSheetByName(TPDA_CONFIG.SHEETS.SETTINGS);
    if (settingSh.getLastRow() <= 1) {
      const now = formatDateTime_(new Date());
      settingSh.getRange(2, 1, 4, 4).setValues([
        ['協會名稱', TPDA_CONFIG.ORG_NAME, '對外顯示名稱', now],
        ['立案字號', TPDA_CONFIG.REG_NO, '電子收據必填', now],
        ['統一編號', TPDA_CONFIG.TAX_ID, '電子收據必填', now],
        ['愛心碼', TPDA_CONFIG.LOVE_CODE, '電子發票捐贈碼', now]
      ]);
    }
    SpreadsheetApp.flush();
    return { ok: true, createdSheets: created, totalSheets: Object.keys(SHEET_SCHEMAS).length };
  });
}

function initAllTpdaDatabases() {
  const core = initTpdaDatabase();
  const task = (typeof initTaskManagementDatabase === 'function') ? initTaskManagementDatabase() : null;
  return { ok: true, core: core, task: task };
}

function getSheet_(sheetName) {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(sheetName);
  if (!sh) {
    initTpdaDatabase();
    sh = ss.getSheetByName(sheetName);
  }
  return sh;
}

function readSheetObjects_(sheetName) {
  const sh = getSheet_(sheetName);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  const values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map((h) => String(h).trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every((cell) => cell === '' || cell === null)) continue;
    const obj = { _rowIndex: i + 1 };
    headers.forEach((h, idx) => {
      const val = row[idx];
      obj[h] = val instanceof Date ? (h.includes('時間') ? formatDateTime_(val) : formatDate_(val)) : val;
    });
    rows.push(obj);
  }
  return rows;
}

function appendSheetObject_(sheetName, obj) {
  const sh = getSheet_(sheetName);
  const headers = SHEET_SCHEMAS[sheetName];
  const row = headers.map((h) => sanitizeCell_(obj[h] !== undefined ? obj[h] : ''));
  sh.appendRow(row);
  SpreadsheetApp.flush();
  return sh.getLastRow();
}

function updateSheetRowByKey_(sheetName, keyColName, keyValue, patchObj) {
  const sh = getSheet_(sheetName);
  const headers = SHEET_SCHEMAS[sheetName];
  const keyIdx = headers.indexOf(keyColName);
  if (keyIdx === -1) throw new Error('無效的主鍵欄位：' + keyColName);

  const lastRow = sh.getLastRow();
  if (lastRow < 2) throw new Error('查無資料列：' + keyValue);

  const data = sh.getRange(2, 1, lastRow - 1, headers.length).getValues();
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][keyIdx]) === String(keyValue)) {
      const updated = headers.map((h, colIdx) =>
        Object.prototype.hasOwnProperty.call(patchObj, h) ? sanitizeCell_(patchObj[h]) : data[i][colIdx]
      );
      sh.getRange(i + 2, 1, 1, headers.length).setValues([updated]);
      SpreadsheetApp.flush();
      return i + 2;
    }
  }
  throw new Error('找不到對應編號：' + keyValue);
}

/* ==========================================================================
 * 2. 併發鎖、資安清理與日期工具
 * ========================================================================== */

function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(TPDA_CONFIG.LOCK_TIMEOUT_MS)) throw new Error('系統忙碌中，請稍候 3 秒再試。');
  try { return fn(); } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

function sanitizeCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  const s = String(val);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function normalizePhone_(phone) {
  return String(phone || '').replace(/[^\d]/g, '');
}

function formatDate_(date) { return Utilities.formatDate(date || new Date(), TPDA_CONFIG.TZ, 'yyyy-MM-dd'); }
function formatDateTime_(date) { return Utilities.formatDate(date || new Date(), TPDA_CONFIG.TZ, 'yyyy-MM-dd HH:mm:ss'); }
function generateId_(prefix) {
  const stamp = Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, 'yyyyMMddHHmmss');
  return `${prefix}-${stamp}-${Math.floor(100 + Math.random() * 900)}`;
}

function writeAuditLog_(actor, role, action, targetId, summary, result) {
  try {
    appendSheetObject_(TPDA_CONFIG.SHEETS.AUDIT_LOG, {
      紀錄時間: formatDateTime_(new Date()),
      操作者: actor || '系統',
      角色: role || 'SYSTEM',
      動作代碼: action,
      目標編號: targetId || '',
      摘要: String(summary || '').slice(0, 200),
      結果: result || 'OK'
    });
  } catch (err) { console.error('寫入稽核紀錄失敗：', err); }
}

/* ==========================================================================
 * 3. 三軌身分驗證 (LINE LIFF + 免 LINE 手機 sessionToken + ADMIN_API_TOKEN)
 * ========================================================================== */

function verifyLineAccessToken_(accessToken) {
  if (!accessToken) return null;
  const cache = CacheService.getScriptCache();
  const cacheKey = 'liff_tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, accessToken)).slice(0, 32);
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const verifyResp = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify?access_token=' + encodeURIComponent(accessToken), { muteHttpExceptions: true });
  if (verifyResp.getResponseCode() !== 200) return null;

  const verifyJson = JSON.parse(verifyResp.getContentText());
  const expectedChannelId = PropertiesService.getScriptProperties().getProperty('LIFF_CHANNEL_ID');
  if (expectedChannelId && String(verifyJson.client_id) !== String(expectedChannelId)) return null;

  const profileResp = UrlFetchApp.fetch('https://api.line.me/v2/profile', {
    headers: { Authorization: 'Bearer ' + accessToken },
    muteHttpExceptions: true
  });
  if (profileResp.getResponseCode() !== 200) return null;

  const profile = JSON.parse(profileResp.getContentText());
  const identity = { lineUid: profile.userId, displayName: profile.displayName || '' };
  cache.put(cacheKey, JSON.stringify(identity), 600);
  return identity;
}

/**
 * 免 LINE 姓名＋手機登入（對齊官網 index.html 的 memberLogin）
 */
function handleMemberPhoneLogin_(payload) {
  const name = String(payload.name || '').trim();
  const phone = normalizePhone_(payload.phone);
  if (!name || !phone) throw new Error('請輸入姓名與登記手機號碼');

  const roles = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES).filter((r) => r['狀態'] !== '停用' && r['狀態'] !== '待審核');
  const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS).filter((m) => m['狀態'] !== '已刪除');

  const matchedRole = roles.find((r) => String(r['姓名']).trim() === name && normalizePhone_(r['手機號碼']) === phone);
  const matchedMember = members.find((m) => String(m['姓名']).trim() === name && normalizePhone_(m['聯絡電話']) === phone);

  if (!matchedRole && !matchedMember) {
    throw new Error('查無相符之姓名與手機紀錄，請確認或聯繫秘書處。');
  }

  const token = 'SES-' + Utilities.getUuid().replace(/-/g, '');
  const sessionObj = {
    name: name,
    phone: phone,
    memberNo: matchedMember ? matchedMember['會員編號'] : '',
    role: matchedRole ? (matchedRole['角色權限'] || 'ADMIN') : 'MEMBER',
    isAdmin: Boolean(matchedRole)
  };
  CacheService.getScriptCache().put('tpda_ses_' + token, JSON.stringify(sessionObj), 21600);
  return { ok: true, sessionToken: token, user: sessionObj, isAdmin: sessionObj.isAdmin, message: `歡迎回來，${name}！` };
}

function handleAuthUser_(payload) {
  if (payload.sessionToken) {
    const raw = CacheService.getScriptCache().get('tpda_ses_' + payload.sessionToken);
    if (raw) {
      const u = JSON.parse(raw);
      return { ok: true, user: u, isAdmin: Boolean(u.isAdmin), isStaff: Boolean(u.isAdmin) };
    }
  }
  if (payload.accessToken) {
    const lineUser = verifyLineAccessToken_(payload.accessToken);
    if (!lineUser) return { ok: false, message: 'LINE 登入已過期' };
    const roles = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES).filter((r) => r['狀態'] !== '停用' && r['狀態'] !== '待審核');
    const matchedRole = roles.find((r) => String(r['LINE_UID']) === String(lineUser.lineUid));
    return {
      ok: true,
      user: { name: matchedRole ? matchedRole['姓名'] : lineUser.displayName, lineUid: lineUser.lineUid, role: matchedRole ? matchedRole['角色權限'] : 'MEMBER' },
      isAdmin: Boolean(matchedRole),
      isStaff: Boolean(matchedRole)
    };
  }
  return { ok: false, message: '尚未登入' };
}

function authenticateAdmin_(payload) {
  const roles = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES).filter((r) => r['狀態'] !== '停用' && r['狀態'] !== '待審核');
  const props = PropertiesService.getScriptProperties();

  // 1. 免 LINE 手機 sessionToken 驗證
  if (payload && payload.sessionToken) {
    const raw = CacheService.getScriptCache().get('tpda_ses_' + payload.sessionToken);
    if (raw) {
      const ses = JSON.parse(raw);
      if (ses.isAdmin) return { uid: ses.phone, name: ses.name, role: ses.role || 'ADMIN' };
      throw new Error('您的手機帳號屬於一般會員，尚未開通管理後台權限。');
    }
  }

  // 2. LINE LIFF Access Token 驗證
  if (payload && payload.accessToken) {
    const lineUser = verifyLineAccessToken_(payload.accessToken);
    if (!lineUser) throw new Error('LINE 登入憑證無效或已過期，請重新登入。');
    const matched = roles.find((r) => String(r['LINE_UID']) === String(lineUser.lineUid));
    if (!matched) throw new Error('您的 LINE 帳號尚未授權進入管理後台，請洽秘書處於 #A2_權限設定 開通。');
    return { uid: lineUser.lineUid, name: matched['姓名'] || lineUser.displayName, role: matched['角色權限'] || 'STAFF' };
  }

  // 3. 伺服器管理憑證 (ScriptProperties: ADMIN_API_TOKEN)
  const adminToken = props.getProperty('ADMIN_API_TOKEN');
  if (payload && payload.adminToken && adminToken && payload.adminToken === adminToken) {
    return { uid: 'API_ADMIN', name: payload.operatorName || '後台管理員', role: 'ADM_MASTER' };
  }

  throw new Error('權限驗證失敗：請透過 LINE 幹部帳號、登記手機或管理員憑證登入。');
}

/* ==========================================================================
 * 4. 官網急修即改 CMS (publicCms / SAVE_CMS)
 * ========================================================================== */

function handleGetPublicCms_() {
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.SETTINGS);
  const cms = {};
  rows.forEach((r) => {
    if (String(r['設定鍵']).startsWith('cms:')) {
      cms[String(r['設定鍵']).slice(4)] = r['設定值'];
    }
  });
  return { ok: true, cms: cms };
}

function handleSaveCms_(payload, actor) {
  const map = payload.payload || payload.cms || {};
  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.SETTINGS);
    Object.keys(map).forEach((k) => {
      const fullKey = 'cms:' + k;
      const exists = rows.some((r) => r['設定鍵'] === fullKey);
      if (exists) {
        updateSheetRowByKey_(TPDA_CONFIG.SHEETS.SETTINGS, '設定鍵', fullKey, { 設定值: map[k], 最後更新時間: now });
      } else {
        appendSheetObject_(TPDA_CONFIG.SHEETS.SETTINGS, { 設定鍵: fullKey, 設定值: map[k], 說明: '官網急修即改文宣', 最後更新時間: now });
      }
    });
    writeAuditLog_(actor.name, actor.role, 'SAVE_CMS', 'CMS', Object.keys(map).join(','), 'OK');
    return { ok: true };
  });
}

/* ==========================================================================
 * 5. HTTP Web App 統一進入點 (doGet / doPost)
 * ========================================================================== */

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = params.action || 'HEALTH';
    switch (action) {
      case 'HEALTH': return jsonResponse_(checkSystemHealth());
      case 'GET_DAILY_AI_CONTENT': return jsonResponse_(handleGetDailyAiContent_(params));
      case 'GET_PUBLIC_EVENTS':
      case 'publicEvents': return jsonResponse_(handleGetPublicEvents_());
      case 'GET_PUBLIC_FINANCE_SUMMARY': return jsonResponse_(handleGetPublicFinanceSummary_());
      case 'publicCms': return jsonResponse_(handleGetPublicCms_());
      default: return jsonResponse_({ ok: false, error: '不支援的 GET 動作：' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);
    const action = String(payload.action || '').trim();
    if (!action) throw new Error('缺少必要參數 action');

    // 公開與雙軌登入 API
    switch (action) {
      case 'memberLogin': return jsonResponse_(handleMemberPhoneLogin_(payload));
      case 'authUser': return jsonResponse_(handleAuthUser_(payload));
      case 'TASK_BIND_USER': return jsonResponse_(handleTaskBindUser_(payload));
      case 'TASK_QUICK_LOGIN': return jsonResponse_(handleTaskQuickLogin_(payload));
      case 'AI_GUIDED_QA': return jsonResponse_(handleAiGuidedQa_(payload));
      case 'PUBLIC_EVENT_REGISTER': return jsonResponse_(handlePublicEventRegister_(payload));
      case 'PUBLIC_EVENT_CHECKIN': return jsonResponse_(handlePublicEventCheckin_(payload));
      case 'PUBLIC_VOLUNTEER_APPLY':
      case 'ADD_VOLUNTEER': return jsonResponse_(handlePublicVolunteerApply_(payload.payload || payload));
      case 'ADD_MEMBER': return jsonResponse_(handlePublicMemberApply_(payload.payload || payload));
      case 'PUBLIC_QUIZ_OR_CHECKIN_POINTS': return jsonResponse_(handlePublicAddPoints_(payload));
    }

    // 受保護的後台管理 API
    const actor = authenticateAdmin_(payload);

    // 帕促會任務與專案管理系統路由（04_GAS_Task_Project_Management.gs）
    if (action.startsWith('TASK_') && typeof routeTaskActions_ === 'function') {
      const taskResult = routeTaskActions_(action, payload, actor);
      if (taskResult !== null) return jsonResponse_(taskResult);
    }

    switch (action) {
      case 'ADMIN_GET_DASHBOARD': return jsonResponse_(handleAdminGetDashboard_(actor));
      case 'SAVE_CMS': return jsonResponse_(handleSaveCms_(payload, actor));

      case 'ADMIN_LIST_MEMBERS': return jsonResponse_(handleAdminListMembers_(payload));
      case 'ADMIN_SAVE_MEMBER': return jsonResponse_(handleAdminSaveMember_(payload, actor));
      case 'ADMIN_DELETE_MEMBER': return jsonResponse_(handleAdminSoftDelete_(TPDA_CONFIG.SHEETS.MEMBERS, '會員編號', payload.id, actor, action));

      case 'ADMIN_LIST_FINANCE': return jsonResponse_(handleAdminListFinance_(payload));
      case 'ADMIN_SAVE_INCOME': return jsonResponse_(handleAdminSaveIncome_(payload, actor));
      case 'ADMIN_SAVE_EXPENSE': return jsonResponse_(handleAdminSaveExpense_(payload, actor));
      case 'ADMIN_UPLOAD_RECEIPT_PDF': return jsonResponse_(handleAdminUploadReceiptPdf_(payload, actor));
      case 'ADMIN_DELETE_FINANCE': return jsonResponse_(handleAdminDeleteFinance_(payload, actor));

      case 'ADMIN_LIST_EVENTS': return jsonResponse_(handleAdminListEvents_(payload));
      case 'ADMIN_SAVE_EVENT': return jsonResponse_(handleAdminSaveEvent_(payload, actor));
      case 'ADMIN_APPROVE_EVENT': return jsonResponse_(handleAdminApproveEvent_(payload, actor));
      case 'ADMIN_LIST_EVENT_REGS': return jsonResponse_(handleAdminListEventRegs_(payload));
      case 'ADMIN_CHECKIN_MEMBER': return jsonResponse_(handleAdminCheckinMember_(payload, actor));

      case 'ADMIN_LIST_VOLUNTEERS': return jsonResponse_(handleAdminListVolunteers_(payload));
      case 'ADMIN_SAVE_VOLUNTEER': return jsonResponse_(handleAdminSaveVolunteer_(payload, actor));
      case 'ADMIN_LIST_SHIFTS': return jsonResponse_(handleAdminListShifts_(payload));
      case 'ADMIN_SAVE_SHIFT': return jsonResponse_(handleAdminSaveShift_(payload, actor));
      case 'ADMIN_APPROVE_SHIFT': return jsonResponse_(handleAdminApproveShift_(payload, actor));

      case 'ADMIN_AI_STATUS': return jsonResponse_(handleAdminAiStatus_());
      case 'ADMIN_AI_RUN_DAILY_NOW': return jsonResponse_(handleAdminRunDailyAiNow_(actor));
      case 'ADMIN_AI_SETUP_TRIGGERS': return jsonResponse_(setupDailyAiTriggers(actor));
      case 'ADMIN_LIST_QA_LOGS': return jsonResponse_(handleAdminListQaLogs_(payload));
      case 'ADMIN_REPLY_QA_LOG': return jsonResponse_(handleAdminReplyQaLog_(payload, actor));

      default: return jsonResponse_({ ok: false, error: '未知的動作指令：' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function handlePublicMemberApply_(data) {
  const name = String(data.name || '').trim();
  const phone = String(data.phone || '').trim();
  if (!name || !phone) throw new Error('請填寫申請人姓名與聯絡電話');
  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const newId = generateId_('MEM');
    appendSheetObject_(TPDA_CONFIG.SHEETS.MEMBERS, {
      會員編號: newId, 姓名: name, 身分證後四碼: '', 聯絡電話: phone, 電子郵件: '',
      居住縣市: data.address || '', 會員類別: data.memberType || '個人會員（帕金森病友）',
      身分別: '帕金森病友', 入會日期: formatDate_(new Date()), 會費有效年度: String(new Date().getFullYear()),
      LINE_UID: '', LINE暱稱: '', 活力總積分: 0, 連續打卡天數: 0, 狀態: '待審核',
      備註: '官網線上入會申請', 建立時間: now, 更新時間: now
    });
    return { ok: true, id: newId };
  });
}

function checkSystemHealth() {
  const props = PropertiesService.getScriptProperties();
  const ss = getSpreadsheet_();
  const triggers = ScriptApp.getProjectTriggers().map((t) => ({ fn: t.getHandlerFunction(), type: String(t.getEventType()) }));
  return {
    ok: true,
    org: TPDA_CONFIG.ORG_NAME,
    serverTime: formatDateTime_(new Date()),
    spreadsheetName: ss.getName(),
    hasGeminiKey: Boolean(props.getProperty('GEMINI_API_KEY')),
    hasReceiptFolder: Boolean(props.getProperty('RECEIPT_FOLDER_ID')),
    hasLiffChannel: Boolean(props.getProperty('LIFF_CHANNEL_ID')),
    activeTriggers: triggers
  };
}
