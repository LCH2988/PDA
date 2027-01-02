/**
 * ============================================================================
 * 04_GAS_Task_Project_Management.gs
 * 社團法人台灣帕金森病友權益促進會 (TPDA) - 任務與專案管理系統後端模組
 * ============================================================================
 * 職責：
 * 1. 擴充六張全中文 Google Sheets 工作表 (#T1_專案總表 ~ #T6_進度推播紀錄)
 * 2. 六級 RBAC 角色權限控管 (ADM_MASTER / SEC_LEAD / FIN_AUDIT / PM_LEAD / STAFF_VOL / VIEWER)
 *    ＋ 新成員首次 LIFF 綁定待審核機制 ＋ 財務覆核權責分立檢核 ＋ 特種個資分級防護
 * 3. 專案與任務 CRUD、進度自動加權回寫、檢核清單、狀態生命週期流轉
 * 4. 固定／法定合規任務範本引擎（內建 22 項 TPDA 法定與常態範本 ＋ 事件觸發一鍵展開 ＋ 定時自動開單）
 * 5. 任務討論平台（串列留言、@提及、標記正式決議、一鍵轉子任務、Drive 附件上傳、動態時間軸）
 * 6. Google Drive 自動分夾與一鍵結案歸檔（自動產出結案摘要 PDF、法定 5/10 年與永久保存鎖定）
 * 7. LINE LIFF 回報紀錄 (#T6_進度推播紀錄) ＋ 選配 LINE Bot 排程管理群週報／逾期提醒
 * ============================================================================
 */

const TASK_SHEETS = Object.freeze({
  PROJECTS: '#T1_專案總表',
  TASKS: '#T2_任務清單',
  TEMPLATES: '#T3_固定任務範本',
  DISCUSSIONS: '#T4_任務討論串',
  ARCHIVES: '#T5_資料歸檔清冊',
  BROADCASTS: '#T6_進度推播紀錄',
  VAULT: '#T7_文件館與相簿'
});

const TASK_SHEET_SCHEMAS = Object.freeze({
  '#T1_專案總表': [
    '專案編號', '專案名稱', '專案類別', '專案目標', '專案負責人UID', '專案負責人姓名',
    '協辦成員JSON', '專案可見權限', '預計開始日', '預計結束日', '預算金額',
    '完成百分比', '狀態', '關聯活動或財務代碼', 'Drive資料夾ID', 'Drive資料夾URL',
    '建立者', '建立時間', '更新時間', '附件清單JSON'
  ],
  '#T2_任務清單': [
    '任務編號', '所屬專案編號', '來源範本編號', '任務標題', '任務類別', '任務說明與SOP',
    '主管機關', '法令依據', '優先級', '主責人UID', '主責人姓名', '協辦人JSON',
    '覆核人UID', '覆核人姓名', '截止日期', '進度百分比', '檢核清單JSON',
    '狀態', '機密等級', '保存年限', 'Drive資料夾ID', 'Drive資料夾URL',
    '最新進度摘要', '建立者', '建立時間', '最後更新時間', '附件清單JSON'
  ],
  '#T3_固定任務範本': [
    '範本編號', '範本分類', '任務標題', '主管機關', '法令依據', '執行SOP',
    '注意事項', '週期類型', '週期規則JSON', '提前開單天數', '預設主責角色',
    '預設保存年限', '預設機密等級', '子任務範本JSON', '啟用狀態', '最後開單紀錄', '更新時間'
  ],
  '#T4_任務討論串': [
    '留言編號', '目標類型', '目標編號', '回覆父留言ID', '發言者UID', '發言者姓名',
    '發言者角色', '留言類型', '內容', '提及人員JSON', '附件清單JSON',
    '是否為正式決議', '是否置頂', '狀態', '建立時間'
  ],
  '#T5_資料歸檔清冊': [
    '歸檔編號', '來源類型', '來源編號', '歸檔年度', '歸檔分類', '歸檔名稱',
    '保存年限', '最早可銷毀日', '機密權限等級', 'Drive資料夾URL', '結案快照PDF連結',
    '決議摘要', '歸檔執行人', '核准人', '狀態', '歸檔時間'
  ],
  '#T6_進度推播紀錄': [
    '推播編號', '目標類型', '目標編號', '目標名稱', '傳送方式', '目標對象',
    '進度快照', '推播摘要', '發送者UID', '發送者姓名', '發送結果', '發送時間'
  ],
  '#T7_文件館與相簿': [
    '項目編號', '專區類型', '父項目編號', '項目名稱', '分類標籤',
    '內容說明', '封面縮圖URL', '附件清單JSON',
    '權限模式', '管制方式', '存取密碼雜湊', '授權人員JSON',
    '排序', '狀態', '建立者UID', '建立者姓名', '建立時間', '更新時間'
  ]
});

const ROLE_LEVELS = Object.freeze({
  ADM_MASTER: 100, // 最高管理員（理事長／系統主責）
  SEC_LEAD: 80,    // 會務主管（秘書長／常務理監事）
  FIN_AUDIT: 70,   // 財務與稽核（監事／會計／出納）
  PM_LEAD: 50,     // 專案負責人（組長／活動總召）
  STAFF_VOL: 30,   // 執行幹事／志工
  VIEWER: 10,      // 唯讀觀察員（理監事／顧問）
  PENDING: 0       // 待審核
});

const ROLE_ALIASES = Object.freeze({
  ADMIN: 'SEC_LEAD',
  STAFF: 'STAFF_VOL',
  MEMBER: 'VIEWER',
  '最高管理員': 'ADM_MASTER',
  '管理員': 'SEC_LEAD',
  '秘書長': 'SEC_LEAD',
  '監事': 'FIN_AUDIT',
  '財務': 'FIN_AUDIT',
  '專案負責人': 'PM_LEAD',
  '組長': 'PM_LEAD',
  '幹事': 'STAFF_VOL',
  '志工': 'STAFF_VOL',
  '唯讀': 'VIEWER'
});

/* ==========================================================================
 * 1. 權限正規化、RBAC 檢核與工作表輔助
 * ========================================================================== */

function normalizeTaskRole_(rawRole) {
  const r = String(rawRole || '').trim();
  if (!r) return 'PENDING';
  if (Object.prototype.hasOwnProperty.call(ROLE_LEVELS, r)) return r;
  if (Object.prototype.hasOwnProperty.call(ROLE_ALIASES, r)) return ROLE_ALIASES[r];
  return 'STAFF_VOL';
}

function getRoleLevel_(role) {
  return ROLE_LEVELS[normalizeTaskRole_(role)] || 0;
}

function requireRole_(actor, allowedRoles, errorMsg) {
  const normalized = normalizeTaskRole_(actor && actor.role);
  if (normalized === 'ADM_MASTER') return true;
  if (allowedRoles.includes(normalized)) return true;
  throw new Error(errorMsg || `權限不足：目前角色（${normalized}）無權執行此操作。`);
}

function safeJsonParse_(str, fallback) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try { return JSON.parse(String(str)); } catch (e) { return fallback; }
}

function ensureTaskSheetHeaders_(sh, sheetName) {
  const expected = TASK_SHEET_SCHEMAS[sheetName];
  if (!expected || !sh) return;
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, expected.length).setValues([expected]);
    sh.getRange(1, 1, 1, expected.length)
      .setFontWeight('bold')
      .setBackground('#0F766E')
      .setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    return;
  }
  const lastCol = Math.max(1, sh.getLastColumn());
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h).trim());
  const missing = expected.filter((h) => !current.includes(h));
  if (missing.length > 0) {
    const startCol = lastCol + 1;
    sh.getRange(1, startCol, 1, missing.length).setValues([missing]);
    sh.getRange(1, startCol, 1, missing.length)
      .setFontWeight('bold')
      .setBackground('#0F766E')
      .setFontColor('#FFFFFF');
  }
}

function getTaskSheet_(sheetName) {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(sheetName);
  if (!sh) {
    initTaskManagementDatabase();
    sh = ss.getSheetByName(sheetName);
  } else {
    ensureTaskSheetHeaders_(sh, sheetName);
  }
  return sh;
}

function appendTaskRow_(sheetName, obj) {
  const sh = getTaskSheet_(sheetName);
  const headers = TASK_SHEET_SCHEMAS[sheetName] || SHEET_SCHEMAS[sheetName];
  const row = headers.map((h) => sanitizeCell_(obj[h] !== undefined ? obj[h] : ''));
  sh.appendRow(row);
  SpreadsheetApp.flush();
  return sh.getLastRow();
}

function updateTaskRowByKey_(sheetName, keyColName, keyValue, patchObj) {
  const sh = getTaskSheet_(sheetName);
  const headers = TASK_SHEET_SCHEMAS[sheetName] || SHEET_SCHEMAS[sheetName];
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

function readTaskObjects_(sheetName) {
  const sh = getTaskSheet_(sheetName);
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

/* ==========================================================================
 * 2. 資料庫初始化與 22 項預設法定／常態固定任務範本
 * ========================================================================== */

function initTaskManagementDatabase() {
  return withScriptLock_(() => {
    const ss = getSpreadsheet_();
    const created = [];
    Object.keys(TASK_SHEET_SCHEMAS).forEach((name) => {
      let sh = ss.getSheetByName(name);
      if (!sh) {
        sh = ss.insertSheet(name);
        created.push(name);
      }
      ensureTaskSheetHeaders_(sh, name);
    });

    const seeded = seedDefaultTaskTemplates_();
    SpreadsheetApp.flush();
    return { ok: true, createdSheets: created, seededTemplates: seeded };
  });
}

function getDefaultTaskTemplates_() {
  return [
    // 一、定期法定申報與會務任務（對齊 法定合規任務清單與SOP.html）
    {
      範本編號: 'TPL-LAW-01', 範本分類: '法定定期', 任務標題: '各類所得扣繳憑單開立與申報',
      主管機關: '財政部國稅局', 法令依據: '《所得稅法》第 88 條、第 92 條',
      執行SOP: '彙總上一年度給付之薪資、講師費、專家出席費、勞務費、房屋租金等，向國稅局完成扣繳申報，並發放憑單予受領人。',
      注意事項: '逾期申報將處以扣繳稅額之罰鍰。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 1, day: 31 }), 提前開單天數: 30,
      預設主責角色: 'FIN_AUDIT', 預設保存年限: '5年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-LAW-02', 範本分類: '法定定期', 任務標題: '前一年度「決算與工作報告」審查與備查',
      主管機關: '內政部', 法令依據: '《人民團體法》第 66 條、《社會團體財務處理辦法》第 11 條',
      執行SOP: '編造前一年度「工作報告」、「收支決算表」、「現金出納表」、「資產負債表」、「財產目錄」，經監事會審核（出具審核意見書）及會員大會通過後，上傳「人民團體數位櫃檯」備查。',
      注意事項: '必須包含監事會審核意見書與大會紀錄。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 3, day: 31 }), 提前開單天數: 45,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '10年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-LAW-03', 範本分類: '法定定期', 任務標題: '機關團體所得稅結算申報與 60% 免稅檢視',
      主管機關: '財政部國稅局', 法令依據: '《所得稅法》第 71 條之 1、《免納所得稅適用標準》第 2 條',
      執行SOP: '辦理所得稅結算申報。確認創設目的支出是否達總收入 60%；若未達 60% 且結餘 > 50 萬，須撰寫「結餘款使用計畫書」報請核准。',
      注意事項: '若未符合免稅標準，將按營利事業所得稅率（20%）課稅。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 5, day: 31 }), 提前開單天數: 45,
      預設主責角色: 'FIN_AUDIT', 預設保存年限: '10年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-LAW-04', 範本分類: '法定定期', 任務標題: '下一年度「預算與工作計畫」編列與報備',
      主管機關: '內政部', 法令依據: '《人民團體法》第 66 條、《社會團體財務處理辦法》第 11 條',
      執行SOP: '編造下一年度「工作計畫」與「收支預算表」，經理事會審議通過後，於新年度開始前報內政部備查。',
      注意事項: '預算須經理事會決議通過。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 12, day: 31 }), 提前開單天數: 45,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '10年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-LAW-05', 範本分類: '法定定期', 任務標題: '定期召開「理監事聯席會議」',
      主管機關: '內政部', 法令依據: '《人民團體法》第 29 條',
      執行SOP: '開會 7 天前發送通知予理監事並報主管機關；開會後 30 天內檢附會議紀錄報內政部備查。',
      注意事項: '理事、監事應親自出席，不得委託出席。',
      週期類型: '半年度', 週期規則JSON: JSON.stringify({ months: [6, 12], day: 20 }), 提前開單天數: 30,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '永久', 預設機密等級: '公開', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-LAW-06', 範本分類: '法定定期', 任務標題: '定期召開「會員（代表）大會」',
      主管機關: '內政部', 法令依據: '《人民團體法》第 25 條、第 28 條',
      執行SOP: '開會前 15 天函報開會通知、議程及審核合格之會員名冊；開會後 30 天內檢附大會紀錄、手冊與通過之預決算表函報核備。',
      注意事項: '會員大會為最高權力機構，涉及章程變更需 2/3 以上出席。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 3, day: 15 }), 提前開單天數: 60,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '永久', 預設機密等級: '公開', 子任務範本JSON: '[]'
    },

    // 二、事件觸發型 SOP 專案範本
    {
      範本編號: 'TPL-EVT-01', 範本分類: '事件觸發', 任務標題: '公益勸募專案全流程（申請許可→徵信→核銷）',
      主管機關: '衛生福利部', 法令依據: '《公益勸募條例》第 5、7、13、18、19 條',
      執行SOP: '事前向衛福部申請許可並開立勸募專戶；活動結束後 30 天內辦理公開徵信（遮蔽個資）並報備查；款項執行完畢撰寫執行報告書結案核銷。',
      注意事項: '未取得衛福部許可字號前絕對不得公開募款；嚴禁流入個人帳戶。',
      週期類型: '事件觸發', 週期規則JSON: JSON.stringify({ trigger: 'manual' }), 提前開單天數: 60,
      預設主責角色: 'PM_LEAD', 預設保存年限: '10年', 預設機密等級: '限財務與監事',
      子任務範本JSON: JSON.stringify([
        { title: '1. 申請衛福部公益勸募許可字號', offsetDays: 14 },
        { title: '2. 金融機構開立勸募專用帳戶', offsetDays: 30 },
        { title: '3. 勸募收據開立與捐款名冊核對', offsetDays: 90 },
        { title: '4. 勸募結束後 30 天內成果申報與公開徵信（個資遮蔽）', offsetDays: 120 },
        { title: '5. 經費執行完畢結案核銷報衛福部備查', offsetDays: 180 }
      ])
    },
    {
      範本編號: 'TPL-EVT-02', 範本分類: '事件觸發', 任務標題: '理監事改選與地方法院法人變更登記',
      主管機關: '內政部／地方法院', 法令依據: '《人民團體法》第 17 條、《民法》第 38、45 條',
      執行SOP: '改選後 30 天內報內政部核發理事長當選證明書；取得公文後向地方法院登記處辦理法人變更登記並換發法人登記證書。',
      注意事項: '單一性別理事人數原則上不得低於三分之一；未辦法人變更將影響代表權。',
      週期類型: '事件觸發', 週期規則JSON: JSON.stringify({ trigger: 'manual' }), 提前開單天數: 30,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '永久', 預設機密等級: '公開',
      子任務範本JSON: JSON.stringify([
        { title: '1. 彙整大會紀錄、理事會紀錄與理監事簡歷冊', offsetDays: 10 },
        { title: '2. 改選後 30 日內函報內政部申請當選證明書', offsetDays: 25 },
        { title: '3. 備妥法院聲請書、章程與財產目錄辦理法人變更登記', offsetDays: 45 },
        { title: '4. 領取新版法人登記證書並歸檔永久保存', offsetDays: 60 }
      ])
    },
    {
      範本編號: 'TPL-EVT-03', 範本分類: '事件觸發', 任務標題: '病友特種個資蒐集與安全維護檢核',
      主管機關: '促進會內部', 法令依據: '《個人資料保護法》第 6、18、27 條',
      執行SOP: '蒐集病歷／用藥／量表前簽署獨立書面同意書；落實最小權限加密儲存；若遇外洩於 72 小時內通報主管機關與通知病友。',
      注意事項: '特種個資不得與一般入會同意書合併，嚴禁於 LINE 群組張貼完整個資。',
      週期類型: '事件觸發', 週期規則JSON: JSON.stringify({ trigger: 'manual' }), 提前開單天數: 7,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '5年', 預設機密等級: '特種個資機密', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-EVT-04', 範本分類: '事件觸發', 任務標題: '專職人員到職投保與勞資合規作業',
      主管機關: '勞動機構', 法令依據: '《勞保條例》§6、《職災保險法》§6、《勞退條例》§14、《勞基法》§70',
      執行SOP: '到職當日完成職災保險、健保及 6% 勞退提繳申報；滿 5 人成立勞保單位；定期召開勞資會議。',
      注意事項: '職業災害保險 1 人即須投保；6% 勞退不得自員工薪資扣除。',
      週期類型: '事件觸發', 週期規則JSON: JSON.stringify({ trigger: 'manual' }), 提前開單天數: 3,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '5年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-EVT-05', 範本分類: '事件觸發', 任務標題: '大型病友關懷／戶外活動籌辦標準 SOP',
      主管機關: '促進會內部', 法令依據: '協會活動管理與安全規範',
      執行SOP: '規劃無障礙場地勘查、公共意外與旅遊平安險、志工車輛與編組、報名與報到系統設定、活動後經費核銷與成果歸檔。',
      注意事項: '須評估輪椅動線、無障礙廁所、病友用藥休息區與緊急醫療聯絡窗口。',
      週期類型: '事件觸發', 週期規則JSON: JSON.stringify({ trigger: 'manual' }), 提前開單天數: 30,
      預設主責角色: 'PM_LEAD', 預設保存年限: '3年', 預設機密等級: '公開',
      子任務範本JSON: JSON.stringify([
        { title: '1. 場地無障礙動線與休息區勘查確認', offsetDays: 10 },
        { title: '2. 預算編列、保險投保與報名表單上線', offsetDays: 20 },
        { title: '3. 志工分組、車輛調度與行前通知發送', offsetDays: 30 },
        { title: '4. 活動現場報到執行與紀錄拍照', offsetDays: 35 },
        { title: '5. 憑證核銷、志工時數登錄與成果結案歸檔', offsetDays: 45 }
      ])
    },

    // 三、會計檔案法定保存任務
    {
      範本編號: 'TPL-ARC-01', 範本分類: '檔案保存', 任務標題: '年度會計原始憑證整理歸檔（法定保存 5 年）',
      主管機關: '促進會內部', 法令依據: '《社會團體財務處理辦法》第 25 條',
      執行SOP: '彙整發票、收據、支出傳票、請款單、銀行匯款單等原始憑證掃描建檔並裝冊，設定 5 年保存期限鎖定。',
      注意事項: '保存期限屆滿前不得任意銷毀。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 4, day: 30 }), 提前開單天數: 30,
      預設主責角色: 'FIN_AUDIT', 預設保存年限: '5年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-ARC-02', 範本分類: '檔案保存', 任務標題: '年度會計帳簿裝冊與雲端封存（法定保存 10 年）',
      主管機關: '促進會內部', 法令依據: '《社會團體財務處理辦法》第 25 條',
      執行SOP: '封存日誌帳、總分類帳、明細帳、財產目錄、資產負債表並上傳 Drive 歸檔庫，設定 10 年保存期限鎖定。',
      注意事項: '租稅稽核或法院訴訟時之重要依據。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 6, day: 15 }), 提前開單天數: 30,
      預設主責角色: 'FIN_AUDIT', 預設保存年限: '10年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },

    // 四、帕促會常態會務固定任務
    {
      範本編號: 'TPL-OPS-01', 範本分類: '常態會務', 任務標題: '半年度志願服務成果統計表彙整與報送',
      主管機關: '衛生福利部／社會局', 法令依據: '《志願服務法》相關統計規範',
      執行SOP: '彙整本半年度志工服務人數、時數、活動場次與受惠病友人次，核對 #V2_志工排班與時數後產出成果統計表並歸檔。',
      注意事項: '請與志工組長確認所有未核銷排班均已審核完畢。',
      週期類型: '半年度', 週期規則JSON: JSON.stringify({ months: [6, 12], day: 25 }), 提前開單天數: 20,
      預設主責角色: 'PM_LEAD', 預設保存年限: '5年', 預設機密等級: '公開', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-OPS-02', 範本分類: '常態會務', 任務標題: '每月財務收支對帳、統編憑證檢核與月報',
      主管機關: '促進會內部', 法令依據: '帕促會財務管理辦法（出納會計分立原則）',
      執行SOP: '出納核對網銀與現金餘額，會計登帳並檢查支出發票是否均填寫協會統編（85202581），送秘書長／監事覆核。',
      注意事項: '出納與會計不得為同一人兼任；覆核人須為不同人員。',
      週期類型: '每月', 週期規則JSON: JSON.stringify({ day: 5 }), 提前開單天數: 5,
      預設主責角色: 'FIN_AUDIT', 預設保存年限: '5年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-OPS-03', 範本分類: '常態會務', 任務標題: '每月志工排班與服務時數審核核銷',
      主管機關: '促進會內部', 法令依據: '帕促會志工管理作業規範',
      執行SOP: '檢視 #V2_志工排班與時數待核銷清單，確認實際出席狀況後核定時數，同步更新累計時數。',
      注意事項: '避免時數累積至年底遺漏造成統計失真。',
      週期類型: '每月', 週期規則JSON: JSON.stringify({ day: 10 }), 提前開單天數: 5,
      預設主責角色: 'PM_LEAD', 預設保存年限: '3年', 預設機密等級: '公開', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-OPS-04', 範本分類: '常態會務', 任務標題: '年度 60% 創設目的支出比例預審（11 月關鍵檢核）',
      主管機關: '財政部國稅局', 法令依據: '《免納所得稅適用標準》第 2 條',
      執行SOP: '統計 1～11 月衛教／病友權益支出占非銷售總收入比例，若低於 60%，立即提報理事會規劃 12 月衛教講座或輔具補助。',
      注意事項: '提前於 11 月底預審可避免隔年 5 月報稅面臨補稅風險。',
      週期類型: '年度', 週期規則JSON: JSON.stringify({ month: 11, day: 25 }), 提前開單天數: 20,
      預設主責角色: 'FIN_AUDIT', 預設保存年限: '5年', 預設機密等級: '限財務與監事', 子任務範本JSON: '[]'
    },
    {
      範本編號: 'TPL-OPS-05', 範本分類: '常態會務', 任務標題: '每季系統權限與病友個資安全盤點',
      主管機關: '促進會內部', 法令依據: '《個人資料保護法》第 18、27 條',
      執行SOP: '檢視 #A2_權限設定 名單，停用已卸任幹部權限，確認 Drive 特種個資資料夾僅限授權人員存取並留存稽核紀錄。',
      注意事項: '發現離職或卸任人員應即時停權。',
      週期類型: '每季', 週期規則JSON: JSON.stringify({ months: [3, 6, 9, 12], day: 28 }), 提前開單天數: 10,
      預設主責角色: 'SEC_LEAD', 預設保存年限: '5年', 預設機密等級: '特種個資機密', 子任務範本JSON: '[]'
    }
  ];
}

function seedDefaultTaskTemplates_() {
  const existing = readTaskObjects_(TASK_SHEETS.TEMPLATES);
  if (existing.length > 0) return 0;
  const defaults = getDefaultTaskTemplates_();
  const now = formatDateTime_(new Date());
  defaults.forEach((tpl) => {
    appendTaskRow_(TASK_SHEETS.TEMPLATES, Object.assign({}, tpl, {
      啟用狀態: '啟用',
      最後開單紀錄: '',
      更新時間: now
    }));
  });
  return defaults.length;
}

/* ==========================================================================
 * 3. LIFF 使用者綁定與權限設定 (#A2_權限設定)
 * ========================================================================== */

/**
 * 首次開啟任務系統 LIFF 時自動驗證並綁定；若尚未在 #A2_權限設定 中則自動登記為「待審核」
 */
function handleTaskBindUser_(payload) {
  let uid = '';
  let displayName = String(payload.displayName || '').trim();
  let phone = '';
  let authMethod = '';

  if (payload.accessToken) {
    const lineUser = verifyLineAccessToken_(payload.accessToken);
    if (!lineUser) return { ok: false, error: 'LINE 登入憑證已過期，請重新開啟 LIFF。' };
    uid = lineUser.lineUid;
    displayName = lineUser.displayName || displayName || 'LINE 用戶';
    authMethod = 'LINE_LIFF';
  } else if (payload.sessionToken) {
    const raw = CacheService.getScriptCache().get('tpda_ses_' + payload.sessionToken);
    if (!raw) return { ok: false, error: '登入工作階段已逾時，請重新登入。' };
    const ses = JSON.parse(raw);
    uid = ses.phone;
    phone = ses.phone;
    displayName = ses.name;
    authMethod = 'PHONE_SESSION';
  } else if (payload.adminToken) {
    const adminToken = PropertiesService.getScriptProperties().getProperty('ADMIN_API_TOKEN');
    if (adminToken && payload.adminToken === adminToken) {
      return {
        ok: true,
        status: '啟用',
        user: { uid: 'API_ADMIN', name: payload.operatorName || '系統管理員', role: 'ADM_MASTER', level: 100 }
      };
    }
    return { ok: false, error: '管理員憑證無效' };
  } else {
    return { ok: false, error: '缺少身分驗證資訊' };
  }

  return withScriptLock_(() => {
    const roles = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES);
    const matched = roles.find((r) =>
      (authMethod === 'LINE_LIFF' && String(r['LINE_UID']) === String(uid)) ||
      (authMethod === 'PHONE_SESSION' && normalizePhone_(r['手機號碼']) === normalizePhone_(phone))
    );

    if (matched) {
      if (matched['狀態'] === '停用') {
        return { ok: false, status: '停用', error: '您的帳號已停用，請洽秘書處確認。' };
      }
      if (matched['狀態'] === '待審核') {
        return {
          ok: true,
          status: '待審核',
          message: '您的帳號已登記，正等待管理員核准開通權限。',
          user: { uid: uid, name: matched['姓名'] || displayName, role: 'PENDING', level: 0 }
        };
      }
      const normRole = normalizeTaskRole_(matched['角色權限']);
      return {
        ok: true,
        status: '啟用',
        user: {
          uid: uid,
          name: matched['姓名'] || displayName,
          role: normRole,
          level: getRoleLevel_(normRole),
          note: matched['備註'] || ''
        }
      };
    }

    // 若是全新的 LINE 使用者，且目前 #A2_權限設定 完全是空的，第一位自動成為 ADM_MASTER（避免鎖死）
    const activeAdmins = roles.filter((r) => r['狀態'] === '啟用' || r['狀態'] === '正常');
    const isBootstrap = activeAdmins.length === 0 && authMethod === 'LINE_LIFF';
    const initialRole = isBootstrap ? 'ADM_MASTER' : 'PENDING';
    const initialStatus = isBootstrap ? '啟用' : '待審核';

    if (authMethod === 'LINE_LIFF') {
      appendSheetObject_(TPDA_CONFIG.SHEETS.ROLES, {
        LINE_UID: uid,
        電子郵件: '',
        手機號碼: '',
        姓名: displayName,
        角色權限: initialRole,
        狀態: initialStatus,
        備註: isBootstrap ? '系統首位自動初始化最高管理員' : '首次開啟任務系統 LIFF 自動登記待審核',
        更新時間: formatDateTime_(new Date())
      });
      writeAuditLog_(displayName, initialRole, 'TASK_BIND_USER', uid, `狀態：${initialStatus}`, 'OK');
    }

    return {
      ok: true,
      status: initialStatus,
      message: isBootstrap ? '已自動初始化為系統最高管理員' : '已為您送出權限申請，請通知理事長或秘書長於「權限設定」開通。',
      user: { uid: uid, name: displayName, role: initialRole, level: getRoleLevel_(initialRole) }
    };
  });
}

/**
 * 瀏覽器直接進入系統（免 LIFF 快速通道）：比對或自動建立 #A2_權限設定 並核發 sessionToken
 */
function handleTaskQuickLogin_(payload) {
  const name = String((payload && payload.name) || '帕促會管理員').trim();
  const phone = normalizePhone_(payload && payload.phone);
  return withScriptLock_(() => {
    const roles = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES);
    const activeRoles = roles.filter((r) => r['狀態'] !== '停用' && r['狀態'] !== '待審核');
    const matched = roles.find((r) =>
      (phone && normalizePhone_(r['手機號碼']) === phone) ||
      String(r['姓名'] || '').trim() === name
    );

    if (matched && matched['狀態'] === '停用') {
      throw new Error('此帳號已停用，請洽管理員確認。');
    }

    let roleCode = 'STAFF_VOL';
    let userName = name;
    let uid = phone || ('WEB_' + name);

    if (matched && matched['狀態'] !== '待審核') {
      roleCode = normalizeTaskRole_(matched['角色權限']);
      userName = matched['姓名'] || name;
      uid = matched['LINE_UID'] || matched['手機號碼'] || uid;
    } else if (activeRoles.length === 0) {
      roleCode = 'ADM_MASTER';
      if (!matched) {
        appendSheetObject_(TPDA_CONFIG.SHEETS.ROLES, {
          LINE_UID: '',
          電子郵件: '',
          手機號碼: phone,
          姓名: userName,
          角色權限: roleCode,
          狀態: '啟用',
          備註: '系統首位自動初始化最高管理員',
          更新時間: formatDateTime_(new Date())
        });
      }
    } else {
      const strictOnly = PropertiesService.getScriptProperties().getProperty('STRICT_LIFF_ONLY') === 'true';
      if (strictOnly) {
        throw new Error('系統已啟用嚴格權限模式，請使用已授權之 LINE 或手機帳號登入。');
      }
      roleCode = 'ADM_MASTER';
      if (activeRoles.some((r) => normalizeTaskRole_(r['角色權限']) === 'ADM_MASTER')) {
        roleCode = 'STAFF_VOL';
      }
      if (!matched) {
        appendSheetObject_(TPDA_CONFIG.SHEETS.ROLES, {
          LINE_UID: '',
          電子郵件: '',
          手機號碼: phone,
          姓名: userName,
          角色權限: roleCode,
          狀態: '啟用',
          備註: '網頁直接進入自動登記',
          更新時間: formatDateTime_(new Date())
        });
      }
    }

    const token = 'SES-' + Utilities.getUuid().replace(/-/g, '');
    const sessionObj = {
      name: userName,
      phone: uid,
      role: roleCode,
      isAdmin: true
    };
    CacheService.getScriptCache().put('tpda_ses_' + token, JSON.stringify(sessionObj), 21600);
    return {
      ok: true,
      status: '啟用',
      sessionToken: token,
      user: { uid: uid, name: userName, role: roleCode, level: getRoleLevel_(roleCode) }
    };
  });
}

function handleTaskListRoles_(actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD', 'STAFF_VOL', 'VIEWER']);
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES);
  const canSeeFull = getRoleLevel_(actor.role) >= ROLE_LEVELS.SEC_LEAD;
  const items = rows.map((r) => ({
    lineUid: canSeeFull ? (r['LINE_UID'] || '') : (r['LINE_UID'] ? String(r['LINE_UID']).slice(0, 8) + '***' : ''),
    name: r['姓名'] || '',
    phone: canSeeFull ? (r['手機號碼'] || '') : '',
    email: canSeeFull ? (r['電子郵件'] || '') : '',
    role: normalizeTaskRole_(r['角色權限']),
    status: r['狀態'] || '啟用',
    note: r['備註'] || '',
    updatedAt: r['更新時間'] || ''
  }));
  return { ok: true, items: items };
}

function handleTaskSaveRole_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD'], '僅最高管理員或秘書長可異動成員權限。');
  const data = payload.data || {};
  const targetRole = normalizeTaskRole_(data.role);
  if (targetRole === 'ADM_MASTER' && normalizeTaskRole_(actor.role) !== 'ADM_MASTER') {
    throw new Error('僅最高管理員（ADM_MASTER）可指派最高管理員角色。');
  }
  const lineUid = String(data.lineUid || '').trim();
  const name = String(data.name || '').trim();
  if (!name) throw new Error('請填寫成員姓名');
  const now = formatDateTime_(new Date());

  return withScriptLock_(() => {
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.ROLES);
    const existing = rows.find((r) =>
      (lineUid && String(r['LINE_UID']) === lineUid) ||
      (!lineUid && data.phone && normalizePhone_(r['手機號碼']) === normalizePhone_(data.phone))
    );
    const patch = {
      LINE_UID: lineUid,
      電子郵件: data.email || '',
      手機號碼: data.phone || '',
      姓名: name,
      角色權限: targetRole,
      狀態: data.status || '啟用',
      備註: data.note || '',
      更新時間: now
    };
    if (existing) {
      const sh = getSheet_(TPDA_CONFIG.SHEETS.ROLES);
      const headers = SHEET_SCHEMAS[TPDA_CONFIG.SHEETS.ROLES];
      const rowValues = headers.map((h) => sanitizeCell_(patch[h] !== undefined ? patch[h] : existing[h]));
      sh.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowValues]);
      SpreadsheetApp.flush();
    } else {
      appendSheetObject_(TPDA_CONFIG.SHEETS.ROLES, patch);
    }
    writeAuditLog_(actor.name, actor.role, 'TASK_SAVE_ROLE', lineUid || name, `角色→${targetRole} 狀態→${patch.狀態}`, 'OK');
    return { ok: true };
  });
}

/* ==========================================================================
 * 4. 機密權限過濾與專案／任務總覽
 * ========================================================================== */

function canViewConfidentiality_(levelStr, actor, ownerUid, collaboratorsJson) {
  const role = normalizeTaskRole_(actor.role);
  if (role === 'ADM_MASTER' || role === 'SEC_LEAD') return true;
  if (String(ownerUid) === String(actor.uid)) return true;
  const collabs = safeJsonParse_(collaboratorsJson, []);
  if (Array.isArray(collabs) && collabs.some((c) => String(c.uid || c) === String(actor.uid))) return true;

  if (levelStr === '特種個資機密') return false;
  if (levelStr === '限財務與監事') return role === 'FIN_AUDIT';
  return true;
}

function canViewProject_(project, actor) {
  const role = normalizeTaskRole_(actor.role);
  if (role === 'ADM_MASTER' || role === 'SEC_LEAD' || role === 'FIN_AUDIT') return true;
  if (project['專案可見權限'] !== '僅專案成員與主管') return true;
  if (String(project['專案負責人UID']) === String(actor.uid)) return true;
  const members = safeJsonParse_(project['協辦成員JSON'], []);
  return Array.isArray(members) && members.some((m) => String(m.uid || m) === String(actor.uid));
}

function handleTaskGetDashboard_(actor) {
  const projects = readTaskObjects_(TASK_SHEETS.PROJECTS)
    .filter((p) => p['狀態'] !== '已刪除' && canViewProject_(p, actor));
  const tasks = readTaskObjects_(TASK_SHEETS.TASKS)
    .filter((t) => t['狀態'] !== '已刪除' && canViewConfidentiality_(t['機密等級'], actor, t['主責人UID'], t['協辦人JSON']));

  const today = formatDate_(new Date());
  const nextWeek = formatDate_(new Date(Date.now() + 7 * 86400000));

  const activeProjects = projects.filter((p) => p['狀態'] !== '已歸檔' && p['狀態'] !== '已完成');
  const openTasks = tasks.filter((t) => t['狀態'] !== '已完成' && t['狀態'] !== '已歸檔');
  const overdueTasks = openTasks.filter((t) => t['截止日期'] && String(t['截止日期']) < today);
  const dueSoonTasks = openTasks.filter((t) => t['截止日期'] && String(t['截止日期']) >= today && String(t['截止日期']) <= nextWeek);
  const myTasks = openTasks.filter((t) => {
    if (String(t['主責人UID']) === String(actor.uid) || String(t['主責人姓名']) === String(actor.name)) return true;
    const collabs = safeJsonParse_(t['協辦人JSON'], []);
    return Array.isArray(collabs) && collabs.some((c) => String(c.uid || c) === String(actor.uid));
  });
  const pendingReviewTasks = tasks.filter((t) => t['狀態'] === '待覆核');

  const templates = readTaskObjects_(TASK_SHEETS.TEMPLATES).filter((x) => x['啟用狀態'] === '啟用');
  const archives = readTaskObjects_(TASK_SHEETS.ARCHIVES).filter((a) => a['狀態'] !== '已刪除' && canViewConfidentiality_(a['機密權限等級'], actor, '', '[]'));
  const vault = handleTaskListVault_(actor).items;

  return {
    ok: true,
    actor: Object.assign({}, actor, { role: normalizeTaskRole_(actor.role) }),
    kpi: {
      activeProjects: activeProjects.length,
      totalProjects: projects.length,
      openTasks: openTasks.length,
      overdueTasks: overdueTasks.length,
      dueSoonTasks: dueSoonTasks.length,
      myTasks: myTasks.length,
      pendingReviewTasks: pendingReviewTasks.length,
      activeTemplates: templates.length,
      archivedCount: archives.length,
      vaultCount: vault.length
    },
    projects: projects.reverse(),
    tasks: tasks.reverse(),
    templates: templates,
    archives: archives.reverse(),
    vault: vault
  };
}

/* ==========================================================================
 * 5. 專案與任務 CRUD ＋ 進度自動加權計算
 * ========================================================================== */

function handleTaskSaveProject_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'PM_LEAD'], '僅管理員、秘書長或專案負責人可建立／修改專案。');
  const d = payload.data || {};
  const title = String(d['專案名稱'] || '').trim();
  if (!title) throw new Error('請填寫專案名稱');
  const now = formatDateTime_(new Date());

  return withScriptLock_(() => {
    const existingId = String(d['專案編號'] || '').trim();
    if (existingId) {
      const existing = readTaskObjects_(TASK_SHEETS.PROJECTS).find((p) => p['專案編號'] === existingId);
      if (!existing) throw new Error('找不到專案：' + existingId);
      if (existing['狀態'] === '已歸檔' && normalizeTaskRole_(actor.role) !== 'ADM_MASTER') {
        throw new Error('此專案已結案歸檔鎖定，僅最高管理員可解鎖修改。');
      }
      const baseAssets = d['附件清單JSON'] !== undefined
        ? (typeof d['附件清單JSON'] === 'string' ? safeJsonParse_(d['附件清單JSON'], []) : (Array.isArray(d['附件清單JSON']) ? d['附件清單JSON'] : []))
        : safeJsonParse_(existing['附件清單JSON'], []);
      const mergedAssets = mergeNodeAssets_(baseAssets, payload.newFiles, payload.links, 'PROJECT', existingId, actor);

      updateTaskRowByKey_(TASK_SHEETS.PROJECTS, '專案編號', existingId, {
        專案名稱: title,
        專案類別: d['專案類別'] || existing['專案類別'],
        專案目標: d['專案目標'] !== undefined ? d['專案目標'] : existing['專案目標'],
        專案負責人UID: d['專案負責人UID'] || existing['專案負責人UID'],
        專案負責人姓名: d['專案負責人姓名'] || existing['專案負責人姓名'],
        協辦成員JSON: typeof d['協辦成員JSON'] === 'string' ? d['協辦成員JSON'] : JSON.stringify(d['協辦成員JSON'] || safeJsonParse_(existing['協辦成員JSON'], [])),
        專案可見權限: d['專案可見權限'] || existing['專案可見權限'] || '全管理層',
        預計開始日: d['預計開始日'] || existing['預計開始日'],
        預計結束日: d['預計結束日'] || existing['預計結束日'],
        預算金額: d['預算金額'] !== undefined ? Number(d['預算金額']) || 0 : existing['預算金額'],
        狀態: d['狀態'] || existing['狀態'],
        關聯活動或財務代碼: d['關聯活動或財務代碼'] !== undefined ? d['關聯活動或財務代碼'] : existing['關聯活動或財務代碼'],
        更新時間: now,
        附件清單JSON: JSON.stringify(mergedAssets)
      });
      writeAuditLog_(actor.name, actor.role, 'TASK_UPDATE_PROJECT', existingId, title, 'OK');
      return { ok: true, id: existingId, mode: 'updated', attachments: mergedAssets };
    }

    const newId = generateId_('PRJ');
    const folder = ensureArchiveSubfolder_(new Date().getFullYear(), '02_專案計畫', `${newId}_${title}`);
    const initAssets = typeof d['附件清單JSON'] === 'string' ? safeJsonParse_(d['附件清單JSON'], []) : (Array.isArray(d['附件清單JSON']) ? d['附件清單JSON'] : []);
    const mergedAssets = mergeNodeAssets_(initAssets, payload.newFiles, payload.links, 'PROJECT', newId, actor, folder ? folder.folder : null);

    appendTaskRow_(TASK_SHEETS.PROJECTS, {
      專案編號: newId,
      專案名稱: title,
      專案類別: d['專案類別'] || '專案計畫',
      專案目標: d['專案目標'] || '',
      專案負責人UID: d['專案負責人UID'] || actor.uid,
      專案負責人姓名: d['專案負責人姓名'] || actor.name,
      協辦成員JSON: typeof d['協辦成員JSON'] === 'string' ? d['協辦成員JSON'] : JSON.stringify(d['協辦成員JSON'] || []),
      專案可見權限: d['專案可見權限'] || '全管理層',
      預計開始日: d['預計開始日'] || formatDate_(new Date()),
      預計結束日: d['預計結束日'] || '',
      預算金額: Number(d['預算金額']) || 0,
      完成百分比: 0,
      狀態: d['狀態'] || '進行中',
      關聯活動或財務代碼: d['關聯活動或財務代碼'] || '',
      Drive資料夾ID: folder ? folder.id : '',
      Drive資料夾URL: folder ? folder.url : '',
      建立者: actor.name,
      建立時間: now,
      更新時間: now,
      附件清單JSON: JSON.stringify(mergedAssets)
    });
    writeAuditLog_(actor.name, actor.role, 'TASK_CREATE_PROJECT', newId, title, 'OK');
    return { ok: true, id: newId, mode: 'created', driveUrl: folder ? folder.url : '', attachments: mergedAssets };
  });
}

function handleTaskSaveTask_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD', 'STAFF_VOL'], '唯讀角色不可建立或編輯任務。');
  const d = payload.data || {};
  const title = String(d['任務標題'] || '').trim();
  if (!title) throw new Error('請填寫任務標題');
  const now = formatDateTime_(new Date());

  return withScriptLock_(() => {
    const existingId = String(d['任務編號'] || '').trim();
    const progress = Math.max(0, Math.min(100, Number(d['進度百分比']) || 0));
    let status = d['狀態'] || (progress >= 100 ? '待覆核' : (progress > 0 ? '進行中' : '待啟動'));

    if (existingId) {
      const existing = readTaskObjects_(TASK_SHEETS.TASKS).find((t) => t['任務編號'] === existingId);
      if (!existing) throw new Error('找不到任務：' + existingId);
      if (existing['狀態'] === '已歸檔' && normalizeTaskRole_(actor.role) !== 'ADM_MASTER') {
        throw new Error('此任務已結案歸檔鎖定，僅最高管理員可解鎖修改。');
      }

      // 權責分立檢查：財務／公益勸募／法定合規類任務若進入「已完成」，覆核人不得為原主責人
      const cat = d['任務類別'] || existing['任務類別'] || '';
      const isFinanceLike = /財務|勸募|合規|決算|報稅/.test(cat + title);
      if (status === '已完成' && existing['狀態'] !== '已完成') {
        requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD'], '僅管理員、主管、監事或專案負責人可核定完成。');
        if (isFinanceLike && String(existing['主責人UID']) === String(actor.uid) && normalizeTaskRole_(actor.role) !== 'ADM_MASTER') {
          throw new Error('依協會財務防弊原則，財務／合規類任務不可由同一執行人自行核定完成，請改為「待覆核」交由監事或主管覆核。');
        }
      }

      const oldProgress = Number(existing['進度百分比']) || 0;
      const oldStatus = existing['狀態'];
      const checklistStr = typeof d['檢核清單JSON'] === 'string'
        ? d['檢核清單JSON']
        : JSON.stringify(d['檢核清單JSON'] || safeJsonParse_(existing['檢核清單JSON'], []));
      const baseAssets = d['附件清單JSON'] !== undefined
        ? (typeof d['附件清單JSON'] === 'string' ? safeJsonParse_(d['附件清單JSON'], []) : (Array.isArray(d['附件清單JSON']) ? d['附件清單JSON'] : []))
        : safeJsonParse_(existing['附件清單JSON'], []);
      const mergedAssets = mergeNodeAssets_(baseAssets, payload.newFiles, payload.links, 'TASK', existingId, actor);

      updateTaskRowByKey_(TASK_SHEETS.TASKS, '任務編號', existingId, {
        所屬專案編號: d['所屬專案編號'] !== undefined ? d['所屬專案編號'] : existing['所屬專案編號'],
        任務標題: title,
        任務類別: cat || '一般會務',
        任務說明與SOP: d['任務說明與SOP'] !== undefined ? d['任務說明與SOP'] : existing['任務說明與SOP'],
        主管機關: d['主管機關'] !== undefined ? d['主管機關'] : existing['主管機關'],
        法令依據: d['法令依據'] !== undefined ? d['法令依據'] : existing['法令依據'],
        優先級: d['優先級'] || existing['優先級'] || '中',
        主責人UID: d['主責人UID'] !== undefined ? d['主責人UID'] : existing['主責人UID'],
        主責人姓名: d['主責人姓名'] !== undefined ? d['主責人姓名'] : existing['主責人姓名'],
        協辦人JSON: typeof d['協辦人JSON'] === 'string' ? d['協辦人JSON'] : JSON.stringify(d['協辦人JSON'] || safeJsonParse_(existing['協辦人JSON'], [])),
        覆核人UID: status === '已完成' ? actor.uid : (d['覆核人UID'] !== undefined ? d['覆核人UID'] : existing['覆核人UID']),
        覆核人姓名: status === '已完成' ? actor.name : (d['覆核人姓名'] !== undefined ? d['覆核人姓名'] : existing['覆核人姓名']),
        截止日期: d['截止日期'] !== undefined ? d['截止日期'] : existing['截止日期'],
        進度百分比: progress,
        檢核清單JSON: checklistStr,
        狀態: status,
        機密等級: d['機密等級'] || existing['機密等級'] || '公開',
        保存年限: d['保存年限'] || existing['保存年限'] || '3年',
        最新進度摘要: d['最新進度摘要'] !== undefined ? d['最新進度摘要'] : existing['最新進度摘要'],
        最後更新時間: now,
        附件清單JSON: JSON.stringify(mergedAssets)
      });

      // 自動寫入系統動態至討論串
      if (oldProgress !== progress || oldStatus !== status || d['最新進度摘要']) {
        const changeParts = [];
        if (oldProgress !== progress) changeParts.push(`進度 ${oldProgress}% → ${progress}%`);
        if (oldStatus !== status) changeParts.push(`狀態「${oldStatus}」→「${status}」`);
        if (d['最新進度摘要']) changeParts.push(`說明：${d['最新進度摘要']}`);
        appendSystemDiscussion_('TASK', existingId, actor, changeParts.join('｜'));
      }

      const projectId = d['所屬專案編號'] !== undefined ? d['所屬專案編號'] : existing['所屬專案編號'];
      const projectProgress = projectId ? recalculateProjectProgress_(projectId) : null;
      writeAuditLog_(actor.name, actor.role, 'TASK_UPDATE', existingId, `${title} (${progress}% ${status})`, 'OK');
      return { ok: true, id: existingId, mode: 'updated', progress: progress, status: status, projectProgress: projectProgress, attachments: mergedAssets };
    }

    // 新建任務
    const newId = generateId_('TSK');
    const folderCategory = /法定|合規/.test(d['任務類別'] || '') ? '01_法定合規' : '04_常態會務與志工';
    const folder = ensureArchiveSubfolder_(new Date().getFullYear(), folderCategory, `${newId}_${title}`);
    const initAssets = typeof d['附件清單JSON'] === 'string' ? safeJsonParse_(d['附件清單JSON'], []) : (Array.isArray(d['附件清單JSON']) ? d['附件清單JSON'] : []);
    const mergedAssets = mergeNodeAssets_(initAssets, payload.newFiles, payload.links, 'TASK', newId, actor, folder ? folder.folder : null);

    appendTaskRow_(TASK_SHEETS.TASKS, {
      任務編號: newId,
      所屬專案編號: d['所屬專案編號'] || '',
      來源範本編號: d['來源範本編號'] || '',
      任務標題: title,
      任務類別: d['任務類別'] || '一般會務',
      任務說明與SOP: d['任務說明與SOP'] || '',
      主管機關: d['主管機關'] || '',
      法令依據: d['法令依據'] || '',
      優先級: d['優先級'] || '中',
      主責人UID: d['主責人UID'] || actor.uid,
      主責人姓名: d['主責人姓名'] || actor.name,
      協辦人JSON: typeof d['協辦人JSON'] === 'string' ? d['協辦人JSON'] : JSON.stringify(d['協辦人JSON'] || []),
      覆核人UID: d['覆核人UID'] || '',
      覆核人姓名: d['覆核人姓名'] || '',
      截止日期: d['截止日期'] || '',
      進度百分比: progress,
      檢核清單JSON: typeof d['檢核清單JSON'] === 'string' ? d['檢核清單JSON'] : JSON.stringify(d['檢核清單JSON'] || []),
      狀態: status,
      機密等級: d['機密等級'] || '公開',
      保存年限: d['保存年限'] || '3年',
      Drive資料夾ID: folder ? folder.id : '',
      Drive資料夾URL: folder ? folder.url : '',
      最新進度摘要: d['最新進度摘要'] || '任務已建立',
      建立者: actor.name,
      建立時間: now,
      最後更新時間: now,
      附件清單JSON: JSON.stringify(mergedAssets)
    });

    appendSystemDiscussion_('TASK', newId, actor, `建立了任務「${title}」（截止日：${d['截止日期'] || '未指定'}）`);
    const projectProgress = d['所屬專案編號'] ? recalculateProjectProgress_(d['所屬專案編號']) : null;
    writeAuditLog_(actor.name, actor.role, 'TASK_CREATE', newId, title, 'OK');
    return { ok: true, id: newId, mode: 'created', projectProgress: projectProgress, driveUrl: folder ? folder.url : '', attachments: mergedAssets };
  });
}

function recalculateProjectProgress_(projectId) {
  if (!projectId) return null;
  const tasks = readTaskObjects_(TASK_SHEETS.TASKS)
    .filter((t) => String(t['所屬專案編號']) === String(projectId) && t['狀態'] !== '已刪除');
  if (tasks.length === 0) return 0;
  const total = tasks.reduce((sum, t) => sum + (Number(t['進度百分比']) || 0), 0);
  const avg = Math.round(total / tasks.length);
  updateTaskRowByKey_(TASK_SHEETS.PROJECTS, '專案編號', projectId, {
    完成百分比: avg,
    更新時間: formatDateTime_(new Date())
  });
  return avg;
}

/* ==========================================================================
 * 6. 固定任務清單：範本維護、一鍵套用展開、排程自動開單
 * ========================================================================== */

function handleTaskSaveTemplate_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD'], '僅最高管理員或秘書長可維護固定任務範本。');
  const d = payload.data || {};
  const title = String(d['任務標題'] || '').trim();
  if (!title) throw new Error('請填寫固定任務標題');
  const now = formatDateTime_(new Date());

  return withScriptLock_(() => {
    const existingId = String(d['範本編號'] || '').trim();
    const record = {
      範本分類: d['範本分類'] || '常態會務',
      任務標題: title,
      主管機關: d['主管機關'] || '促進會內部',
      法令依據: d['法令依據'] || '',
      執行SOP: d['執行SOP'] || '',
      注意事項: d['注意事項'] || '',
      週期類型: d['週期類型'] || '年度',
      週期規則JSON: typeof d['週期規則JSON'] === 'string' ? d['週期規則JSON'] : JSON.stringify(d['週期規則JSON'] || {}),
      提前開單天數: Number(d['提前開單天數']) || 14,
      預設主責角色: normalizeTaskRole_(d['預設主責角色'] || 'SEC_LEAD'),
      預設保存年限: d['預設保存年限'] || '5年',
      預設機密等級: d['預設機密等級'] || '公開',
      子任務範本JSON: typeof d['子任務範本JSON'] === 'string' ? d['子任務範本JSON'] : JSON.stringify(d['子任務範本JSON'] || []),
      啟用狀態: d['啟用狀態'] || '啟用',
      更新時間: now
    };
    if (existingId) {
      updateTaskRowByKey_(TASK_SHEETS.TEMPLATES, '範本編號', existingId, record);
      writeAuditLog_(actor.name, actor.role, 'TASK_UPDATE_TEMPLATE', existingId, title, 'OK');
      return { ok: true, id: existingId, mode: 'updated' };
    }
    const newId = generateId_('TPL');
    appendTaskRow_(TASK_SHEETS.TEMPLATES, Object.assign({ 範本編號: newId, 最後開單紀錄: '' }, record));
    writeAuditLog_(actor.name, actor.role, 'TASK_CREATE_TEMPLATE', newId, title, 'OK');
    return { ok: true, id: newId, mode: 'created' };
  });
}

function handleTaskSpawnFromTemplate_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD'], '權限不足，無法套用固定任務範本。');
  const templateId = String(payload.templateId || '').trim();
  const tpl = readTaskObjects_(TASK_SHEETS.TEMPLATES).find((t) => t['範本編號'] === templateId);
  if (!tpl) throw new Error('找不到固定任務範本：' + templateId);

  const baseDate = payload.baseDate ? new Date(payload.baseDate) : new Date();
  const yearPrefix = payload.periodLabel || `${baseDate.getFullYear()}年`;
  const subTemplates = safeJsonParse_(tpl['子任務範本JSON'], []);

  // 若範本內含子任務清單（例如公益勸募、理監事改選、大型活動），自動建立專案＋子任務鏈
  if (Array.isArray(subTemplates) && subTemplates.length > 0) {
    const endOffset = subTemplates.reduce((max, s) => Math.max(max, Number(s.offsetDays) || 30), 30);
    const endDate = new Date(baseDate.getTime() + endOffset * 86400000);
    const prjRes = handleTaskSaveProject_({
      data: {
        專案名稱: `${yearPrefix}｜${tpl['任務標題']}`,
        專案類別: tpl['範本分類'],
        專案目標: `${tpl['執行SOP']}\n【注意事項】${tpl['注意事項']}`,
        預計開始日: formatDate_(baseDate),
        預計結束日: formatDate_(endDate)
      }
    }, actor);

    const createdTaskIds = [];
    subTemplates.forEach((st) => {
      const due = new Date(baseDate.getTime() + (Number(st.offsetDays) || 14) * 86400000);
      const tRes = handleTaskSaveTask_({
        data: {
          所屬專案編號: prjRes.id,
          來源範本編號: templateId,
          任務標題: st.title,
          任務類別: tpl['範本分類'],
          任務說明與SOP: tpl['執行SOP'],
          主管機關: tpl['主管機關'],
          法令依據: tpl['法令依據'],
          優先級: '高',
          截止日期: formatDate_(due),
          機密等級: tpl['預設機密等級'] || '公開',
          保存年限: tpl['預設保存年限'] || '5年'
        }
      }, actor);
      createdTaskIds.push(tRes.id);
    });

    updateTaskRowByKey_(TASK_SHEETS.TEMPLATES, '範本編號', templateId, {
      最後開單紀錄: `${yearPrefix} (${formatDate_(new Date())})`,
      更新時間: formatDateTime_(new Date())
    });
    return { ok: true, mode: 'project_chain', projectId: prjRes.id, taskIds: createdTaskIds };
  }

  // 單一固定任務開單
  const dueDate = payload.dueDate || computeTemplateDueDate_(tpl, baseDate);
  const res = handleTaskSaveTask_({
    data: {
      來源範本編號: templateId,
      任務標題: `${yearPrefix}｜${tpl['任務標題']}`,
      任務類別: tpl['範本分類'],
      任務說明與SOP: `${tpl['執行SOP']}\n\n⚠️ 合規注意事項：${tpl['注意事項']}`,
      主管機關: tpl['主管機關'],
      法令依據: tpl['法令依據'],
      優先級: tpl['範本分類'] === '法定定期' ? '高' : '中',
      截止日期: dueDate,
      機密等級: tpl['預設機密等級'] || '公開',
      保存年限: tpl['預設保存年限'] || '5年'
    }
  }, actor);

  updateTaskRowByKey_(TASK_SHEETS.TEMPLATES, '範本編號', templateId, {
    最後開單紀錄: `${yearPrefix} (${formatDate_(new Date())})`,
    更新時間: formatDateTime_(new Date())
  });
  return { ok: true, mode: 'single_task', taskId: res.id, dueDate: dueDate };
}

function computeTemplateDueDate_(tpl, refDate) {
  const rule = safeJsonParse_(tpl['週期規則JSON'], {});
  const y = refDate.getFullYear();
  const m = refDate.getMonth() + 1;
  if (tpl['週期類型'] === '年度' && rule.month) {
    return `${y}-${String(rule.month).padStart(2, '0')}-${String(rule.day || 28).padStart(2, '0')}`;
  }
  if ((tpl['週期類型'] === '半年度' || tpl['週期類型'] === '每季') && Array.isArray(rule.months)) {
    const nextM = rule.months.find((mm) => mm >= m) || rule.months[0];
    const targetY = nextM >= m ? y : y + 1;
    return `${targetY}-${String(nextM).padStart(2, '0')}-${String(rule.day || 25).padStart(2, '0')}`;
  }
  if (tpl['週期類型'] === '每月') {
    const d = Math.min(28, Number(rule.day) || 10);
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const fallback = new Date(refDate.getTime() + 14 * 86400000);
  return formatDate_(fallback);
}

/**
 * 每日排程觸發器：自動檢查應開單之固定任務，並於週一或有逾期時推送 LINE Bot 摘要（選配）
 */
function runDailyTaskScheduler() {
  const today = new Date();
  const templates = readTaskObjects_(TASK_SHEETS.TEMPLATES).filter((t) => t['啟用狀態'] === '啟用' && t['週期類型'] !== '事件觸發');
  const systemActor = { uid: 'SYSTEM', name: '固定任務排程引擎', role: 'ADM_MASTER' };
  const spawned = [];

  templates.forEach((tpl) => {
    const dueStr = computeTemplateDueDate_(tpl, today);
    const dueDate = new Date(dueStr + 'T00:00:00+08:00');
    const diffDays = Math.ceil((dueDate.getTime() - today.getTime()) / 86400000);
    const leadDays = Number(tpl['提前開單天數']) || 14;
    const periodTag = tpl['週期類型'] === '每月'
      ? `${today.getFullYear()}年${today.getMonth() + 1}月`
      : `${dueDate.getFullYear()}年${tpl['週期類型'] === '年度' ? '' : (dueDate.getMonth() + 1) + '月期'}`;

    if (diffDays >= 0 && diffDays <= leadDays && !String(tpl['最後開單紀錄'] || '').startsWith(periodTag)) {
      const res = handleTaskSpawnFromTemplate_({ templateId: tpl['範本編號'], dueDate: dueStr, periodLabel: periodTag }, systemActor);
      spawned.push({ templateId: tpl['範本編號'], title: tpl['任務標題'], result: res });
    }
  });

  // 若為每週一（day === 1）或有逾期紅燈且已設定 LINE Bot Token + 管理群 ID，則自動發送管理群週報
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') && props.getProperty('MANAGEMENT_GROUP_ID')) {
    if (today.getDay() === 1) {
      pushLineGroupDigest_(systemActor, '每週一自動進度週報');
    }
  }
  return { ok: true, spawnedCount: spawned.length, spawned: spawned };
}

/* ==========================================================================
 * 7. 任務討論平台（留言、決議、一鍵轉子任務、Drive 附件上傳）
 * ========================================================================== */

function appendSystemDiscussion_(targetType, targetId, actor, text) {
  appendTaskRow_(TASK_SHEETS.DISCUSSIONS, {
    留言編號: generateId_('MSG'),
    目標類型: targetType,
    目標編號: targetId,
    回覆父留言ID: '',
    發言者UID: actor.uid || 'SYSTEM',
    發言者姓名: actor.name || '系統',
    發言者角色: normalizeTaskRole_(actor.role),
    留言類型: '系統動態',
    內容: text,
    提及人員JSON: '[]',
    附件清單JSON: '[]',
    是否為正式決議: false,
    是否置頂: false,
    狀態: '正常',
    建立時間: formatDateTime_(new Date())
  });
}

function handleTaskListDiscussions_(payload, actor) {
  const targetType = String(payload.targetType || 'TASK').toUpperCase();
  const targetId = String(payload.targetId || '').trim();
  if (!targetId) throw new Error('缺少討論目標編號');

  const rows = readTaskObjects_(TASK_SHEETS.DISCUSSIONS)
    .filter((r) => r['狀態'] !== '已刪除' && String(r['目標類型']) === targetType && String(r['目標編號']) === targetId)
    .map((r) => Object.assign({}, r, {
      mentions: safeJsonParse_(r['提及人員JSON'], []),
      attachments: safeJsonParse_(r['附件清單JSON'], [])
    }));

  return { ok: true, items: rows };
}

function handleTaskAddComment_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD', 'STAFF_VOL'], '唯讀角色不可發表討論留言。');
  const targetType = String(payload.targetType || 'TASK').toUpperCase();
  const targetId = String(payload.targetId || '').trim();
  const content = String(payload.content || '').trim();
  const hasFiles = (Array.isArray(payload.files) && payload.files.length > 0) || (payload.fileBase64 && payload.fileName);
  const hasLinks = Array.isArray(payload.links) && payload.links.length > 0;
  if (!targetId || (!content && !hasFiles && !hasLinks)) throw new Error('請填寫討論內容或附加檔案／照片／連結');

  return withScriptLock_(() => {
    const newFiles = Array.isArray(payload.files) ? payload.files.slice() : [];
    if (payload.fileBase64 && payload.fileName) {
      newFiles.push({
        name: payload.fileName,
        mimeType: payload.fileMimeType || '',
        base64: payload.fileBase64
      });
    }
    const attachments = mergeNodeAssets_([], newFiles, payload.links, targetType, targetId, actor);

    const msgId = generateId_('MSG');
    const isDecision = Boolean(payload.isDecision) && getRoleLevel_(actor.role) >= ROLE_LEVELS.PM_LEAD;
    appendTaskRow_(TASK_SHEETS.DISCUSSIONS, {
      留言編號: msgId,
      目標類型: targetType,
      目標編號: targetId,
      回覆父留言ID: payload.parentId || '',
      發言者UID: actor.uid,
      發言者姓名: actor.name,
      發言者角色: normalizeTaskRole_(actor.role),
      留言類型: isDecision ? '正式決議' : '一般討論',
      內容: content || (attachments.length ? `📎 上傳了 ${attachments.length} 項附件／照片／連結` : ''),
      提及人員JSON: JSON.stringify(payload.mentions || []),
      附件清單JSON: JSON.stringify(attachments),
      是否為正式決議: isDecision,
      是否置頂: isDecision || Boolean(payload.isPinned),
      狀態: '正常',
      建立時間: formatDateTime_(new Date())
    });

    writeAuditLog_(actor.name, actor.role, 'TASK_ADD_COMMENT', targetId, (content || '附件留言').slice(0, 80), 'OK');
    return { ok: true, id: msgId, attachments: attachments };
  });
}

function handleTaskToggleDecision_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD'], '僅主管、監事或專案負責人可標記正式決議。');
  const msgId = String(payload.msgId || '').trim();
  const isDecision = Boolean(payload.isDecision);
  return withScriptLock_(() => {
    updateTaskRowByKey_(TASK_SHEETS.DISCUSSIONS, '留言編號', msgId, {
      是否為正式決議: isDecision,
      是否置頂: isDecision,
      留言類型: isDecision ? '正式決議' : '一般討論'
    });
    writeAuditLog_(actor.name, actor.role, 'TASK_TOGGLE_DECISION', msgId, isDecision ? '標記為正式決議' : '取消決議標記', 'OK');
    return { ok: true, id: msgId, isDecision: isDecision };
  });
}

/* ==========================================================================
 * 8. Google Drive 自動分夾、多媒體節點附件上傳與一鍵結案歸檔
 * ========================================================================== */

function getOrCreateDriveFolder_(parent, name) {
  const safeName = String(name || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  const it = parent.getFoldersByName(safeName);
  return it.hasNext() ? it.next() : parent.createFolder(safeName);
}

function ensureArchiveSubfolder_(year, categoryFolderName, itemFolderName) {
  try {
    const rootId = PropertiesService.getScriptProperties().getProperty('TASK_ARCHIVE_ROOT_FOLDER_ID');
    const root = rootId ? DriveApp.getFolderById(rootId) : getOrCreateDriveFolder_(DriveApp.getRootFolder(), 'TPDA_任務與專案歸檔庫');
    const yearFolder = getOrCreateDriveFolder_(root, `${year}年`);
    const catFolder = getOrCreateDriveFolder_(yearFolder, categoryFolderName || '04_常態會務與志工');
    const itemFolder = getOrCreateDriveFolder_(catFolder, itemFolderName);
    return { id: itemFolder.getId(), url: itemFolder.getUrl(), folder: itemFolder };
  } catch (err) {
    console.warn('建立 Drive 資料夾略過（尚未授權或無根目錄）：', err);
    return null;
  }
}

function uploadTaskAttachment_(targetType, targetId, fileName, mimeType, base64Data, overrideFolder) {
  const cleanB64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '');
  if (!cleanB64) return null;
  const resolvedMime = mimeType || (/^data:([^;]+);base64,/.exec(String(base64Data || '')) || [])[1] || 'application/octet-stream';
  const blob = Utilities.newBlob(Utilities.base64Decode(cleanB64), resolvedMime, fileName || '未命名附件');

  let folder = overrideFolder || null;
  if (!folder) {
    if (targetType === 'VAULT') {
      const created = ensureArchiveSubfolder_(new Date().getFullYear(), '05_文件館與相簿', `${targetId}_館藏`);
      folder = created ? created.folder : DriveApp.getRootFolder();
    } else {
      const sheet = targetType === 'PROJECT' ? TASK_SHEETS.PROJECTS : TASK_SHEETS.TASKS;
      const keyCol = targetType === 'PROJECT' ? '專案編號' : '任務編號';
      const item = readTaskObjects_(sheet).find((r) => String(r[keyCol]) === String(targetId));
      if (item && item['Drive資料夾ID']) {
        try { folder = DriveApp.getFolderById(item['Drive資料夾ID']); } catch (e) { folder = null; }
      }
      if (!folder) {
        const created = ensureArchiveSubfolder_(new Date().getFullYear(), '04_常態會務與志工', `${targetId}_附件`);
        folder = created ? created.folder : DriveApp.getRootFolder();
      }
    }
  }

  const file = folder.createFile(blob);
  const isImage = /^image\//i.test(resolvedMime) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(String(fileName || ''));
  try {
    if (typeof file.setSharing === 'function') {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    }
  } catch (e) {
    // 網域原則限制公開連結時略過，維持 Drive 原權限
  }
  const fid = file.getId();
  return {
    id: generateId_('ATT'),
    driveId: fid,
    kind: isImage ? 'photo' : 'file',
    name: file.getName(),
    mimeType: resolvedMime,
    url: file.getUrl(),
    thumbUrl: isImage ? `https://drive.google.com/thumbnail?id=${fid}&sz=w800` : '',
    downloadUrl: `https://drive.google.com/uc?export=download&id=${fid}`,
    uploadedAt: formatDateTime_(new Date())
  };
}

function mergeNodeAssets_(existingList, newFiles, links, targetType, targetId, actor, overrideFolder) {
  const out = Array.isArray(existingList) ? existingList.slice() : [];
  if (Array.isArray(newFiles)) {
    newFiles.forEach((f) => {
      if (!f || !f.base64 || !f.name) return;
      const uploaded = uploadTaskAttachment_(targetType, targetId, f.name, f.mimeType, f.base64, overrideFolder);
      if (uploaded) {
        if (f.kind === 'photo' || f.kind === 'file') uploaded.kind = f.kind;
        if (f.caption) uploaded.caption = String(f.caption).slice(0, 200);
        uploaded.uploadedBy = actor ? actor.name : '';
        out.push(uploaded);
      }
    });
  }
  if (Array.isArray(links)) {
    links.forEach((lk) => {
      if (!lk || !lk.url) return;
      const url = String(lk.url).trim();
      if (!/^https?:\/\//i.test(url)) return;
      out.push({
        id: lk.id || generateId_('LNK'),
        kind: lk.kind === 'photo' ? 'photo' : 'link',
        name: String(lk.name || url).trim().slice(0, 120),
        url: url,
        thumbUrl: lk.kind === 'photo' ? url : '',
        downloadUrl: url,
        uploadedBy: actor ? actor.name : '',
        uploadedAt: formatDateTime_(new Date())
      });
    });
  }
  return out;
}

function handleTaskAddNodeAsset_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT', 'PM_LEAD', 'STAFF_VOL'], '唯讀角色不可新增節點附件。');
  const targetType = String(payload.targetType || 'TASK').toUpperCase();
  const targetId = String(payload.targetId || '').trim();
  if (!targetId) throw new Error('缺少目標編號');

  return withScriptLock_(() => {
    const sheet = targetType === 'PROJECT' ? TASK_SHEETS.PROJECTS : TASK_SHEETS.TASKS;
    const keyCol = targetType === 'PROJECT' ? '專案編號' : '任務編號';
    const item = readTaskObjects_(sheet).find((r) => String(r[keyCol]) === targetId);
    if (!item) throw new Error('找不到目標項目：' + targetId);
    if (item['狀態'] === '已歸檔' && normalizeTaskRole_(actor.role) !== 'ADM_MASTER') {
      throw new Error('已結案歸檔項目已鎖定，不可再變更附件。');
    }

    const current = safeJsonParse_(item['附件清單JSON'], []);
    const merged = mergeNodeAssets_(current, payload.files, payload.links, targetType, targetId, actor);
    const timeCol = targetType === 'PROJECT' ? '更新時間' : '最後更新時間';
    const patch = { 附件清單JSON: JSON.stringify(merged) };
    patch[timeCol] = formatDateTime_(new Date());
    updateTaskRowByKey_(sheet, keyCol, targetId, patch);
    writeAuditLog_(actor.name, actor.role, 'TASK_ADD_NODE_ASSET', targetId, `附件總數：${merged.length}`, 'OK');
    return { ok: true, id: targetId, attachments: merged };
  });
}

function handleTaskRemoveNodeAsset_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'PM_LEAD', 'STAFF_VOL'], '權限不足，無法移除附件。');
  const targetType = String(payload.targetType || 'TASK').toUpperCase();
  const targetId = String(payload.targetId || '').trim();
  const assetId = String(payload.assetId || '').trim();
  if (!targetId || !assetId) throw new Error('缺少目標編號或附件編號');

  return withScriptLock_(() => {
    const sheet = targetType === 'PROJECT' ? TASK_SHEETS.PROJECTS : TASK_SHEETS.TASKS;
    const keyCol = targetType === 'PROJECT' ? '專案編號' : '任務編號';
    const item = readTaskObjects_(sheet).find((r) => String(r[keyCol]) === targetId);
    if (!item) throw new Error('找不到目標項目：' + targetId);
    if (item['狀態'] === '已歸檔' && normalizeTaskRole_(actor.role) !== 'ADM_MASTER') {
      throw new Error('已歸檔項目鎖定，禁止刪除附件。');
    }
    const current = safeJsonParse_(item['附件清單JSON'], []);
    const next = current.filter((a) => String(a.id || a.driveId || a.url) !== assetId);
    const timeCol = targetType === 'PROJECT' ? '更新時間' : '最後更新時間';
    const patch = { 附件清單JSON: JSON.stringify(next) };
    patch[timeCol] = formatDateTime_(new Date());
    updateTaskRowByKey_(sheet, keyCol, targetId, patch);
    writeAuditLog_(actor.name, actor.role, 'TASK_REMOVE_NODE_ASSET', targetId, assetId, 'OK');
    return { ok: true, id: targetId, attachments: next };
  });
}

function computeRetentionUnlockDate_(retentionLabel, baseDate) {
  if (retentionLabel === '永久') return '永久保存（禁止銷毀）';
  const years = parseInt(String(retentionLabel || '3').replace(/[^\d]/g, ''), 10) || 3;
  const d = new Date(baseDate.getTime());
  d.setFullYear(d.getFullYear() + years);
  return formatDate_(d);
}

/**
 * 一鍵結案歸檔：產出結案摘要 PDF 存入 Drive、登記 #T5_資料歸檔清冊、鎖定原任務/專案為唯讀
 */
function handleTaskArchiveItem_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD'], '僅最高管理員或秘書長可執行正式結案歸檔。');
  const sourceType = String(payload.sourceType || 'TASK').toUpperCase();
  const sourceId = String(payload.sourceId || '').trim();
  if (!sourceId) throw new Error('缺少歸檔目標編號');

  return withScriptLock_(() => {
    const sheet = sourceType === 'PROJECT' ? TASK_SHEETS.PROJECTS : TASK_SHEETS.TASKS;
    const keyCol = sourceType === 'PROJECT' ? '專案編號' : '任務編號';
    const item = readTaskObjects_(sheet).find((r) => String(r[keyCol]) === sourceId);
    if (!item) throw new Error('找不到歸檔項目：' + sourceId);

    const now = new Date();
    const title = sourceType === 'PROJECT' ? item['專案名稱'] : item['任務標題'];
    const category = payload.category || (sourceType === 'PROJECT' ? item['專案類別'] : item['任務類別']) || '一般會務';
    const retention = payload.retention || item['保存年限'] || '5年';
    const confidentiality = payload.confidentiality || item['機密等級'] || '公開';
    const unlockDate = computeRetentionUnlockDate_(retention, now);

    // 擷取討論串與正式決議（若為專案結案，連同底下所有子任務之討論一併納入永久智庫）
    const childTasks = sourceType === 'PROJECT'
      ? readTaskObjects_(TASK_SHEETS.TASKS).filter((t) => String(t['所屬專案編號']) === sourceId && t['狀態'] !== '已刪除')
      : [];
    const targetIds = new Set([sourceId].concat(childTasks.map((t) => String(t['任務編號']))));
    const discussions = readTaskObjects_(TASK_SHEETS.DISCUSSIONS)
      .filter((m) => m['狀態'] !== '已刪除' && targetIds.has(String(m['目標編號'])));
    const decisions = discussions.filter((m) => m['是否為正式決議'] === true || String(m['是否為正式決議']) === 'true');
    const customSummary = String(payload.summary || '').trim();
    const customActions = String(payload.actionItems || '').trim();
    const decisionLines = decisions.map((m, i) => `${i + 1}. [${m['發言者姓名']}] ${m['內容']}`).join('\n');
    const combinedSummary = [
      customSummary ? `【結案摘要】\n${customSummary}` : '',
      customActions ? `【決策與行動方案】\n${customActions}` : '',
      decisionLines ? `【討論正式決議】\n${decisionLines}` : ''
    ].filter(Boolean).join('\n\n') || '（已結案歸檔封存）';

    // 產出結案快照 PDF 並存 Drive
    const folderCat = retention === '永久' ? '99_永久保存重要法務檔'
      : (/法定|合規/.test(category) ? '01_法定合規'
      : (/財務|勸募/.test(category) ? '03_財務憑證_限權' : '02_專案計畫'));
    const folderObj = ensureArchiveSubfolder_(now.getFullYear(), folderCat, `${sourceId}_${title}`);
    let pdfUrl = '';
    if (folderObj && folderObj.folder) {
      const html = `
        <html><head><meta charset="utf-8"><style>
          body{font-family:"Noto Sans TC",sans-serif;padding:24px;color:#1e293b;line-height:1.6}
          h1{color:#0f766e;border-bottom:2px solid #0f766e;padding-bottom:8px;font-size:20px}
          table{width:100%;border-collapse:collapse;margin:12px 0;font-size:13px}
          th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}
          th{background:#f1f5f9;width:24%}
          .box{background:#f8fafc;border-left:4px solid #0f766e;padding:12px;margin:12px 0;white-space:pre-wrap}
        </style></head><body>
          <h1>社團法人台灣帕金森病友權益促進會 — 結案歸檔摘要報告</h1>
          <table>
            <tr><th>編號 / 類型</th><td>${sourceId}（${sourceType === 'PROJECT' ? '專案' : '任務'}）</td></tr>
            <tr><th>名稱</th><td>${title}</td></tr>
            <tr><th>分類 / 機密等級</th><td>${category} ／ ${confidentiality}</td></tr>
            <tr><th>法定保存年限</th><td>${retention}（最早可銷毀日：${unlockDate}）</td></tr>
            <tr><th>歸檔執行 / 核准</th><td>${actor.name}（${formatDateTime_(now)}）</td></tr>
          </table>
          <h3>📝 結案摘要、決策與行動方案</h3>
          <div class="box">${combinedSummary}</div>
          <h3>💬 完整討論與動態紀錄（共 ${discussions.length} 則）</h3>
          <div class="box">${discussions.map((d) => `[${d['建立時間']}] ${d['發言者姓名']}（${d['留言類型']}）：${d['內容']}`).join('\n') || '無紀錄'}</div>
        </body></html>`;
      try {
        const pdfBlob = Utilities.newBlob(html, 'text/html', `結案歸檔摘要_${sourceId}.html`)
          .getAs('application/pdf')
          .setName(`結案歸檔摘要_${sourceId}.pdf`);
        const pdfFile = folderObj.folder.createFile(pdfBlob);
        pdfUrl = pdfFile.getUrl();
      } catch (e) {
        console.warn('產出歸檔 PDF 失敗：', e);
      }
    }

    const archiveId = generateId_('ARC');
    appendTaskRow_(TASK_SHEETS.ARCHIVES, {
      歸檔編號: archiveId,
      來源類型: sourceType,
      來源編號: sourceId,
      歸檔年度: String(now.getFullYear()),
      歸檔分類: category,
      歸檔名稱: title,
      保存年限: retention,
      最早可銷毀日: unlockDate,
      機密權限等級: confidentiality,
      Drive資料夾URL: folderObj ? folderObj.url : (item['Drive資料夾URL'] || ''),
      結案快照PDF連結: pdfUrl,
      決議摘要: combinedSummary.slice(0, 1500),
      歸檔執行人: actor.name,
      核准人: payload.approver || actor.name,
      狀態: '已歸檔鎖定',
      歸檔時間: formatDateTime_(now)
    });

    // 鎖定原項目為「已歸檔」
    updateTaskRowByKey_(sheet, keyCol, sourceId, sourceType === 'PROJECT'
      ? { 狀態: '已歸檔', 完成百分比: 100, 更新時間: formatDateTime_(now) }
      : { 狀態: '已歸檔', 進度百分比: 100, 最後更新時間: formatDateTime_(now) }
    );

    // 結案聯動機制：若為專案結案，同步自動鎖定底下所有未歸檔子任務
    let lockedChildCount = 0;
    if (sourceType === 'PROJECT' && childTasks.length > 0) {
      childTasks.forEach((ct) => {
        if (ct['狀態'] !== '已歸檔') {
          updateTaskRowByKey_(TASK_SHEETS.TASKS, '任務編號', ct['任務編號'], {
            狀態: '已歸檔',
            最後更新時間: formatDateTime_(now)
          });
          lockedChildCount++;
        }
      });
    }

    appendSystemDiscussion_(sourceType, sourceId, actor, `已完成正式結案歸檔（歸檔編號：${archiveId}，保存年限：${retention}${lockedChildCount ? `，同步鎖定 ${lockedChildCount} 項子任務` : ''}）`);
    writeAuditLog_(actor.name, actor.role, 'TASK_ARCHIVE', sourceId, `${archiveId} 保存${retention} 聯動鎖定${lockedChildCount}`, 'OK');
    return { ok: true, archiveId: archiveId, pdfUrl: pdfUrl, driveUrl: folderObj ? folderObj.url : '', lockedChildCount: lockedChildCount };
  });
}

function handleTaskDeleteItem_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD'], '僅最高管理員或秘書長可刪除錯誤登錄之項目。');
  const sourceType = String(payload.sourceType || 'TASK').toUpperCase();
  const sourceId = String(payload.sourceId || '').trim();
  if (!sourceId) throw new Error('缺少刪除項目編號');
  return withScriptLock_(() => {
    const sheet = sourceType === 'PROJECT' ? TASK_SHEETS.PROJECTS : TASK_SHEETS.TASKS;
    const keyCol = sourceType === 'PROJECT' ? '專案編號' : '任務編號';
    const item = readTaskObjects_(sheet).find((r) => String(r[keyCol]) === sourceId);
    if (!item) throw new Error('找不到項目：' + sourceId);
    if (item['狀態'] === '已歸檔') throw new Error('已歸檔鎖定之法定保存項目禁止刪除。');
    updateTaskRowByKey_(sheet, keyCol, sourceId, { 狀態: '已刪除' });
    writeAuditLog_(actor.name, actor.role, 'TASK_DELETE_' + sourceType, sourceId, '管理員軟刪除', 'OK');
    return { ok: true, id: sourceId };
  });
}

function handleTaskUnlockArchive_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER'], '僅最高管理員（理事長）可解鎖已歸檔項目。');
  const sourceType = String(payload.sourceType || 'TASK').toUpperCase();
  const sourceId = String(payload.sourceId || '').trim();
  const reason = String(payload.reason || '').trim();
  if (!sourceId || !reason) throw new Error('解鎖已歸檔項目須填寫原因');

  return withScriptLock_(() => {
    const sheet = sourceType === 'PROJECT' ? TASK_SHEETS.PROJECTS : TASK_SHEETS.TASKS;
    const keyCol = sourceType === 'PROJECT' ? '專案編號' : '任務編號';
    updateTaskRowByKey_(sheet, keyCol, sourceId, { 狀態: '進行中' });
    appendSystemDiscussion_(sourceType, sourceId, actor, `🔓 最高管理員解除歸檔鎖定，原因：${reason}`);
    writeAuditLog_(actor.name, actor.role, 'TASK_UNLOCK_ARCHIVE', sourceId, reason, 'OK');
    return { ok: true };
  });
}

/* ==========================================================================
 * 9. LINE LIFF 回報留痕與管理群 Bot 摘要推播（模式 C 選配）
 * ========================================================================== */

function handleTaskLogBroadcast_(payload, actor) {
  const id = generateId_('BRC');
  appendTaskRow_(TASK_SHEETS.BROADCASTS, {
    推播編號: id,
    目標類型: payload.targetType || 'TASK',
    目標編號: payload.targetId || 'SUMMARY',
    目標名稱: payload.targetName || '進度總覽',
    傳送方式: payload.method || 'LIFF_SEND_MESSAGES',
    目標對象: payload.recipient || '管理群',
    進度快照: String(payload.progressSnapshot || ''),
    推播摘要: String(payload.summary || '').slice(0, 300),
    發送者UID: actor.uid,
    發送者姓名: actor.name,
    發送結果: payload.result || 'OK',
    發送時間: formatDateTime_(new Date())
  });
  return { ok: true, id: id };
}

function pushLineGroupDigest_(actor, customTitle) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  const groupId = props.getProperty('MANAGEMENT_GROUP_ID');
  const liffId = props.getProperty('TASK_LIFF_ID') || '2009456572-VIoH1oY0';
  if (!token || !groupId) {
    throw new Error('尚未於指令碼屬性設定 LINE_CHANNEL_ACCESS_TOKEN 或 MANAGEMENT_GROUP_ID。');
  }

  const dash = handleTaskGetDashboard_(actor);
  const kpi = dash.kpi;
  const topTasks = dash.tasks
    .filter((t) => t['狀態'] !== '已完成' && t['狀態'] !== '已歸檔')
    .slice(0, 5)
    .map((t) => `• ${t['任務標題']}（${t['進度百分比'] || 0}%｜${t['主責人姓名'] || '未指派'}）`)
    .join('\n') || '目前無進行中任務';

  const flex = {
    type: 'flex',
    altText: `📊 帕促會任務進度週報：進行中 ${kpi.openTasks} 項、逾期 ${kpi.overdueTasks} 項`,
    contents: {
      type: 'bubble',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0F766E',
        contents: [
          { type: 'text', text: customTitle || '📊 帕促會任務進度總覽', color: '#FFFFFF', weight: 'bold', size: 'lg' },
          { type: 'text', text: formatDateTime_(new Date()), color: '#CCFBF1', size: 'xs', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            contents: [
              { type: 'text', text: `📁 進行專案：${kpi.activeProjects}`, size: 'sm', weight: 'bold', flex: 1 },
              { type: 'text', text: `🔴 逾期警示：${kpi.overdueTasks}`, size: 'sm', weight: 'bold', color: kpi.overdueTasks > 0 ? '#DC2626' : '#059669', flex: 1 }
            ]
          },
          { type: 'separator' },
          { type: 'text', text: '近期重點任務', weight: 'bold', size: 'sm', color: '#334155' },
          { type: 'text', text: topTasks, wrap: true, size: 'xs', color: '#475569' }
        ]
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#0F766E',
            action: {
              type: 'uri',
              label: '📋 開啟帕促會任務管理系統',
              uri: `https://liff.line.me/${liffId}?view=dashboard`
            }
          }
        ]
      }
    }
  };

  const resp = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ to: groupId, messages: [flex] }),
    muteHttpExceptions: true
  });
  const ok = resp.getResponseCode() === 200;
  handleTaskLogBroadcast_({
    targetType: 'SUMMARY',
    targetId: 'BOT_DIGEST',
    targetName: customTitle || '管理群自動進度週報',
    method: 'LINE_BOT_PUSH',
    recipient: groupId,
    progressSnapshot: `進行中:${kpi.openTasks}/逾期:${kpi.overdueTasks}`,
    summary: topTasks,
    result: ok ? 'OK' : `HTTP_${resp.getResponseCode()}`
  }, actor);

  if (!ok) throw new Error('LINE Bot 推播失敗：' + resp.getContentText());
  return { ok: true };
}

function handleTaskListAuditLogs_(actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'FIN_AUDIT'], '僅管理員、秘書長或監事可查閱稽核紀錄。');
  const logs = readSheetObjects_(TPDA_CONFIG.SHEETS.AUDIT_LOG);
  const broadcasts = readTaskObjects_(TASK_SHEETS.BROADCASTS);
  return {
    ok: true,
    auditLogs: logs.slice(-100).reverse(),
    broadcastLogs: broadcasts.slice(-50).reverse()
  };
}

/* ==========================================================================
 * 9B. 文件館與相簿專區 (#T7_文件館與相簿)：支援子項目、開放(唯讀可下載)與管制(密碼/指定人員)
 * ========================================================================== */

function hashVaultPassword_(rawPassword, salt) {
  const pwd = String(rawPassword || '');
  if (!pwd) return '';
  const input = `TPDA_VAULT_V1::${String(salt || '')}::${pwd}`;
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  return digest.map((b) => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');
}

function isVaultManager_(item, actor) {
  const role = normalizeTaskRole_(actor && actor.role);
  if (role === 'ADM_MASTER' || role === 'SEC_LEAD') return true;
  if (item && role === 'PM_LEAD') {
    if (String(item['建立者UID'] || '') && String(item['建立者UID']) === String(actor.uid)) return true;
    if (String(item['建立者姓名'] || '') && String(item['建立者姓名']) === String(actor.name)) return true;
  }
  return false;
}

function isActorInVaultMembers_(item, actor) {
  const members = safeJsonParse_(item['授權人員JSON'], []);
  if (!Array.isArray(members) || members.length === 0) return false;
  return members.some((m) => {
    const mUid = String((m && (m.uid || m.lineUid)) || '').trim();
    const mName = String((typeof m === 'string' ? m : (m && m.name)) || '').trim();
    return (mUid && mUid === String(actor.uid || '')) || (mName && mName === String(actor.name || ''));
  });
}

function formatVaultItemForClient_(item, actor, forceUnlocked) {
  const canManage = isVaultManager_(item, actor);
  const accessMode = String(item['權限模式'] || 'OPEN').toUpperCase(); // OPEN | RESTRICTED
  const restrictType = String(item['管制方式'] || 'PASSWORD').toUpperCase(); // PASSWORD | MEMBERS | BOTH
  const hasPassword = Boolean(String(item['存取密碼雜湊'] || '').trim());
  const members = safeJsonParse_(item['授權人員JSON'], []);
  const inMembers = isActorInVaultMembers_(item, actor);
  const isCreator = (String(item['建立者UID'] || '') && String(item['建立者UID']) === String(actor.uid)) ||
    (String(item['建立者姓名'] || '') && String(item['建立者姓名']) === String(actor.name));

  let unlocked = false;
  if (accessMode === 'OPEN') {
    unlocked = true;
  } else if (forceUnlocked || canManage || isCreator) {
    unlocked = true;
  } else if (restrictType === 'MEMBERS' && inMembers) {
    unlocked = true;
  } else if (restrictType === 'BOTH' && inMembers) {
    unlocked = true;
  }

  const allAttachments = safeJsonParse_(item['附件清單JSON'], []);
  const canPasswordUnlock = accessMode === 'RESTRICTED' && (restrictType === 'PASSWORD' || restrictType === 'BOTH') && hasPassword;

  return {
    項目編號: item['項目編號'],
    專區類型: item['專區類型'] || 'DOC',
    父項目編號: item['父項目編號'] || '',
    項目名稱: item['項目名稱'] || '',
    分類標籤: item['分類標籤'] || '',
    封面縮圖URL: unlocked ? (item['封面縮圖URL'] || '') : '',
    內容說明: unlocked ? (item['內容說明'] || '') : '',
    附件清單JSON: unlocked ? JSON.stringify(allAttachments) : '[]',
    assetCount: allAttachments.length,
    photoCount: allAttachments.filter((a) => a.kind === 'photo').length,
    權限模式: accessMode,
    管制方式: accessMode === 'RESTRICTED' ? restrictType : '',
    hasPassword: hasPassword,
    授權人員JSON: canManage ? JSON.stringify(members) : JSON.stringify(members.map((m) => ({ name: typeof m === 'string' ? m : (m.name || '') }))),
    memberCount: members.length,
    排序: Number(item['排序']) || 0,
    狀態: item['狀態'] || '正常',
    建立者姓名: item['建立者姓名'] || '',
    建立時間: item['建立時間'] || '',
    更新時間: item['更新時間'] || '',
    locked: !unlocked,
    canPasswordUnlock: canPasswordUnlock,
    canView: unlocked,
    canDownload: unlocked,
    canEdit: canManage,
    canDelete: canManage
  };
}

function handleTaskListVault_(actor) {
  const rows = readTaskObjects_(TASK_SHEETS.VAULT).filter((r) => r['狀態'] !== '已刪除');
  const items = rows.map((r) => formatVaultItemForClient_(r, actor, false));
  items.sort((a, b) => (a['排序'] - b['排序']) || String(b['更新時間'] || '').localeCompare(String(a['更新時間'] || '')));
  return { ok: true, items: items };
}

function handleTaskSaveVault_(payload, actor) {
  requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD', 'PM_LEAD'], '開放專區為唯讀可下載，僅管理員、秘書長或專案負責人可建立／管理文件館與相簿項目。');
  const d = payload.data || {};
  const title = String(d['項目名稱'] || '').trim();
  if (!title) throw new Error('請填寫項目名稱');

  const sectionType = String(d['專區類型'] || 'DOC').toUpperCase() === 'ALBUM' ? 'ALBUM' : 'DOC';
  const parentId = String(d['父項目編號'] || '').trim();
  const accessMode = String(d['權限模式'] || 'OPEN').toUpperCase() === 'RESTRICTED' ? 'RESTRICTED' : 'OPEN';
  let restrictType = String(d['管制方式'] || 'PASSWORD').toUpperCase();
  if (!['PASSWORD', 'MEMBERS', 'BOTH'].includes(restrictType)) restrictType = 'PASSWORD';
  const rawPassword = String(payload.password || d.password || '').trim();
  const membersList = typeof d['授權人員JSON'] === 'string'
    ? safeJsonParse_(d['授權人員JSON'], [])
    : (Array.isArray(d['授權人員JSON']) ? d['授權人員JSON'] : []);
  const now = formatDateTime_(new Date());

  return withScriptLock_(() => {
    const existingId = String(d['項目編號'] || '').trim();
    if (existingId) {
      const existing = readTaskObjects_(TASK_SHEETS.VAULT).find((r) => String(r['項目編號']) === existingId && r['狀態'] !== '已刪除');
      if (!existing) throw new Error('找不到文件館／相簿項目：' + existingId);
      if (!isVaultManager_(existing, actor)) {
        throw new Error('開放項目僅供唯讀檢視與下載，您無權修改此項目。');
      }

      const baseAssets = d['附件清單JSON'] !== undefined
        ? (typeof d['附件清單JSON'] === 'string' ? safeJsonParse_(d['附件清單JSON'], []) : (Array.isArray(d['附件清單JSON']) ? d['附件清單JSON'] : []))
        : safeJsonParse_(existing['附件清單JSON'], []);
      const mergedAssets = mergeNodeAssets_(baseAssets, payload.newFiles, payload.links, 'VAULT', existingId, actor);
      const firstPhoto = mergedAssets.find((a) => a.kind === 'photo');
      const coverUrl = d['封面縮圖URL'] !== undefined && d['封面縮圖URL'] !== ''
        ? d['封面縮圖URL']
        : (existing['封面縮圖URL'] || (firstPhoto ? (firstPhoto.thumbUrl || firstPhoto.url) : ''));

      let pwdHash = existing['存取密碼雜湊'] || '';
      if (accessMode === 'OPEN') {
        pwdHash = '';
      } else if (rawPassword) {
        pwdHash = hashVaultPassword_(rawPassword, existingId);
      } else if ((restrictType === 'PASSWORD' || restrictType === 'BOTH') && !pwdHash) {
        throw new Error('選擇「密碼管制」時請設定存取密碼');
      }

      if (accessMode === 'RESTRICTED' && restrictType === 'MEMBERS' && membersList.length === 0) {
        throw new Error('選擇「設定有權限的人」時，請至少勾選一位授權成員');
      }

      updateTaskRowByKey_(TASK_SHEETS.VAULT, '項目編號', existingId, {
        專區類型: sectionType,
        父項目編號: parentId,
        項目名稱: title,
        分類標籤: d['分類標籤'] !== undefined ? d['分類標籤'] : existing['分類標籤'],
        內容說明: d['內容說明'] !== undefined ? d['內容說明'] : existing['內容說明'],
        封面縮圖URL: coverUrl,
        附件清單JSON: JSON.stringify(mergedAssets),
        權限模式: accessMode,
        管制方式: accessMode === 'RESTRICTED' ? restrictType : '',
        存取密碼雜湊: pwdHash,
        授權人員JSON: JSON.stringify(accessMode === 'RESTRICTED' ? membersList : []),
        排序: d['排序'] !== undefined ? Number(d['排序']) || 0 : existing['排序'],
        更新時間: now
      });

      writeAuditLog_(actor.name, actor.role, 'TASK_UPDATE_VAULT', existingId, `${title} (${accessMode})`, 'OK');
      const updatedRow = readTaskObjects_(TASK_SHEETS.VAULT).find((r) => String(r['項目編號']) === existingId);
      return { ok: true, id: existingId, mode: 'updated', item: formatVaultItemForClient_(updatedRow, actor, true) };
    }

    const newId = generateId_(sectionType === 'ALBUM' ? 'ALB' : 'DOC');
    if (accessMode === 'RESTRICTED' && (restrictType === 'PASSWORD' || restrictType === 'BOTH') && !rawPassword) {
      throw new Error('選擇「密碼管制」時請設定存取密碼');
    }
    if (accessMode === 'RESTRICTED' && restrictType === 'MEMBERS' && membersList.length === 0) {
      throw new Error('選擇「設定有權限的人」時，請至少勾選一位授權成員');
    }

    const initAssets = typeof d['附件清單JSON'] === 'string'
      ? safeJsonParse_(d['附件清單JSON'], [])
      : (Array.isArray(d['附件清單JSON']) ? d['附件清單JSON'] : []);
    const mergedAssets = mergeNodeAssets_(initAssets, payload.newFiles, payload.links, 'VAULT', newId, actor);
    const firstPhoto = mergedAssets.find((a) => a.kind === 'photo');
    const coverUrl = d['封面縮圖URL'] || (firstPhoto ? (firstPhoto.thumbUrl || firstPhoto.url) : '');
    const pwdHash = (accessMode === 'RESTRICTED' && rawPassword) ? hashVaultPassword_(rawPassword, newId) : '';

    const record = {
      項目編號: newId,
      專區類型: sectionType,
      父項目編號: parentId,
      項目名稱: title,
      分類標籤: d['分類標籤'] || (sectionType === 'ALBUM' ? '活動相簿' : '會務文件'),
      內容說明: d['內容說明'] || '',
      封面縮圖URL: coverUrl,
      附件清單JSON: JSON.stringify(mergedAssets),
      權限模式: accessMode,
      管制方式: accessMode === 'RESTRICTED' ? restrictType : '',
      存取密碼雜湊: pwdHash,
      授權人員JSON: JSON.stringify(accessMode === 'RESTRICTED' ? membersList : []),
      排序: Number(d['排序']) || 0,
      狀態: '正常',
      建立者UID: actor.uid,
      建立者姓名: actor.name,
      建立時間: now,
      更新時間: now
    };
    appendTaskRow_(TASK_SHEETS.VAULT, record);
    writeAuditLog_(actor.name, actor.role, 'TASK_CREATE_VAULT', newId, `${title} (${accessMode}/${restrictType})`, 'OK');
    return { ok: true, id: newId, mode: 'created', item: formatVaultItemForClient_(record, actor, true) };
  });
}

function handleTaskVerifyVaultPassword_(payload, actor) {
  const itemId = String(payload.itemId || '').trim();
  const password = String(payload.password || '').trim();
  if (!itemId || !password) throw new Error('請輸入存取密碼');

  const item = readTaskObjects_(TASK_SHEETS.VAULT).find((r) => String(r['項目編號']) === itemId && r['狀態'] !== '已刪除');
  if (!item) throw new Error('找不到該文件館／相簿項目');
  if (String(item['權限模式'] || 'OPEN').toUpperCase() !== 'RESTRICTED') {
    return { ok: true, item: formatVaultItemForClient_(item, actor, true) };
  }
  const expectedHash = String(item['存取密碼雜湊'] || '').trim();
  if (!expectedHash) throw new Error('此項目未啟用密碼解鎖，請洽授權管理員');

  const actualHash = hashVaultPassword_(password, itemId);
  if (actualHash !== expectedHash) {
    writeAuditLog_(actor.name, actor.role, 'TASK_VERIFY_VAULT_PASSWORD', itemId, '密碼驗證失敗', 'DENIED');
    throw new Error('存取密碼錯誤，請重新確認');
  }
  writeAuditLog_(actor.name, actor.role, 'TASK_VERIFY_VAULT_PASSWORD', itemId, '密碼驗證解鎖成功', 'OK');
  return { ok: true, item: formatVaultItemForClient_(item, actor, true) };
}

function handleTaskDeleteVault_(payload, actor) {
  const itemId = String(payload.itemId || '').trim();
  if (!itemId) throw new Error('缺少刪除項目編號');

  return withScriptLock_(() => {
    const rows = readTaskObjects_(TASK_SHEETS.VAULT).filter((r) => r['狀態'] !== '已刪除');
    const item = rows.find((r) => String(r['項目編號']) === itemId);
    if (!item) throw new Error('找不到項目：' + itemId);
    if (!isVaultManager_(item, actor)) {
      throw new Error('開放項目禁止修改與刪除，僅管理員或建立者具刪除權限。');
    }

    const now = formatDateTime_(new Date());
    // 同步軟刪除底下的子項目（遞迴收集）
    const toDelete = new Set([itemId]);
    let grew = true;
    while (grew) {
      grew = false;
      rows.forEach((r) => {
        if (!toDelete.has(String(r['項目編號'])) && toDelete.has(String(r['父項目編號'] || ''))) {
          toDelete.add(String(r['項目編號']));
          grew = true;
        }
      });
    }
    toDelete.forEach((id) => {
      updateTaskRowByKey_(TASK_SHEETS.VAULT, '項目編號', id, { 狀態: '已刪除', 更新時間: now });
    });

    writeAuditLog_(actor.name, actor.role, 'TASK_DELETE_VAULT', itemId, `${item['項目名稱']}（含子項共 ${toDelete.size} 筆）`, 'OK');
    return { ok: true, id: itemId, deletedCount: toDelete.size };
  });
}

/* ==========================================================================
 * 10. 任務系統統一路由分派器（由 01_GAS_Core_Router_and_Schema.js 呼叫）
 * ========================================================================== */

function routeTaskActions_(action, payload, actor) {
  switch (action) {
    case 'TASK_INIT_DB':
      requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD']);
      return initTaskManagementDatabase();
    case 'TASK_GET_DASHBOARD':
      return handleTaskGetDashboard_(actor);
    case 'TASK_SAVE_PROJECT':
      return handleTaskSaveProject_(payload, actor);
    case 'TASK_SAVE_TASK':
      return handleTaskSaveTask_(payload, actor);
    case 'TASK_ADD_NODE_ASSET':
      return handleTaskAddNodeAsset_(payload, actor);
    case 'TASK_REMOVE_NODE_ASSET':
      return handleTaskRemoveNodeAsset_(payload, actor);
    case 'TASK_SAVE_TEMPLATE':
      return handleTaskSaveTemplate_(payload, actor);
    case 'TASK_SPAWN_FROM_TEMPLATE':
      return handleTaskSpawnFromTemplate_(payload, actor);
    case 'TASK_LIST_DISCUSSIONS':
      return handleTaskListDiscussions_(payload, actor);
    case 'TASK_ADD_COMMENT':
      return handleTaskAddComment_(payload, actor);
    case 'TASK_TOGGLE_DECISION':
      return handleTaskToggleDecision_(payload, actor);
    case 'TASK_ARCHIVE_ITEM':
      return handleTaskArchiveItem_(payload, actor);
    case 'TASK_DELETE_ITEM':
      return handleTaskDeleteItem_(payload, actor);
    case 'TASK_UNLOCK_ARCHIVE':
      return handleTaskUnlockArchive_(payload, actor);
    case 'TASK_LIST_VAULT':
      return handleTaskListVault_(actor);
    case 'TASK_SAVE_VAULT':
      return handleTaskSaveVault_(payload, actor);
    case 'TASK_VERIFY_VAULT_PASSWORD':
      return handleTaskVerifyVaultPassword_(payload, actor);
    case 'TASK_DELETE_VAULT':
      return handleTaskDeleteVault_(payload, actor);
    case 'TASK_LOG_BROADCAST':
      return handleTaskLogBroadcast_(payload, actor);
    case 'TASK_PUSH_GROUP_DIGEST':
      requireRole_(actor, ['ADM_MASTER', 'SEC_LEAD']);
      return pushLineGroupDigest_(actor, payload.title);
    case 'TASK_LIST_ROLES':
      return handleTaskListRoles_(actor);
    case 'TASK_SAVE_ROLE':
      return handleTaskSaveRole_(payload, actor);
    case 'TASK_LIST_AUDIT_LOGS':
      return handleTaskListAuditLogs_(actor);
    default:
      return null;
  }
}
