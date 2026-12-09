/**
 * ============================================================================
 * 台灣帕金森病友權益促進會 (TPDA) — 官網互動模組 & AI 每日自動排程引擎
 * 檔案：WebsiteAndAIScheduler.js
 * 對應前端：index.html（知識小學堂、練功房、揪團、服務台、支援本會與 AI 每日排程）
 * ============================================================================
 */

// ============================================================================
// 一、AI 每日自動排程引擎（每日 06:00 自動透過 Gemini API 產出當日所需內容）
// ============================================================================

/**
 * 每日排程主函式（由 Time-Driven Trigger 每日 06:00 自動執行）
 * 產出：
 * 1. 帕金森知識小學堂 4 大主題今日課程 + 病友/家屬雙向視角 + 隨堂測驗
 * 2. 活力打卡・練功房 4 大類別今日居家復健小課程
 */
function runDailyAiContentScheduler() {
  const today = todayIso_();
  const existingSchool = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_SCHOOL)
    .filter(r => fmtDateIso_(r["排程日期"]) === today);
  const existingRehab = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_REHAB)
    .filter(r => fmtDateIso_(r["排程日期"]) === today);

  if (existingSchool.length >= 4 && existingRehab.length >= 4) {
    return { ok: true, message: today + " 每日 AI 課程已存在，無須重複生成" };
  }

  const aiResult = generateDailyContentViaGemini_(today);
  if (!aiResult.ok) {
    Logger.log("AI 生成失敗：" + aiResult.message);
    return aiResult;
  }

  const db = getDb_();
  if (existingSchool.length < 4 && aiResult.schoolLessons) {
    const sh = db.getSheetByName(TPDA_CONFIG.SHEETS.AI_SCHOOL);
    aiResult.schoolLessons.forEach(item => {
      sh.appendRow([
        today,
        sanitizeCell_(item.themeCode),
        sanitizeCell_(item.themeLabel),
        sanitizeCell_(item.title),
        sanitizeCell_(item.subtitle),
        JSON.stringify(item.keyPoints || []),
        sanitizeCell_(item.patientVoice),
        sanitizeCell_(item.caregiverVoice),
        JSON.stringify(item.quiz || {}),
        "Gemini AI 自動排程",
        nowIso_()
      ]);
    });
  }

  if (existingRehab.length < 4 && aiResult.rehabCourses) {
    const sh = db.getSheetByName(TPDA_CONFIG.SHEETS.AI_REHAB);
    aiResult.rehabCourses.forEach(item => {
      sh.appendRow([
        today,
        sanitizeCell_(item.categoryCode),
        sanitizeCell_(item.categoryLabel),
        sanitizeCell_(item.duration || "建議 3 分鐘"),
        sanitizeCell_(item.title),
        sanitizeCell_(item.goal),
        JSON.stringify(item.steps || []),
        "Gemini AI 自動排程",
        nowIso_()
      ]);
    });
  }

  appendSyncLog_(
    "AI 每日內容排程引擎",
    "已完成 " + today + " 每日學堂與復健課程自動排程",
    "產出 4 堂知識小學堂課程、4 組居家復健練習"
  );

  return { ok: true, date: today, message: "已完成今日 AI 課程生成並寫入資料庫" };
}

/**
 * 呼叫 Gemini API 產出結構化 JSON 每日課程內容
 */
function generateDailyContentViaGemini_(dateStr) {
  const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
  if (!apiKey) {
    return { ok: false, message: "尚未在 ScriptProperties 設定 GEMINI_API_KEY" };
  }

  const model = PropertiesService.getScriptProperties().getProperty("GEMINI_MODEL") || TPDA_CONFIG.DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = [
    `你是「台灣帕金森病友權益促進會 (tpda.org.tw)」的暖心衛教與生活照護編輯。`,
    `請針對今日日期 ${dateStr}，使用繁體中文（台灣用語），為帕金森病友與家屬產出今日的每日課程與練習，語氣溫暖、具體、字句淺白易讀。`,
    `【重要合規規範】`,
    `1. 僅提供日常生活照護、溝通理解、安全預防與台灣社福權益資訊（如身心障礙證明、1966長照2.0、輔具補助、DBS健保給付），不得開立處方、不得建議自行調整藥量。`,
    `2. 需特別注意：在台灣，帕金森氏症目前不屬於健保「重大傷病卡」核發範圍，若談及補助請聚焦於身心障礙證明、長照2.0與輔具補助。`,
    `3. 請嚴格以純 JSON 格式輸出（不要加 Markdown 標記），格式如下：`,
    `{`,
    `  "schoolLessons": [`,
    `    {`,
    `      "themeCode": "mastery",`,
    `      "themeLabel": "症狀掌握與居家自理",`,
    `      "title": "...",`,
    `      "subtitle": "...",`,
    `      "keyPoints": ["重點1", "重點2", "重點3"],`,
    `      "patientVoice": "「...」",`,
    `      "caregiverVoice": "「...」",`,
    `      "quiz": { "question": "【隨堂小測驗】...", "options": ["A. ...", "B. ...", "C. ..."], "correctIndex": 0, "explanation": "..." }`,
    `    },`,
    `    { "themeCode": "comfort", "themeLabel": "減緩不適與日常安全", ... },`,
    `    { "themeCode": "empathy", "themeLabel": "病友與家屬互相理解", ... },`,
    `    { "themeCode": "welfare", "themeLabel": "權益與照護資源活用", ... }`,
    `  ],`,
    `  "rehabCourses": [`,
    `    { "categoryCode": "gait", "categoryLabel": "肢體伸展與步態", "duration": "建議 3 分鐘", "title": "...", "goal": "練習目的：...", "steps": ["步驟1", "步驟2", "步驟3"] },`,
    `    { "categoryCode": "voice", "categoryLabel": "發聲與吞嚥訓練", "duration": "建議 3 分鐘", "title": "...", "goal": "練習目的：...", "steps": ["步驟1", "步驟2", "步驟3"] },`,
    `    { "categoryCode": "finger", "categoryLabel": "手指靈活與腦力", "duration": "建議 3 分鐘", "title": "...", "goal": "練習目的：...", "steps": ["步驟1", "步驟2", "步驟3"] },`,
    `    { "categoryCode": "breath", "categoryLabel": "正念呼吸與好心情", "duration": "建議 3 分鐘", "title": "...", "goal": "練習目的：...", "steps": ["步驟1", "步驟2", "步驟3"] }`,
    `  ]`,
    `}`
  ].join("\n");

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
      responseMimeType: "application/json"
    }
  };

  try {
    const res = UrlFetchApp.fetch(endpoint, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      return { ok: false, message: "Gemini API 回應異常 (" + res.getResponseCode() + "): " + res.getContentText() };
    }
    const json = JSON.parse(res.getContentText());
    const text = json.candidates[0].content.parts[0].text;
    const parsed = JSON.parse(text);
    return {
      ok: true,
      schoolLessons: parsed.schoolLessons || [],
      rehabCourses: parsed.rehabCourses || []
    };
  } catch (e) {
    return { ok: false, message: "解析 Gemini 回應失敗：" + e.message };
  }
}

/**
 * 供前端讀取今日（或最新一天）AI 排程課程
 */
function handleGetDailyContent_(params) {
  const targetDate = (params && params.date) ? fmtDateIso_(params.date) : todayIso_();
  let schoolRows = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_SCHOOL);
  let rehabRows = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_REHAB);

  let todaySchool = schoolRows.filter(r => fmtDateIso_(r["排程日期"]) === targetDate);
  let todayRehab = rehabRows.filter(r => fmtDateIso_(r["排程日期"]) === targetDate);

  // 若今日尚未排程且已設定 GEMINI_API_KEY，即時補產一次
  if ((todaySchool.length === 0 || todayRehab.length === 0) &&
      PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY")) {
    runDailyAiContentScheduler();
    schoolRows = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_SCHOOL);
    rehabRows = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_REHAB);
    todaySchool = schoolRows.filter(r => fmtDateIso_(r["排程日期"]) === targetDate);
    todayRehab = rehabRows.filter(r => fmtDateIso_(r["排程日期"]) === targetDate);
  }

  // 若仍無今日資料，取最近一天的排程資料
  if (todaySchool.length === 0 && schoolRows.length > 0) {
    todaySchool = schoolRows.slice(-4);
  }
  if (todayRehab.length === 0 && rehabRows.length > 0) {
    todayRehab = rehabRows.slice(-4);
  }

  const schoolByTheme = { mastery: [], comfort: [], empathy: [], welfare: [] };
  todaySchool.forEach((r, idx) => {
    const code = String(r["主題代碼"] || "mastery");
    if (!schoolByTheme[code]) schoolByTheme[code] = [];
    schoolByTheme[code].push({
      id: "ai-" + code + "-" + idx,
      themeLabel: String(r["主題標籤"] || ""),
      title: String(r["課程標題"] || ""),
      subtitle: String(r["副標題"] || ""),
      keyPoints: safeJsonParse_(r["重點JSON"], []),
      patientVoice: String(r["病友心聲"] || ""),
      caregiverVoice: String(r["家屬體貼指南"] || ""),
      quiz: safeJsonParse_(r["測驗JSON"], {})
    });
  });

  const rehabByCat = { gait: [], voice: [], finger: [], breath: [] };
  todayRehab.forEach(r => {
    const code = String(r["類別代碼"] || "gait");
    if (!rehabByCat[code]) rehabByCat[code] = [];
    rehabByCat[code].push({
      categoryLabel: String(r["類別名稱"] || ""),
      duration: String(r["建議時長"] || "建議 3 分鐘"),
      title: String(r["課程標題"] || ""),
      goal: String(r["練習目的"] || ""),
      steps: safeJsonParse_(r["步驟JSON"], [])
    });
  });

  return {
    ok: true,
    date: targetDate,
    hasAiData: todaySchool.length > 0 || todayRehab.length > 0,
    schoolLessons: schoolByTheme,
    rehabCourses: rehabByCat
  };
}

function handleManualTriggerAiDaily_(body) {
  const auth = authenticateRequest_(body);
  if (!auth.ok) return auth;
  if (!auth.isFinAdmin && !auth.isVolCaptain) return { ok: false, message: "僅管理員可手動觸發 AI 排程" };
  return runDailyAiContentScheduler();
}

// ============================================================================
// 二、官網互動模組串接 (心聲牆、打氣牆、活力打卡、活力揪團、服務台、支援本會)
// ============================================================================

function handleSubmitVitalityCheckin_(body) {
  return withScriptLock_(() => {
    const id = "VIT-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.VITALITY_LOG).appendRow([
      id,
      todayIso_(),
      sanitizeCell_(body.nickname || body.memberNo || "匿名帕友"),
      sanitizeCell_(body.type || "每日運動打卡"),
      Number(body.points || 10),
      nowIso_()
    ]);
    return { ok: true, id: id, message: "已完成雲端打卡紀錄！" };
  });
}

function handleGetPublicWalls_() {
  const empathy = readSheetObjects_(TPDA_CONFIG.SHEETS.WALL_EMPATHY)
    .filter(r => String(r["狀態"] || "公開") === "公開")
    .slice(-30)
    .reverse()
    .map(r => ({
      id: String(r["編號"]),
      role: String(r["身分角色"]),
      nickname: String(r["暱稱"]),
      topic: String(r["主題"]),
      message: String(r["留言內容"]),
      empathyCount: Number(r["感同身受數"] || 0),
      hugCount: Number(r["溫暖擁抱數"] || 0),
      time: String(r["建立時間"] || "").slice(0, 16)
    }));

  const cheers = readSheetObjects_(TPDA_CONFIG.SHEETS.WALL_CHEER)
    .filter(r => String(r["狀態"] || "公開") === "公開")
    .slice(-30)
    .reverse()
    .map(r => ({
      id: String(r["編號"]),
      nickname: String(r["暱稱"]),
      courseName: String(r["練功項目"]),
      message: String(r["留言內容"]),
      clapCount: Number(r["拍手數"] || 0),
      muscleCount: Number(r["加油數"] || 0),
      heartCount: Number(r["愛心數"] || 0),
      time: String(r["建立時間"] || "").slice(0, 16)
    }));

  return { ok: true, empathyPosts: empathy, cheers: cheers };
}

function handleSubmitEmpathyPost_(body) {
  return withScriptLock_(() => {
    const id = "EMP-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.WALL_EMPATHY).appendRow([
      id,
      sanitizeCell_(body.role || "帕金森病友"),
      sanitizeCell_(body.nickname || "帕友夥伴"),
      sanitizeCell_(body.topic || "📖 今日學習心得分享"),
      sanitizeCell_(body.message || ""),
      1, 1, nowIso_(), "公開"
    ]);
    return { ok: true, id: id };
  });
}

function handleReactEmpathyPost_(body) {
  return withScriptLock_(() => {
    const id = String(body.id || "").trim();
    const type = String(body.type || "empathy");
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.WALL_EMPATHY);
    const target = rows.find(r => String(r["編號"]) === id);
    if (!target) return { ok: false };
    const col = type === "hug" ? 7 : 6;
    const curr = Number(type === "hug" ? target["溫暖擁抱數"] : target["感同身受數"]) || 0;
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.WALL_EMPATHY).getRange(target._rowIndex, col).setValue(curr + 1);
    return { ok: true };
  });
}

function handleSubmitCheer_(body) {
  return withScriptLock_(() => {
    const id = "CHR-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.WALL_CHEER).appendRow([
      id,
      sanitizeCell_(body.nickname || "帕友夥伴"),
      sanitizeCell_(body.courseName || "每日居家運動"),
      sanitizeCell_(body.message || ""),
      1, 1, 1, nowIso_(), "公開"
    ]);
    return { ok: true, id: id };
  });
}

function handleReactCheer_(body) {
  return withScriptLock_(() => {
    const id = String(body.id || "").trim();
    const type = String(body.type || "clap");
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.WALL_CHEER);
    const target = rows.find(r => String(r["編號"]) === id);
    if (!target) return { ok: false };
    const col = type === "muscle" ? 6 : (type === "heart" ? 7 : 5);
    const key = type === "muscle" ? "加油數" : (type === "heart" ? "愛心數" : "拍手數");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.WALL_CHEER)
      .getRange(target._rowIndex, col).setValue((Number(target[key]) || 0) + 1);
    return { ok: true };
  });
}

function handleGetPublicMeetups_() {
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.MEETUPS);
  const meetups = rows
    .filter(r => String(r["審核狀態"]) === "approved" || String(r["審核狀態"]) === "pending")
    .reverse()
    .map(r => ({
      id: String(r["揪團編號"]),
      status: String(r["審核狀態"]),
      hostType: String(r["發起身分"]),
      hostName: String(r["主揪名稱"]),
      category: String(r["類別"]),
      title: String(r["標題"]),
      date: String(r["日期時間"]),
      location: String(r["無障礙地點"]),
      quota: Number(r["名額上限"] || 12),
      joinedCount: Number(r["已報名人數"] || 1),
      desc: String(r["活動說明"]),
      poll: safeJsonParse_(r["投票JSON"], { question: "", options: [] })
    }));
  return { ok: true, meetups: meetups };
}

function handleCreateMeetup_(body) {
  return withScriptLock_(() => {
    const id = "MU-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.MEETUPS).appendRow([
      id,
      "pending",
      sanitizeCell_(body.hostType || "個人發起"),
      sanitizeCell_(body.hostName || ""),
      sanitizeCell_(body.category || "揪團活動"),
      sanitizeCell_(body.title || ""),
      sanitizeCell_(body.date || ""),
      sanitizeCell_(body.location || ""),
      Number(body.quota || 12),
      1,
      sanitizeCell_(body.desc || ""),
      JSON.stringify(body.poll || { question: "", options: [] }),
      nowIso_()
    ]);
    return { ok: true, id: id, message: "揪團申請已送出，等待管理員安全稽核" };
  });
}

function handleAuditMeetup_(body) {
  return withScriptLock_(() => {
    const id = String(body.id || "").trim();
    const approved = !!body.approved;
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.MEETUPS);
    const target = rows.find(r => String(r["揪團編號"]) === id);
    if (!target) return { ok: false, message: "找不到該揪團編號" };
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.MEETUPS)
      .getRange(target._rowIndex, 2).setValue(approved ? "approved" : "rejected");
    return { ok: true };
  });
}

function handleJoinMeetup_(body) {
  return withScriptLock_(() => {
    const id = String(body.id || "").trim();
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.MEETUPS);
    const target = rows.find(r => String(r["揪團編號"]) === id);
    if (!target) return { ok: false, message: "找不到揪團" };
    const curr = Number(target["已報名人數"] || 0);
    const quota = Number(target["名額上限"] || 12);
    if (curr >= quota) return { ok: false, message: "名額已滿" };
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.MEETUPS)
      .getRange(target._rowIndex, 10).setValue(curr + 1);
    return { ok: true, joinedCount: curr + 1 };
  });
}

function handleVoteMeetupPoll_(body) {
  return withScriptLock_(() => {
    const id = String(body.id || "").trim();
    const idx = Number(body.optionIndex);
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.MEETUPS);
    const target = rows.find(r => String(r["揪團編號"]) === id);
    if (!target) return { ok: false };
    const poll = safeJsonParse_(target["投票JSON"], null);
    if (!poll || !poll.options || !poll.options[idx]) return { ok: false };
    poll.options[idx].votes = (Number(poll.options[idx].votes) || 0) + 1;
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.MEETUPS)
      .getRange(target._rowIndex, 12).setValue(JSON.stringify(poll));
    return { ok: true, poll: poll };
  });
}

function handleSubmitServiceDesk_(body) {
  return withScriptLock_(() => {
    const caseNo = "TPDA-SRV-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "MMddHHmm");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.SERVICE_DESK).appendRow([
      caseNo,
      sanitizeCell_(body.type || "社福資源轉介"),
      sanitizeCell_(body.name || ""),
      sanitizeCell_(body.contact || ""),
      sanitizeCell_(body.desc || ""),
      "待聯繫處理",
      nowIso_()
    ]);
    return { ok: true, caseNo: caseNo };
  });
}

/**
 * 官網線上愛心捐款 -> 同步寫入 #F1_財務收入 + #A3_系統同步日誌
 */
function handleSubmitOnlineDonate_(body) {
  return withScriptLock_(() => {
    const amount = Number(body.amount || 0);
    if (!(amount >= 100)) return { ok: false, message: "捐款金額須大於或等於 100 元" };

    const rawName = String(body.name || "").trim();
    const purpose = String(body.purpose || "不指定（會務與權益倡議）").trim();
    const receiptType = String(body.receiptType || "電子收據（響應環保）").trim();
    const contact = String(body.contact || "").trim();
    const publicConsent = body.publicConsent !== false;

    const id = "INC-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    const receiptNo = nextReceiptNumber_();
    const maskedName = publicConsent ? maskName_(rawName) : "無名氏（依捐款人意願不公開）";

    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_INCOME).appendRow([
      id, "", "",
      sanitizeCell_(rawName),
      purpose.indexOf("不指定") >= 0 ? "4201" : "4202",
      purpose.indexOf("不指定") >= 0 ? "一般捐款" : "專案捐款",
      amount,
      todayIso_(),
      "官網線上捐款",
      "",
      sanitizeCell_(purpose + "｜聯絡：" + contact + "｜" + receiptType),
      "待確認",
      receiptNo,
      "捐款收據",
      todayIso_(),
      "", "",
      nowIso_(),
      publicConsent ? "是" : "否"
    ]);

    appendSyncLog_(
      "財務會計收據系統",
      `線上捐款入帳：${maskedName} NT$ ${amount.toLocaleString("zh-TW")}（收據 ${receiptNo}）`,
      `專案：${purpose} • 連號檢核通過並同步寫入徵信資料庫`
    );

    return { ok: true, receiptNo: receiptNo, maskedName: maskedName };
  });
}

/**
 * 官網線上入會 -> 同步寫入 #M1_會員名冊 + #F1_財務收入 + #A3_系統同步日誌
 */
function handleSubmitMemberJoin_(body) {
  return withScriptLock_(() => {
    const memType = String(body.memType || "個人會員").trim();
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const fee = memType.indexOf("團體") >= 0 ? 5000 : 1000;
    const memCode = "MEM-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmm");

    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.MEMBERS).appendRow([
      memCode, "", sanitizeCell_(name), sanitizeCell_(phone),
      "", "", "", sanitizeCell_(name), "", "", "", "",
      sanitizeCell_(memType.split("（")[0]), "MEMBER",
      "否", "否", "", 0, "台灣", "待理事會審核", nowIso_()
    ]);

    const incId = "INC-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_INCOME).appendRow([
      incId, memCode, "", sanitizeCell_(name), "4102", "常年會費",
      fee, todayIso_(), "官網入會應收", "", sanitizeCell_(memType),
      "待確認", "", "", "", "", "", nowIso_(), "否"
    ]);

    appendSyncLog_(
      "會務與財務會費系統",
      `入會申請初審：${maskName_(name)}（${memType.split("（")[0]}）`,
      `已建立財務會費對帳流水號 ${memCode} • 待理事會審核確認`
    );

    return { ok: true, memCode: memCode };
  });
}

/**
 * 官網報名守護志工 -> 同步寫入 #M1_會員名冊 + #A3_系統同步日誌
 */
function handleSubmitVolunteerJoin_(body) {
  return withScriptLock_(() => {
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const group = String(body.group || "活動現場與病友陪伴組").trim();
    const timeSlot = String(body.timeSlot || "彈性支援").trim();
    const volCode = "VOL-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmm");

    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.MEMBERS).appendRow([
      volCode, "", sanitizeCell_(name), sanitizeCell_(phone),
      "", "", "", sanitizeCell_(name), "", "", "", "",
      "好人幫志工", "VOLUNTEER",
      "否", "是", sanitizeCell_(group), 0, "台灣", "啟用", nowIso_()
    ]);

    appendSyncLog_(
      "志工管理與時數平台",
      `志工建檔：${maskName_(name)}（${group}）`,
      `志工編號 ${volCode} • 可服務時段：${timeSlot} • 已同步排班系統`
    );

    return { ok: true, volCode: volCode };
  });
}

function handleGetPublicDonations_() {
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_INCOME)
    .filter(r => String(r["收據字號"] || "") !== "")
    .slice(-30)
    .reverse()
    .map(r => {
      const consent = String(r["公開徵信"] || "是") === "是";
      return {
        receipt: String(r["收據字號"]),
        donor: consent ? maskName_(r["抬頭姓名"]) : "無名氏（依捐款人意願不公開）",
        amount: "NT$ " + Number(r["金額"] || 0).toLocaleString("zh-TW"),
        purpose: String(r["會計科目"] || "")
      };
    });
  return { ok: true, donations: rows };
}

function handleGetPublicSyncLogs_() {
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.SYNC_LOG)
    .slice(-20)
    .reverse()
    .map(r => ({
      id: String(r["流水號"]),
      targetSystem: String(r["目標系統"]),
      title: String(r["標題"]),
      detail: String(r["詳細說明"]),
      time: String(r["時間"] || "").slice(0, 16)
    }));
  return { ok: true, logs: rows };
}

function handleVerifyReceipt_(receiptNo) {
  const no = String(receiptNo || "").trim();
  if (!no) return { ok: false, message: "請提供收據字號" };
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_INCOME);
  const found = rows.find(r => String(r["收據字號"]) === no);
  if (!found) return { ok: false, message: "查無此收據字號" };
  return {
    ok: true,
    receiptNo: no,
    donor: maskName_(found["抬頭姓名"]),
    amount: Number(found["金額"] || 0),
    category: String(found["會計科目"] || ""),
    issueDate: fmtDateIso_(found["開立日期"])
  };
}

function safeJsonParse_(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch (e) {
    return fallback;
  }
}
