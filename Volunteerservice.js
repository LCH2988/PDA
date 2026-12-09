/**
 * ============================================================================
 * 台灣帕金森病友權益促進會 (TPDA) — 好人幫志工隊系統後端模組
 * 檔案：VolunteerService.js
 * 對應前端：volunteer.html
 * ============================================================================
 */

function handlePublicEvents_() {
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_EVENTS);
  const events = rows.map(r => ({
    id: String(r["場次編號"] || ""),
    status: String(r["狀態"] || "開放報名"),
    title: String(r["活動標題"] || ""),
    date: fmtDateIso_(r["活動日期"]),
    time: String(r["活動時間"] || ""),
    location: String(r["地點"] || ""),
    quota: Number(r["名額上限"] || 40),
    currentCount: Number(r["目前人數"] || 0),
    description: String(r["說明"] || "")
  }));
  return { ok: true, events: events };
}

function handleVolunteerModuleData_(body) {
  const auth = authenticateRequest_(body);
  if (!auth.ok) return auth;

  const me = auth.me;
  const canLog = auth.isVolCaptain || auth.isFinAdmin;

  const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS);
  const hoursLogs = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_HOURS);

  // 統計每位志工累計時數
  const hoursMap = {};
  hoursLogs.forEach(h => {
    const no = String(h["志工編號"] || "").trim();
    if (no) hoursMap[no] = (hoursMap[no] || 0) + Number(h["服務時數"] || 0);
  });

  const volMembers = members.filter(m =>
    String(m["是否志工"] || "") === "是" ||
    String(m["組別身分"] || "").indexOf("志工") >= 0 ||
    String(m["系統角色"] || "") === "VOL_CAPTAIN"
  );

  const rosterRows = volMembers.map(m => {
    const no = String(m["會員編號"] || "");
    const totalH = hoursMap[no] !== undefined ? hoursMap[no] : Number(m["累計志工時數"] || 0);
    const phone = canLog ? String(m["手機號碼"] || "") : maskPhone_(m["手機號碼"]);
    return [
      String(m["姓名"] || ""),
      no,
      String(m["志工組別"] || m["組別身分"] || "好人幫志工"),
      totalH,
      phone,
      String(m["地區"] || "台灣")
    ];
  });

  const memberOptions = volMembers.map(m => ({
    no: String(m["會員編號"] || ""),
    name: String(m["姓名"] || "")
  }));

  const myTotalHours = hoursMap[me.memberNo] !== undefined ? hoursMap[me.memberNo] : Number(me.hours || 0);

  return {
    ok: true,
    columns: ["姓名", "志工編號", "組別", "累計時數", "聯絡電話", "地區"],
    rows: rosterRows,
    members: memberOptions,
    canLog: canLog,
    myTotalHours: myTotalHours
  };
}

function handleClaimVolunteerShift_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;

    const shiftId = String(body.shiftId || "").trim();
    if (!shiftId) return { ok: false, message: "缺少執勤場次編號" };

    const me = auth.me;
    const db = getDb_();
    const events = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_EVENTS);
    const ev = events.find(e => String(e["場次編號"]) === shiftId);
    if (!ev) return { ok: false, message: "找不到該執勤場次" };

    const shifts = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_SHIFTS);
    const already = shifts.find(s =>
      String(s["場次編號"]) === shiftId &&
      String(s["會員編號"]) === me.memberNo &&
      String(s["狀態"]) !== "已取消"
    );
    if (already) return { ok: false, message: "您已登記過「" + ev["活動標題"] + "」囉！" };

    const quota = Number(ev["名額上限"] || 40);
    const curr = Number(ev["目前人數"] || 0);
    if (curr >= quota) return { ok: false, message: "本場次名額已滿，謝謝您的熱心！" };

    const regId = "SHF-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    db.getSheetByName(TPDA_CONFIG.SHEETS.VOL_SHIFTS).appendRow([
      regId,
      shiftId,
      sanitizeCell_(me.memberNo),
      sanitizeCell_(me.name),
      sanitizeCell_(me.phone),
      nowIso_(),
      "已登記"
    ]);

    db.getSheetByName(TPDA_CONFIG.SHEETS.VOL_EVENTS)
      .getRange(ev._rowIndex, 8).setValue(curr + 1);

    return { ok: true, message: "已完成「" + ev["活動標題"] + "」志工執勤登記！" };
  });
}

function handleAddHours_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isVolCaptain && !auth.isFinAdmin) {
      return { ok: false, message: "僅志工隊長或總管家可登錄服務時數" };
    }

    const memberNo = String(body.memberNo || "").trim();
    const hours = Number(body.hours || 0);
    const date = fmtDateIso_(body.date) || todayIso_();
    const note = String(body.note || "").trim();

    if (!memberNo || !(hours > 0)) {
      return { ok: false, message: "請選擇志工並填寫正確的服務時數" };
    }

    const db = getDb_();
    const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS);
    const vol = members.find(m => String(m["會員編號"]) === memberNo);
    const volName = vol ? String(vol["姓名"]) : memberNo;

    const logId = "HRS-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    db.getSheetByName(TPDA_CONFIG.SHEETS.VOL_HOURS).appendRow([
      logId,
      date,
      sanitizeCell_(memberNo),
      sanitizeCell_(volName),
      hours,
      sanitizeCell_(note),
      sanitizeCell_(auth.me.name),
      nowIso_()
    ]);

    // 同步累計至會員名冊的累計志工時數欄位
    if (vol) {
      const prev = Number(vol["累計志工時數"] || 0);
      db.getSheetByName(TPDA_CONFIG.SHEETS.MEMBERS)
        .getRange(vol._rowIndex, 18).setValue(prev + hours);
    }

    return { ok: true, message: "已成功為「" + volName + "」登錄 " + hours + " 小時服務時數！" };
  });
}

function handleExportMonthly_(body) {
  const auth = authenticateRequest_(body);
  if (!auth.ok) return auth;
  if (!auth.isVolCaptain && !auth.isFinAdmin) {
    return { ok: false, message: "無權限查詢月報明細" };
  }

  const month = String(body.month || "").trim(); // YYYY-MM
  const logs = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_HOURS);
  const filtered = logs.filter(r => fmtDateIso_(r["服務日期"]).indexOf(month) === 0);

  const rows = filtered.map(r => [
    fmtDateIso_(r["服務日期"]),
    String(r["志工編號"] || ""),
    String(r["志工姓名"] || ""),
    Number(r["服務時數"] || 0),
    String(r["服務內容說明"] || "")
  ]);

  return { ok: true, rows: rows };
}
