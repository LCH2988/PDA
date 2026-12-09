/**
 * ============================================================================
 * 台灣帕金森病友權益促進會 (TPDA) — 財務管理系統後端模組
 * 檔案：FinanceService.js
 * 對應前端：finance.html
 * ============================================================================
 */

function handleFinanceInit_(body) {
  const auth = authenticateRequest_(body);
  if (!auth.ok) return auth;

  const me = auth.me;
  const isFinAdmin = auth.isFinAdmin;

  const incomes = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_INCOME).map(r => ({
    id: String(r["單號"] || ""),
    memberNo: String(r["會員編號"] || ""),
    uid: String(r["LINE_UID"] || ""),
    name: String(r["抬頭姓名"] || ""),
    accountCode: String(r["科目代碼"] || ""),
    category: String(r["會計科目"] || ""),
    amount: Number(r["金額"] || 0),
    payDate: fmtDateIso_(r["繳納日期"]),
    payMethod: String(r["繳款方式"] || ""),
    last5: String(r["帳號後五碼"] || ""),
    note: String(r["備註"] || ""),
    bankVerified: String(r["進帳狀態"] || "待確認"),
    receiptNo: String(r["收據字號"] || ""),
    receiptType: String(r["收據類型"] || ""),
    receiptDate: fmtDateIso_(r["開立日期"]),
    receiptPdfUrl: String(r["收據PDF連結"] || ""),
    reconciledDate: fmtDateIso_(r["對帳日期"]),
    createdAt: String(r["建立時間"] || "")
  })).reverse();

  const expenses = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_EXPENSE).map(r => ({
    id: String(r["單號"] || ""),
    memberNo: String(r["會員編號"] || ""),
    uid: String(r["LINE_UID"] || ""),
    name: String(r["請款人姓名"] || ""),
    title: String(r["支出事由"] || ""),
    accountCode: String(r["科目代碼"] || ""),
    category: String(r["會計科目"] || ""),
    amount: Number(r["金額"] || 0),
    expDate: fmtDateIso_(r["單據日期"]),
    payeeBank: String(r["撥款銀行"] || ""),
    payeeAccount: String(r["撥款帳號"] || ""),
    description: String(r["明細說明"] || ""),
    voucherFileUrl: String(r["憑證連結"] || ""),
    voucherFileName: String(r["憑證檔名"] || ""),
    status: String(r["審核狀態"] || "待審核"),
    reviewNote: String(r["審核備註"] || ""),
    applyFormNo: String(r["申請單號"] || ""),
    disburseVoucherNo: String(r["支出傳票號"] || ""),
    disbursedAt: String(r["撥款時間"] || ""),
    expensePdfUrl: String(r["支出單PDF連結"] || ""),
    reconciledDate: fmtDateIso_(r["對帳日期"]),
    createdAt: String(r["建立時間"] || "")
  })).reverse();

  const accounts = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_ACCOUNTS).map(r => ({
    code: String(r["科目代碼"] || ""),
    name: String(r["科目名稱"] || ""),
    type: String(r["大類"] || ""),
    parentGroup: String(r["父群組"] || ""),
    receiptKind: String(r["對應收據"] || ""),
    enabled: String(r["狀態"] || "啟用"),
    note: String(r["備註"] || "")
  }));

  const assets = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_ASSETS).map(r => ({
    assetNo: String(r["資產編號"] || ""),
    assetType: String(r["資產類別"] || ""),
    name: String(r["資產名稱"] || ""),
    accountOrLocation: String(r["存放地點或帳號"] || ""),
    acquireDate: fmtDateIso_(r["取得日期"]),
    cost: Number(r["原始成本"] || 0),
    currentValue: Number(r["目前現值"] || 0),
    custodian: String(r["保管人"] || ""),
    status: String(r["狀態"] || "正常使用"),
    note: String(r["備註"] || "")
  }));

  const budgets = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_BUDGETS).map(r => ({
    year: String(r["年度"] || ""),
    accountCode: String(r["科目代碼"] || ""),
    accountName: String(r["科目名稱"] || ""),
    accountType: String(r["大類"] || ""),
    budgetAmount: Number(r["預算金額"] || 0),
    note: String(r["備註"] || "")
  }));

  const reconciles = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_RECONCILE).map(r => ({
    id: String(r["對帳編號"] || ""),
    reconcileDate: fmtDateIso_(r["對帳日期"]),
    bankAccountName: String(r["銀行帳戶名稱"] || ""),
    statementBalance: Number(r["存摺實際餘額"] || 0),
    bookBalance: Number(r["帳載銀行餘額"] || 0),
    unverifiedIncome: Number(r["未確認收入"] || 0),
    unpaidExpense: Number(r["待撥款支出"] || 0),
    difference: Number(r["核對差額"] || 0),
    note: String(r["備註"] || "")
  })).reverse();

  const settingsMap = getSettingsMap_();

  const isOwned = rec =>
    (me.memberNo && rec.memberNo === me.memberNo) ||
    (me.uid && rec.uid === me.uid) ||
    (me.name && rec.name === me.name);

  const myIncomes = incomes.filter(isOwned);
  const myExpenses = expenses.filter(isOwned);
  const hasVerifiedFee = myIncomes.some(
    x => (x.category === "常年會費" || x.category === "入會費") && x.bankVerified === "已確認進帳"
  );

  return {
    ok: true,
    me: me,
    isFinAdmin: isFinAdmin,
    personalStatus: { isQualified: me.isFeeActive || hasVerifiedFee },
    allIncomes: isFinAdmin ? incomes : undefined,
    myIncomes: myIncomes,
    allExpenses: isFinAdmin ? expenses : undefined,
    myExpenses: myExpenses,
    accounts: accounts,
    assets: assets,
    budgets: budgets,
    reconciles: reconciles,
    openingBankBalance: Number(settingsMap.openingBankBalance || 0),
    openingCashBalance: Number(settingsMap.openingCashBalance || 0),
    bankAccountInfo: String(settingsMap.bankAccountInfo || "")
  };
}

function handleSubmitIncome_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;

    const amount = Number(body.amount || 0);
    if (!(amount > 0)) return { ok: false, message: "請輸入正確的繳納金額" };

    const me = auth.me;
    const id = "INC-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    const payerName = String(body.payerName || me.receiptTitle || me.name).trim();
    const targetMemberNo = String(body.targetMemberNo || me.memberNo).trim();

    const db = getDb_();
    const sheet = db.getSheetByName(TPDA_CONFIG.SHEETS.FIN_INCOME);
    sheet.appendRow([
      id,
      sanitizeCell_(targetMemberNo),
      sanitizeCell_(me.uid),
      sanitizeCell_(payerName),
      sanitizeCell_(body.accountCode || ""),
      sanitizeCell_(body.category || "常年會費"),
      amount,
      sanitizeCell_(fmtDateIso_(body.payDate) || todayIso_()),
      sanitizeCell_(body.payMethod || "銀行匯款／ATM轉帳"),
      sanitizeCell_(body.last5 || ""),
      sanitizeCell_(body.note || ""),
      "待確認",
      "", "", "", "", "",
      nowIso_(),
      "是"
    ]);

    return { ok: true, id: id, message: "已送出匯款回報（單號：" + id + "），待財務確認進帳後即可下載電子收據！" };
  });
}

function handleVerifyIncomeBank_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "僅財務管理員可執行進帳確認" };

    const id = String(body.id || "").trim();
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_INCOME);
    const target = rows.find(r => String(r["單號"]) === id);
    if (!target) return { ok: false, message: "找不到該筆收入單號" };

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_INCOME);
    sheet.getRange(target._rowIndex, 12).setValue("已確認進帳");

    return { ok: true, message: "已確認進帳！現在可預覽收據樣張並核發正式電子收據。" };
  });
}

function handleIssueElectronicReceipt_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "僅財務管理員可核發正式收據" };

    const id = String(body.id || "").trim();
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_INCOME);
    const target = rows.find(r => String(r["單號"]) === id);
    if (!target) return { ok: false, message: "找不到該筆收入單號" };
    if (String(target["收據字號"] || "")) {
      return { ok: true, receiptNo: String(target["收據字號"]), message: "此筆已開立過收據" };
    }

    const receiptNo = nextReceiptNumber_();
    const issueDate = todayIso_();
    const receiptType = String(body.receiptType || (String(target["會計科目"]).indexOf("捐款") >= 0 ? "捐款收據" : "一般收據"));

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_INCOME);
    sheet.getRange(target._rowIndex, 12, 1, 4).setValues([
      ["已確認進帳", receiptNo, sanitizeCell_(receiptType), issueDate]
    ]);

    appendSyncLog_(
      "財務會計收據系統",
      "核發正式電子收據：" + receiptNo,
      "抬頭：" + maskName_(target["抬頭姓名"]) + "｜金額 NT$ " + Number(target["金額"]).toLocaleString("zh-TW")
    );

    return {
      ok: true,
      receiptNo: receiptNo,
      message: "已開立正式電子收據（字號：" + receiptNo + "）！"
    };
  });
}

function handleSubmitExpense_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;

    const amount = Number(body.amount || 0);
    if (!(amount > 0)) return { ok: false, message: "請輸入正確的核銷金額" };
    if (!body.fileBase64) return { ok: false, message: "請附上支出憑證檔案" };

    const me = auth.me;
    const id = "EXP-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    const fileUrl = saveVoucherToDrive_(id, body.fileBase64, body.fileName || "voucher.jpg", body.mimeType || "image/jpeg");

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_EXPENSE);
    sheet.appendRow([
      id,
      sanitizeCell_(me.memberNo),
      sanitizeCell_(me.uid),
      sanitizeCell_(me.name),
      sanitizeCell_(body.title || ""),
      sanitizeCell_(body.accountCode || ""),
      sanitizeCell_(body.category || "活動業務費"),
      amount,
      sanitizeCell_(fmtDateIso_(body.expDate) || todayIso_()),
      sanitizeCell_(body.payeeBank || ""),
      sanitizeCell_(body.payeeAccount || ""),
      sanitizeCell_(body.description || ""),
      fileUrl,
      sanitizeCell_(body.fileName || ""),
      "待審核",
      "", "", "", "", "", "",
      nowIso_()
    ]);

    return { ok: true, id: id, message: "支出申請已送審（單號：" + id + "），待財務部審核。" };
  });
}

function handleReviewExpense_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "僅財務管理員可審核支出" };

    const id = String(body.id || "").trim();
    const decision = String(body.decision || "").trim();
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_EXPENSE);
    const target = rows.find(r => String(r["單號"]) === id);
    if (!target) return { ok: false, message: "找不到該筆支出申請" };

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_EXPENSE);
    if (decision === "approve") {
      const applyFormNo = "APPLY-" + id.replace("EXP-", "");
      sheet.getRange(target._rowIndex, 15, 1, 3).setValues([
        ["已核准待寄單據", "已核准，請列印支出憑證申請單簽名並寄回實體單據。", applyFormNo]
      ]);
      return { ok: true, message: "已核准！請通知申請人列印黏貼單並寄回實體憑證。" };
    } else {
      sheet.getRange(target._rowIndex, 15, 1, 2).setValues([
        ["已退回修正", "憑證或明細有誤，請補正後重新申請。"]
      ]);
      return { ok: true, message: "已退回該筆支出申請。" };
    }
  });
}

function handleConfirmDocAndDisburse_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "僅財務管理員可開立支出傳票" };

    const id = String(body.id || "").trim();
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_EXPENSE);
    const target = rows.find(r => String(r["單號"]) === id);
    if (!target) return { ok: false, message: "找不到該筆支出申請" };

    const voucherNo = "VCH-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    const disbursedAt = nowIso_();

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_EXPENSE);
    sheet.getRange(target._rowIndex, 15, 1, 5).setValues([[
      "已開立傳票撥款",
      "已收到實體單據並完成傳票開立撥款。",
      String(target["申請單號"] || ""),
      voucherNo,
      disbursedAt
    ]]);

    return { ok: true, voucherNo: voucherNo, message: "已開立正式支出傳票（" + voucherNo + "）！" };
  });
}

function handleSaveReconciliation_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "僅財務管理員可執行銀行對帳" };

    const recDate = fmtDateIso_(body.reconcileDate) || todayIso_();
    const recId = "REC-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    const db = getDb_();

    db.getSheetByName(TPDA_CONFIG.SHEETS.FIN_RECONCILE).appendRow([
      recId,
      recDate,
      sanitizeCell_(body.bankAccountName || "協會主要銀行存款專戶"),
      Number(body.statementBalance || 0),
      Number(body.bookBalance || 0),
      Number(body.unverifiedIncome || 0),
      Number(body.unpaidExpense || 0),
      Number(body.difference || 0),
      sanitizeCell_(body.note || ""),
      nowIso_()
    ]);

    // 標記已勾選對帳之收入與支出項目
    const incIds = body.reconciledIncomeIds || [];
    if (incIds.length) {
      const incSheet = db.getSheetByName(TPDA_CONFIG.SHEETS.FIN_INCOME);
      readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_INCOME).forEach(r => {
        if (incIds.indexOf(String(r["單號"])) >= 0) {
          incSheet.getRange(r._rowIndex, 17).setValue(recDate);
        }
      });
    }

    const expIds = body.reconciledExpenseIds || [];
    if (expIds.length) {
      const expSheet = db.getSheetByName(TPDA_CONFIG.SHEETS.FIN_EXPENSE);
      readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_EXPENSE).forEach(r => {
        if (expIds.indexOf(String(r["單號"])) >= 0) {
          expSheet.getRange(r._rowIndex, 21).setValue(recDate);
        }
      });
    }

    return { ok: true, id: recId, message: "銀行對帳紀錄已儲存（" + recId + "）" };
  });
}

function handleSaveFinanceBaseSettings_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "無權限" };

    setSettingValue_("openingBankBalance", String(Number(body.openingBankBalance || 0)));
    setSettingValue_("openingCashBalance", String(Number(body.openingCashBalance || 0)));
    setSettingValue_("bankAccountInfo", sanitizeCell_(body.bankAccountInfo || ""));

    return { ok: true, message: "期初餘額與銀行設定已更新" };
  });
}

function handleSaveAccount_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "無權限" };

    const code = String(body.code || "").trim();
    const name = String(body.name || "").trim();
    if (!code || !name) return { ok: false, message: "科目代碼與名稱為必填" };

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_ACCOUNTS);
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_ACCOUNTS);
    const existing = rows.find(r => String(r["科目代碼"]) === code);
    const rowVals = [
      sanitizeCell_(code),
      sanitizeCell_(name),
      sanitizeCell_(body.type || "收入"),
      sanitizeCell_(body.parentGroup || ""),
      sanitizeCell_(body.receiptKind || ""),
      sanitizeCell_(body.enabled || "啟用"),
      sanitizeCell_(body.note || "")
    ];

    if (existing) {
      sheet.getRange(existing._rowIndex, 1, 1, 7).setValues([rowVals]);
    } else {
      sheet.appendRow(rowVals);
    }
    return { ok: true, message: "會計科目已儲存" };
  });
}

function handleSaveBudget_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "無權限" };

    const year = String(body.year || "").trim();
    const code = String(body.accountCode || "").trim();
    const accs = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_ACCOUNTS);
    const acc = accs.find(a => String(a["科目代碼"]) === code) || {};

    const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_BUDGETS);
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_BUDGETS);
    const existing = rows.find(r => String(r["年度"]) === year && String(r["科目代碼"]) === code);
    const rowVals = [
      sanitizeCell_(year),
      sanitizeCell_(code),
      sanitizeCell_(acc["科目名稱"] || ""),
      sanitizeCell_(acc["大類"] || ""),
      Number(body.budgetAmount || 0),
      sanitizeCell_(body.note || "")
    ];

    if (existing) {
      sheet.getRange(existing._rowIndex, 1, 1, 6).setValues([rowVals]);
    } else {
      sheet.appendRow(rowVals);
    }
    return { ok: true, message: "年度預算已儲存" };
  });
}

function handleSaveAsset_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "無權限" };

    const assetNo = "AST-" + Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyyMMdd-HHmmss");
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_ASSETS).appendRow([
      assetNo,
      sanitizeCell_(body.assetType || ""),
      sanitizeCell_(body.name || ""),
      sanitizeCell_(body.accountOrLocation || ""),
      sanitizeCell_(fmtDateIso_(body.acquireDate) || todayIso_()),
      Number(body.cost || 0),
      Number(body.currentValue || 0),
      sanitizeCell_(body.custodian || ""),
      sanitizeCell_(body.status || "正常使用"),
      sanitizeCell_(body.note || "")
    ]);
    return { ok: true, message: "財產項目已新增（" + assetNo + "）" };
  });
}

function handleDeleteAsset_(body) {
  return withScriptLock_(() => {
    const auth = authenticateRequest_(body);
    if (!auth.ok) return auth;
    if (!auth.isFinAdmin) return { ok: false, message: "無權限" };

    const assetNo = String(body.assetNo || "").trim();
    const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_ASSETS);
    const target = rows.find(r => String(r["資產編號"]) === assetNo);
    if (!target) return { ok: false, message: "找不到該資產編號" };

    // 軟刪除：標記已報廢除帳（符合不任意物理刪列之稽核規範）
    getDb_().getSheetByName(TPDA_CONFIG.SHEETS.FIN_ASSETS)
      .getRange(target._rowIndex, 9).setValue("已報廢除帳");
    return { ok: true, message: "已將資產「" + assetNo + "」標記為已報廢除帳" };
  });
}

/**
 * 將 Base64 支出憑證儲存至 Google Drive
 */
function saveVoucherToDrive_(docId, base64Str, fileName, mimeType) {
  try {
    const folderId = PropertiesService.getScriptProperties().getProperty("DRIVE_VOUCHER_FOLDER_ID");
    const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
    const cleanBase64 = String(base64Str).replace(/^data:[^;]+;base64,/, "");
    const blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), mimeType, docId + "_" + fileName);
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (e) {
    // 若未授權 Drive，退回精簡資訊以免中斷送單
    return "";
  }
}

function nextReceiptNumber_() {
  const year = Utilities.formatDate(new Date(), TPDA_CONFIG.TZ, "yyyy");
  const key = "receiptSeq" + year;
  const map = getSettingsMap_();
  const nextSeq = (Number(map[key] || 812)) + 1;
  setSettingValue_(key, String(nextSeq));
  return `${TPDA_CONFIG.RECEIPT_PREFIX}-${year}-${String(nextSeq).padStart(4, "0")}`;
}

function getSettingsMap_() {
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.SETTINGS);
  const map = {};
  rows.forEach(r => {
    const k = String(r["設定鍵"] || "").trim();
    if (k) map[k] = r["設定值"];
  });
  return map;
}

function setSettingValue_(key, value) {
  const sheet = getDb_().getSheetByName(TPDA_CONFIG.SHEETS.SETTINGS);
  const rows = readSheetObjects_(TPDA_CONFIG.SHEETS.SETTINGS);
  const existing = rows.find(r => String(r["設定鍵"]) === key);
  if (existing) {
    sheet.getRange(existing._rowIndex, 2).setValue(value);
  } else {
    sheet.appendRow([key, value, "系統自動維護"]);
  }
}
