/**
 * ============================================================================
 * 台灣帕金森病友權益促進會 (TPDA) — 雙軌會員驗證與個人資料服務
 * 檔案：AuthAndMemberService.js
 * 支援：LINE LIFF Access Token 驗證 + 免 LINE「姓名＋手機號碼」驗證
 * ============================================================================
 */

const SESSION_CACHE_PREFIX = "TPDA_SESS_";
const SESSION_TTL_SEC = 60 * 60 * 8; // 8 小時

/**
 * 免 LINE 雙軌登入：姓名 + 手機號碼驗證
 */
function handleMemberLogin_(body) {
  const name = String(body.name || "").trim();
  const phone = normalizePhone_(body.phone);

  if (!name || !phone) {
    return { ok: false, message: "請輸入完整的會員姓名與手機號碼" };
  }

  const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS);
  const found = members.find(m =>
    String(m["姓名"] || "").trim() === name &&
    normalizePhone_(m["手機號碼"]) === phone &&
    String(m["狀態"] || "啟用") !== "停用"
  );

  if (!found) {
    return { ok: false, message: "查無相符的會員姓名與手機號碼，請確認是否已加入會員或聯繫秘書處" };
  }

  const token = Utilities.getUuid();
  const memberNo = String(found["會員編號"] || "");
  CacheService.getScriptCache().put(SESSION_CACHE_PREFIX + token, memberNo, SESSION_TTL_SEC);

  return {
    ok: true,
    sessionToken: token,
    message: "驗證成功！歡迎回來，" + name
  };
}

/**
 * 驗證目前請求的使用者身分（支援 accessToken 或 sessionToken）
 * 回傳 { ok, memberObj, isFinAdmin, isVolCaptain, message }
 */
function authenticateRequest_(body) {
  const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS);
  let matched = null;

  // 1. LINE LIFF Access Token 驗證
  if (body && body.accessToken) {
    const lineProfile = verifyLineAccessToken_(body.accessToken);
    if (!lineProfile.ok) {
      return { ok: false, message: lineProfile.message || "LINE 登入驗證已逾期，請重新登入" };
    }
    matched = members.find(m => String(m["LINE_UID"] || "").trim() === lineProfile.uid);
    if (!matched) {
      return {
        ok: false,
        message: "您的 LINE 帳號尚未綁定會員名冊，請先用「姓名＋手機號碼」登入或聯繫秘書處綁定"
      };
    }
  }
  // 2. 免 LINE Session Token 驗證
  else if (body && body.sessionToken) {
    const memberNo = CacheService.getScriptCache().get(SESSION_CACHE_PREFIX + String(body.sessionToken));
    if (!memberNo) {
      return { ok: false, message: "登入階段已逾時，請重新驗證會員身分" };
    }
    matched = members.find(m => String(m["會員編號"] || "").trim() === memberNo);
    if (!matched) {
      return { ok: false, message: "找不到對應的會員資料" };
    }
  } else {
    return { ok: false, message: "請先完成會員身分驗證" };
  }

  const me = mapMemberRowToDto_(matched);
  const role = String(me.role || "");
  const isFinAdmin = role === "ADM_MASTER" || role === "FIN_ADMIN";
  const isVolCaptain = role === "ADM_MASTER" || role === "VOL_CAPTAIN";

  return {
    ok: true,
    me: me,
    rowIndex: matched._rowIndex,
    isFinAdmin: isFinAdmin,
    isVolCaptain: isVolCaptain
  };
}

/**
 * 呼叫 LINE API 驗證 LIFF Access Token 並取得 userId
 */
function verifyLineAccessToken_(accessToken) {
  try {
    const verifyRes = UrlFetchApp.fetch(
      "https://api.line.me/oauth2/v2.1/verify?access_token=" + encodeURIComponent(accessToken),
      { muteHttpExceptions: true }
    );
    if (verifyRes.getResponseCode() !== 200) {
      return { ok: false, message: "LINE Token 無效或已過期" };
    }
    const verifyJson = JSON.parse(verifyRes.getContentText());
    const expectedChannelId = PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_ID");
    if (expectedChannelId && String(verifyJson.client_id) !== String(expectedChannelId)) {
      return { ok: false, message: "LINE Channel ID 不符" };
    }

    const profRes = UrlFetchApp.fetch("https://api.line.me/v2/profile", {
      headers: { Authorization: "Bearer " + accessToken },
      muteHttpExceptions: true
    });
    if (profRes.getResponseCode() !== 200) {
      return { ok: false, message: "無法取得 LINE 個人資料" };
    }
    const prof = JSON.parse(profRes.getContentText());
    return { ok: true, uid: prof.userId, displayName: prof.displayName };
  } catch (e) {
    return { ok: false, message: "LINE 驗證連線失敗：" + e.message };
  }
}

/**
 * 供 volunteer.html 使用的 authUser 端點
 */
function handleAuthUser_(body) {
  const auth = authenticateRequest_(body);
  if (!auth.ok) return auth;
  return {
    ok: true,
    user: auth.me,
    me: auth.me,
    isAdmin: auth.isFinAdmin || auth.isVolCaptain,
    isStaff: auth.isVolCaptain
  };
}

/**
 * 供 finance.html 使用的個人資料更新端點
 */
function handleUpdateMemberProfile_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;

    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    if (!name || !phone) {
      return { ok: false, message: "姓名與手機號碼為必填欄位" };
    }

    const db = getDb_();
    const sheet = db.getSheetByName(TPDA_CONFIG.SHEETS.MEMBERS);
    const rowIdx = auth.rowIndex;

    // 對應 #M1_會員名冊 欄位順序 (第3欄起為姓名..第12欄常用撥款帳號)
    const updates = [
      sanitizeCell_(name),                                    // C: 姓名
      sanitizeCell_(phone),                                   // D: 手機號碼
      sanitizeCell_(body.email || ""),                        // E: 電子信箱
      sanitizeCell_(body.address || ""),                      // F: 通訊地址
      sanitizeCell_(String(body.idNumber || "").toUpperCase()), // G: 身分證或統編
      sanitizeCell_(body.receiptTitle || ""),                 // H: 預設收據抬頭
      sanitizeCell_(body.emergencyContact || ""),             // I: 緊急聯絡人
      sanitizeCell_(body.emergencyPhone || ""),               // J: 緊急聯絡電話
      sanitizeCell_(body.defaultBank || ""),                  // K: 常用撥款銀行
      sanitizeCell_(body.defaultAccount || "")                // L: 常用撥款帳號
    ];

    sheet.getRange(rowIdx, 3, 1, updates.length).setValues([updates]);

    const updatedMe = Object.assign({}, auth.me, {
      name: name,
      phone: phone,
      email: body.email || "",
      address: body.address || "",
      idNumber: String(body.idNumber || "").toUpperCase(),
      receiptTitle: body.receiptTitle || "",
      emergencyContact: body.emergencyContact || "",
      emergencyPhone: body.emergencyPhone || "",
      defaultBank: body.defaultBank || "",
      defaultAccount: body.defaultAccount || ""
    });

    return {
      ok: true,
      message: "個人資料已成功更新至協會共用會員名冊！",
      me: updatedMe
    };
  });
}

function mapMemberRowToDto_(row) {
  return {
    memberNo: String(row["會員編號"] || ""),
    uid: String(row["LINE_UID"] || ""),
    name: String(row["姓名"] || ""),
    phone: String(row["手機號碼"] || ""),
    email: String(row["電子信箱"] || ""),
    address: String(row["通訊地址"] || ""),
    idNumber: String(row["身分證或統編"] || ""),
    receiptTitle: String(row["預設收據抬頭"] || ""),
    emergencyContact: String(row["緊急聯絡人"] || ""),
    emergencyPhone: String(row["緊急聯絡電話"] || ""),
    defaultBank: String(row["常用撥款銀行"] || ""),
    defaultAccount: String(row["常用撥款帳號"] || ""),
    group: String(row["組別身分"] || "一般會員"),
    role: String(row["系統角色"] || "MEMBER"),
    isFeeActive: String(row["有效會籍"] || "") === "是" || row["有效會籍"] === true,
    isVolunteer: String(row["是否志工"] || "") === "是" || row["是否志工"] === true,
    volGroup: String(row["志工組別"] || ""),
    hours: Number(row["累計志工時數"] || 0),
    region: String(row["地區"] || "台灣")
  };
}

function normalizePhone_(phone) {
  return String(phone || "").replace(/[\s\-()]/g, "").trim();
}
