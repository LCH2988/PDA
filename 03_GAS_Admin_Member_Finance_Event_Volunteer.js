/**
 * ============================================================================
 * 03_GAS_Admin_Member_Finance_Event_Volunteer.gs
 * 台灣帕金森病友權益促進會 (TPDA) - 四大後台業務模組
 * ============================================================================
 * 模組清單：
 * 1. 儀表板總覽 (handleAdminGetDashboard_)
 * 2. 會員管理 (#M1_會員名冊)：列表、新增/編輯、軟刪除、活力積分累加
 * 3. 財務管理 (#F1_財務收入 / #F2_財務支出)：收支登錄、收據 PDF 存 Drive、公開摘要
 * 4. 活動管理 (#E1_活動總表 / #E2_活動報名與報到)：建立/審核、公開報名、現場 PIN 報到
 * 5. 志工管理 (#V1_志工名冊 / #V2_志工排班與時數)：志工名冊、排班指派、時數核銷自動加總
 * ============================================================================
 */

/* ==========================================================================
 * 0. 儀表板總覽與共用軟刪除
 * ========================================================================== */

function handleAdminGetDashboard_(actor) {
  const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS).filter((r) => r['狀態'] !== '已刪除');
  const finIn = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_IN).filter((r) => r['狀態'] !== '已刪除');
  const finOut = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_OUT).filter((r) => r['狀態'] !== '已刪除');
  const events = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENTS).filter((r) => r['審核狀態'] !== '已刪除');
  const volunteers = readSheetObjects_(TPDA_CONFIG.SHEETS.VOLUNTEERS).filter((r) => r['狀態'] !== '已刪除');
  const shifts = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_SHIFTS).filter((r) => r['狀態'] !== '已刪除');
  const qaLogs = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_QA_LOG);

  const totalIncome = finIn.reduce((acc, r) => acc + (Number(r['金額']) || 0), 0);
  const totalExpense = finOut.reduce((acc, r) => acc + (Number(r['金額']) || 0), 0);
  const totalVolHours = volunteers.reduce((acc, r) => acc + (Number(r['累計時數']) || 0), 0);

  return {
    ok: true,
    operator: actor,
    kpi: {
      memberCount: members.length,
      activeMemberCount: members.filter((m) => m['狀態'] === '正常').length,
      totalIncome: totalIncome,
      totalExpense: totalExpense,
      netBalance: totalIncome - totalExpense,
      eventCount: events.length,
      pendingEventCount: events.filter((e) => e['審核狀態'] === '待審核').length,
      volunteerCount: volunteers.length,
      totalVolunteerHours: totalVolHours,
      pendingShiftCount: shifts.filter((s) => s['核銷狀態'] === '待核銷').length,
      pendingQaCount: qaLogs.filter((q) => q['處理狀態'] === '待人工關懷').length
    }
  };
}

function handleAdminSoftDelete_(sheetName, keyCol, id, actor, actionName) {
  if (!id) throw new Error('缺少刪除目標編號');
  return withScriptLock_(() => {
    updateSheetRowByKey_(sheetName, keyCol, id, {
      狀態: '已刪除',
      更新時間: formatDateTime_(new Date())
    });
    writeAuditLog_(actor.name, actor.role, actionName, id, '軟刪除', 'OK');
    return { ok: true, id: id };
  });
}

/* ==========================================================================
 * 1. 會員管理模組 (#M1_會員名冊)
 * ========================================================================== */

function handleAdminListMembers_(payload) {
  const kw = String(payload.keyword || '').trim().toLowerCase();
  const status = String(payload.status || '').trim();
  let rows = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS).filter((r) => r['狀態'] !== '已刪除');
  if (status) rows = rows.filter((r) => r['狀態'] === status);
  if (kw) {
    rows = rows.filter((r) =>
      [r['會員編號'], r['姓名'], r['聯絡電話'], r['居住縣市'], r['會員類別'], r['身分別']]
        .some((v) => String(v || '').toLowerCase().includes(kw))
    );
  }
  return { ok: true, items: rows.reverse() };
}

function handleAdminSaveMember_(payload, actor) {
  const data = payload.data || {};
  const name = String(data['姓名'] || '').trim();
  if (!name) throw new Error('會員姓名為必填欄位');

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const existingId = String(data['會員編號'] || '').trim();
    if (existingId) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.MEMBERS, '會員編號', existingId, {
        姓名: name,
        身分證後四碼: data['身分證後四碼'] || '',
        聯絡電話: data['聯絡電話'] || '',
        電子郵件: data['電子郵件'] || '',
        居住縣市: data['居住縣市'] || '',
        會員類別: data['會員類別'] || '一般會員',
        身分別: data['身分別'] || '帕金森病友',
        入會日期: data['入會日期'] || formatDate_(new Date()),
        會費有效年度: data['會費有效年度'] || String(new Date().getFullYear()),
        LINE_UID: data['LINE_UID'] || '',
        LINE暱稱: data['LINE暱稱'] || '',
        活力總積分: Number(data['活力總積分']) || 0,
        連續打卡天數: Number(data['連續打卡天數']) || 0,
        狀態: data['狀態'] || '正常',
        備註: data['備註'] || '',
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'UPDATE_MEMBER', existingId, name, 'OK');
      return { ok: true, id: existingId, mode: 'updated' };
    } else {
      const newId = generateId_('MEM');
      appendSheetObject_(TPDA_CONFIG.SHEETS.MEMBERS, {
        會員編號: newId,
        姓名: name,
        身分證後四碼: data['身分證後四碼'] || '',
        聯絡電話: data['聯絡電話'] || '',
        電子郵件: data['電子郵件'] || '',
        居住縣市: data['居住縣市'] || '',
        會員類別: data['會員類別'] || '一般會員',
        身分別: data['身分別'] || '帕金森病友',
        入會日期: data['入會日期'] || formatDate_(new Date()),
        會費有效年度: data['會費有效年度'] || String(new Date().getFullYear()),
        LINE_UID: data['LINE_UID'] || '',
        LINE暱稱: data['LINE暱稱'] || '',
        活力總積分: Number(data['活力總積分']) || 0,
        連續打卡天數: Number(data['連續打卡天數']) || 0,
        狀態: data['狀態'] || '正常',
        備註: data['備註'] || '',
        建立時間: now,
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'CREATE_MEMBER', newId, name, 'OK');
      return { ok: true, id: newId, mode: 'created' };
    }
  });
}

function handlePublicAddPoints_(payload) {
  const delta = Math.min(Math.max(Number(payload.points) || 5, 1), 20);
  if (!payload.accessToken) {
    return { ok: true, synced: false, message: '未登入 LINE，積分已暫存於本機瀏覽器。' };
  }
  const user = verifyLineAccessToken_(payload.accessToken);
  if (!user) return { ok: false, error: 'LINE 憑證無效' };

  return withScriptLock_(() => {
    const members = readSheetObjects_(TPDA_CONFIG.SHEETS.MEMBERS);
    const target = members.find((m) => String(m['LINE_UID']) === String(user.lineUid) && m['狀態'] !== '已刪除');
    if (!target) {
      return { ok: true, synced: false, message: '尚未綁定會員名冊，積分暫存於本機。' };
    }
    const newPoints = (Number(target['活力總積分']) || 0) + delta;
    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.MEMBERS, '會員編號', target['會員編號'], {
      活力總積分: newPoints,
      更新時間: formatDateTime_(new Date())
    });
    return { ok: true, synced: true, totalPoints: newPoints };
  });
}

/* ==========================================================================
 * 2. 財務管理模組 (#F1_財務收入 / #F2_財務支出 / 電子收據 PDF)
 * ========================================================================== */

function handleAdminListFinance_(payload) {
  const incomes = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_IN).filter((r) => r['狀態'] !== '已刪除');
  const expenses = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_OUT).filter((r) => r['狀態'] !== '已刪除');
  const totalIn = incomes.reduce((s, r) => s + (Number(r['金額']) || 0), 0);
  const totalOut = expenses.reduce((s, r) => s + (Number(r['金額']) || 0), 0);

  return {
    ok: true,
    summary: { totalIncome: totalIn, totalExpense: totalOut, balance: totalIn - totalOut },
    incomes: incomes.reverse(),
    expenses: expenses.reverse()
  };
}

function handleGetPublicFinanceSummary_() {
  const incomes = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_IN).filter((r) => r['狀態'] !== '已刪除');
  const expenses = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_OUT).filter((r) => r['狀態'] !== '已刪除');
  return {
    ok: true,
    org: TPDA_CONFIG.ORG_NAME,
    loveCode: TPDA_CONFIG.LOVE_CODE,
    totalIncome: incomes.reduce((s, r) => s + (Number(r['金額']) || 0), 0),
    totalExpense: expenses.reduce((s, r) => s + (Number(r['金額']) || 0), 0),
    incomeCount: incomes.length,
    expenseCount: expenses.length,
    updatedAt: formatDateTime_(new Date())
  };
}

function handleAdminSaveIncome_(payload, actor) {
  const data = payload.data || {};
  const amount = Number(data['金額']);
  const payer = String(data['捐款或繳費人'] || '').trim();
  const payMethod = String(data['付款方式'] || '銀行匯款').trim();
  if (!payer) throw new Error('捐款或繳費人姓名為必填');
  if (!amount || amount <= 0) throw new Error('金額必須大於 0');
  if (!['銀行匯款', '現金'].includes(payMethod)) {
    throw new Error('依協會規定，付款方式僅限「銀行匯款」或「現金」');
  }

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const receiptNo = String(data['收據字號'] || '').trim();
    if (receiptNo) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.FIN_IN, '收據字號', receiptNo, {
        入帳日期: data['入帳日期'] || formatDate_(new Date()),
        科目類別: data['科目類別'] || '一般捐款',
        捐款或繳費人: payer,
        金額: amount,
        付款方式: payMethod,
        帳號後五碼: data['帳號後五碼'] || '',
        專案名稱: data['專案名稱'] || '常務會務運作',
        經手人: data['經手人'] || actor.name,
        備註: data['備註'] || '',
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'UPDATE_INCOME', receiptNo, `${payer} NT$${amount}`, 'OK');
      return { ok: true, receiptNo: receiptNo, mode: 'updated' };
    } else {
      const rocYear = new Date().getFullYear() - 1911;
      const existing = readSheetObjects_(TPDA_CONFIG.SHEETS.FIN_IN);
      const seq = String(existing.length + 1).padStart(4, '0');
      const newReceiptNo = `TPDA-${rocYear}-${seq}`;
      appendSheetObject_(TPDA_CONFIG.SHEETS.FIN_IN, {
        收據字號: newReceiptNo,
        入帳日期: data['入帳日期'] || formatDate_(new Date()),
        科目類別: data['科目類別'] || '一般捐款',
        捐款或繳費人: payer,
        金額: amount,
        付款方式: payMethod,
        帳號後五碼: data['帳號後五碼'] || '',
        專案名稱: data['專案名稱'] || '常務會務運作',
        收據PDF連結: '',
        經手人: data['經手人'] || actor.name,
        狀態: '正常',
        備註: data['備註'] || '',
        建立時間: now,
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'CREATE_INCOME', newReceiptNo, `${payer} NT$${amount}`, 'OK');
      return { ok: true, receiptNo: newReceiptNo, mode: 'created' };
    }
  });
}

function handleAdminSaveExpense_(payload, actor) {
  const data = payload.data || {};
  const amount = Number(data['金額']);
  const payee = String(data['受款人或廠商'] || '').trim();
  const payMethod = String(data['付款方式'] || '銀行匯款').trim();
  if (!payee) throw new Error('受款人或廠商為必填');
  if (!amount || amount <= 0) throw new Error('金額必須大於 0');
  if (!['銀行匯款', '現金'].includes(payMethod)) {
    throw new Error('付款方式僅限「銀行匯款」或「現金」');
  }

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const voucherNo = String(data['傳票編號'] || '').trim();
    if (voucherNo) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.FIN_OUT, '傳票編號', voucherNo, {
        支出日期: data['支出日期'] || formatDate_(new Date()),
        會計科目: data['會計科目'] || '業務費',
        受款人或廠商: payee,
        金額: amount,
        付款方式: payMethod,
        專案名稱: data['專案名稱'] || '常務會務運作',
        憑證說明: data['憑證說明'] || '',
        核准狀態: data['核准狀態'] || '待核准',
        經手人: data['經手人'] || actor.name,
        備註: data['備註'] || '',
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'UPDATE_EXPENSE', voucherNo, `${payee} NT$${amount}`, 'OK');
      return { ok: true, voucherNo: voucherNo, mode: 'updated' };
    } else {
      const newVoucherNo = generateId_('EXP');
      appendSheetObject_(TPDA_CONFIG.SHEETS.FIN_OUT, {
        傳票編號: newVoucherNo,
        支出日期: data['支出日期'] || formatDate_(new Date()),
        會計科目: data['會計科目'] || '業務費',
        受款人或廠商: payee,
        金額: amount,
        付款方式: payMethod,
        專案名稱: data['專案名稱'] || '常務會務運作',
        憑證說明: data['憑證說明'] || '',
        核准狀態: data['核准狀態'] || '待核准',
        經手人: data['經手人'] || actor.name,
        狀態: '正常',
        備註: data['備註'] || '',
        建立時間: now,
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'CREATE_EXPENSE', newVoucherNo, `${payee} NT$${amount}`, 'OK');
      return { ok: true, voucherNo: newVoucherNo, mode: 'created' };
    }
  });
}

/**
 * 接收前端產製的 A5 電子收據 PDF (Base64)，存檔至 Google Drive 並回寫連結至 #F1_財務收入
 */
function handleAdminUploadReceiptPdf_(payload, actor) {
  const receiptNo = String(payload.receiptNo || '').trim();
  const base64Data = String(payload.base64Pdf || '').replace(/^data:application\/pdf;base64,/, '');
  const fileName = String(payload.fileName || `TPDA電子收據_${receiptNo}.pdf`).trim();
  if (!receiptNo || !base64Data) throw new Error('缺少收據字號或 PDF 內容');

  const folderId = PropertiesService.getScriptProperties().getProperty('RECEIPT_FOLDER_ID');
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
  const blob = Utilities.newBlob(Utilities.base64Decode(base64Data), 'application/pdf', fileName);
  const file = folder.createFile(blob);
  const fileUrl = file.getUrl();

  return withScriptLock_(() => {
    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.FIN_IN, '收據字號', receiptNo, {
      收據PDF連結: fileUrl,
      更新時間: formatDateTime_(new Date())
    });
    writeAuditLog_(actor.name, actor.role, 'UPLOAD_RECEIPT_PDF', receiptNo, fileName, 'OK');
    return { ok: true, receiptNo: receiptNo, pdfUrl: fileUrl };
  });
}

function handleAdminDeleteFinance_(payload, actor) {
  const kind = payload.kind === 'expense' ? 'expense' : 'income';
  const sheet = kind === 'expense' ? TPDA_CONFIG.SHEETS.FIN_OUT : TPDA_CONFIG.SHEETS.FIN_IN;
  const key = kind === 'expense' ? '傳票編號' : '收據字號';
  return handleAdminSoftDelete_(sheet, key, payload.id, actor, 'DELETE_FINANCE_' + kind.toUpperCase());
}

/* ==========================================================================
 * 3. 活動管理模組 (#E1_活動總表 / #E2_活動報名與報到)
 * ========================================================================== */

function handleGetPublicEvents_() {
  const items = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENTS)
    .filter((e) => e['審核狀態'] === '已核准')
    .sort((a, b) => String(a['開始日期']).localeCompare(String(b['開始日期'])));
  return { ok: true, items: items };
}

function handleAdminListEvents_() {
  const items = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENTS).filter((e) => e['審核狀態'] !== '已刪除');
  return { ok: true, items: items.reverse() };
}

function handleAdminSaveEvent_(payload, actor) {
  const data = payload.data || {};
  const title = String(data['活動名稱'] || '').trim();
  if (!title) throw new Error('活動名稱為必填');

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const id = String(data['活動編號'] || '').trim();
    if (id) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.EVENTS, '活動編號', id, {
        活動名稱: title,
        活動類型: data['活動類型'] || '衛教講座',
        主辦或揪團人: data['主辦或揪團人'] || actor.name,
        開始日期: data['開始日期'] || formatDate_(new Date()),
        開始時間: data['開始時間'] || '09:00',
        結束時間: data['結束時間'] || '12:00',
        活動地點: data['活動地點'] || '',
        名額上限: Number(data['名額上限']) || 50,
        審核狀態: data['審核狀態'] || '已核准',
        活動說明: data['活動說明'] || '',
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'UPDATE_EVENT', id, title, 'OK');
      return { ok: true, id: id, mode: 'updated' };
    } else {
      const newId = generateId_('EVT');
      appendSheetObject_(TPDA_CONFIG.SHEETS.EVENTS, {
        活動編號: newId,
        活動名稱: title,
        活動類型: data['活動類型'] || '衛教講座',
        主辦或揪團人: data['主辦或揪團人'] || actor.name,
        開始日期: data['開始日期'] || formatDate_(new Date()),
        開始時間: data['開始時間'] || '09:00',
        結束時間: data['結束時間'] || '12:00',
        活動地點: data['活動地點'] || '',
        名額上限: Number(data['名額上限']) || 50,
        已報名人數: 0,
        已報到人數: 0,
        審核狀態: data['審核狀態'] || '已核准',
        活動說明: data['活動說明'] || '',
        建立時間: now,
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'CREATE_EVENT', newId, title, 'OK');
      return { ok: true, id: newId, mode: 'created' };
    }
  });
}

function handleAdminApproveEvent_(payload, actor) {
  const id = String(payload.id || '').trim();
  const status = String(payload.status || '已核准').trim();
  if (!id) throw new Error('缺少活動編號');
  return withScriptLock_(() => {
    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.EVENTS, '活動編號', id, {
      審核狀態: status,
      更新時間: formatDateTime_(new Date())
    });
    writeAuditLog_(actor.name, actor.role, 'APPROVE_EVENT', id, status, 'OK');
    return { ok: true, id: id, status: status };
  });
}

function handlePublicEventRegister_(payload) {
  const eventId = String(payload.eventId || '').trim();
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  if (!eventId || !name || !phone) throw new Error('請完整填寫活動、姓名與聯絡電話');

  return withScriptLock_(() => {
    const events = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENTS);
    const evt = events.find((e) => e['活動編號'] === eventId && e['審核狀態'] === '已核准');
    if (!evt) throw new Error('該活動尚未開放或不存在');

    const limit = Number(evt['名額上限']) || 0;
    const current = Number(evt['已報名人數']) || 0;
    if (limit > 0 && current >= limit) throw new Error('該活動名額已滿，請聯繫協會候補。');

    const regId = generateId_('REG');
    appendSheetObject_(TPDA_CONFIG.SHEETS.EVENT_REGS, {
      報名編號: regId,
      活動編號: eventId,
      活動名稱: evt['活動名稱'],
      報名者姓名: name,
      聯絡電話: phone,
      身分別: payload.role || '帕金森病友',
      飲食或無障礙需求: payload.needs || '',
      LINE_UID: '',
      報名狀態: '已報名',
      報到狀態: '未報到',
      報到時間: '',
      備註: payload.note || '',
      建立時間: formatDateTime_(new Date())
    });

    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.EVENTS, '活動編號', eventId, {
      已報名人數: current + 1,
      更新時間: formatDateTime_(new Date())
    });
    return { ok: true, regId: regId, eventName: evt['活動名稱'] };
  });
}

function handlePublicEventCheckin_(payload) {
  const pin = String(payload.pin || '').trim();
  const regId = String(payload.regId || '').trim();
  if (pin !== TPDA_CONFIG.CHECKIN_PIN) throw new Error('報到 PIN 碼錯誤');
  if (!regId) throw new Error('請輸入報名編號');

  return performCheckin_(regId, '現場PIN報到');
}

function handleAdminListEventRegs_(payload) {
  const eventId = String(payload.eventId || '').trim();
  let rows = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENT_REGS);
  if (eventId) rows = rows.filter((r) => r['活動編號'] === eventId);
  return { ok: true, items: rows.reverse() };
}

function handleAdminCheckinMember_(payload, actor) {
  const regId = String(payload.regId || '').trim();
  if (!regId) throw new Error('缺少報名編號');
  const res = performCheckin_(regId, actor.name);
  writeAuditLog_(actor.name, actor.role, 'EVENT_CHECKIN', regId, '完成報到', 'OK');
  return res;
}

function performCheckin_(regId, operatorName) {
  return withScriptLock_(() => {
    const regs = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENT_REGS);
    const target = regs.find((r) => r['報名編號'] === regId);
    if (!target) throw new Error('查無此報名編號：' + regId);
    if (target['報到狀態'] === '已報到') {
      return { ok: true, alreadyCheckedIn: true, regId: regId, message: '此報名者已完成報到。' };
    }

    const now = formatDateTime_(new Date());
    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.EVENT_REGS, '報名編號', regId, {
      報到狀態: '已報到',
      報到時間: now,
      備註: (target['備註'] ? target['備註'] + ' | ' : '') + '報到經手:' + operatorName
    });

    const events = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENTS);
    const evt = events.find((e) => e['活動編號'] === target['活動編號']);
    if (evt) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.EVENTS, '活動編號', evt['活動編號'], {
        已報到人數: (Number(evt['已報到人數']) || 0) + 1,
        更新時間: now
      });
    }
    return { ok: true, regId: regId, checkedInAt: now };
  });
}

/* ==========================================================================
 * 4. 志工管理模組 (#V1_志工名冊 / #V2_志工排班與時數)
 * ========================================================================== */

function handlePublicVolunteerApply_(payload) {
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  if (!name || !phone) throw new Error('請填寫志工姓名與聯絡電話');

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const newId = generateId_('VOL');
    appendSheetObject_(TPDA_CONFIG.SHEETS.VOLUNTEERS, {
      志工編號: newId,
      姓名: name,
      聯絡電話: phone,
      電子郵件: payload.email || '',
      服務組別: payload.group || '好人幫活動支援組',
      專長與證照: payload.skills || '',
      可服務時段: payload.availability || '假日優先',
      LINE_UID: '',
      累計時數: 0,
      狀態: '待面談',
      加入日期: formatDate_(new Date()),
      備註: payload.note || '官網線上報名',
      更新時間: now
    });
    return { ok: true, volunteerId: newId };
  });
}

function handleAdminListVolunteers_() {
  const items = readSheetObjects_(TPDA_CONFIG.SHEETS.VOLUNTEERS).filter((v) => v['狀態'] !== '已刪除');
  return { ok: true, items: items.reverse() };
}

function handleAdminSaveVolunteer_(payload, actor) {
  const data = payload.data || {};
  const name = String(data['姓名'] || '').trim();
  if (!name) throw new Error('志工姓名為必填');

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const id = String(data['志工編號'] || '').trim();
    if (id) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.VOLUNTEERS, '志工編號', id, {
        姓名: name,
        聯絡電話: data['聯絡電話'] || '',
        電子郵件: data['電子郵件'] || '',
        服務組別: data['服務組別'] || '好人幫活動支援組',
        專長與證照: data['專長與證照'] || '',
        可服務時段: data['可服務時段'] || '',
        LINE_UID: data['LINE_UID'] || '',
        狀態: data['狀態'] || '服勤中',
        備註: data['備註'] || '',
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'UPDATE_VOLUNTEER', id, name, 'OK');
      return { ok: true, id: id, mode: 'updated' };
    } else {
      const newId = generateId_('VOL');
      appendSheetObject_(TPDA_CONFIG.SHEETS.VOLUNTEERS, {
        志工編號: newId,
        姓名: name,
        聯絡電話: data['聯絡電話'] || '',
        電子郵件: data['電子郵件'] || '',
        服務組別: data['服務組別'] || '好人幫活動支援組',
        專長與證照: data['專長與證照'] || '',
        可服務時段: data['可服務時段'] || '',
        LINE_UID: data['LINE_UID'] || '',
        累計時數: Number(data['累計時數']) || 0,
        狀態: data['狀態'] || '服勤中',
        加入日期: data['加入日期'] || formatDate_(new Date()),
        備註: data['備註'] || '',
        更新時間: now
      });
      writeAuditLog_(actor.name, actor.role, 'CREATE_VOLUNTEER', newId, name, 'OK');
      return { ok: true, id: newId, mode: 'created' };
    }
  });
}

function handleAdminListShifts_() {
  const items = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_SHIFTS).filter((s) => s['狀態'] !== '已刪除');
  return { ok: true, items: items.reverse() };
}

function handleAdminSaveShift_(payload, actor) {
  const data = payload.data || {};
  const volId = String(data['志工編號'] || '').trim();
  const taskName = String(data['任務名稱'] || '').trim();
  if (!volId || !taskName) throw new Error('請選擇志工並填寫任務名稱');

  const now = formatDateTime_(new Date());
  return withScriptLock_(() => {
    const vol = readSheetObjects_(TPDA_CONFIG.SHEETS.VOLUNTEERS).find((v) => v['志工編號'] === volId);
    const volName = vol ? vol['姓名'] : (data['志工姓名'] || '');
    const shiftId = generateId_('SHF');
    appendSheetObject_(TPDA_CONFIG.SHEETS.VOL_SHIFTS, {
      排班編號: shiftId,
      活動編號: data['活動編號'] || '',
      任務名稱: taskName,
      服務日期: data['服務日期'] || formatDate_(new Date()),
      起訖時間: data['起訖時間'] || '08:30-12:30',
      志工編號: volId,
      志工姓名: volName,
      服務時數: Number(data['服務時數']) || 4,
      核銷狀態: '待核銷',
      核定人員: '',
      服務心得: data['服務心得'] || '',
      狀態: '正常',
      建立時間: now,
      更新時間: now
    });
    writeAuditLog_(actor.name, actor.role, 'CREATE_SHIFT', shiftId, `${volName} ${taskName}`, 'OK');
    return { ok: true, id: shiftId };
  });
}

/**
 * 核銷志工排班時數，並同步加總至 #V1_志工名冊 之「累計時數」
 */
function handleAdminApproveShift_(payload, actor) {
  const shiftId = String(payload.shiftId || '').trim();
  if (!shiftId) throw new Error('缺少排班編號');

  return withScriptLock_(() => {
    const shifts = readSheetObjects_(TPDA_CONFIG.SHEETS.VOL_SHIFTS);
    const target = shifts.find((s) => s['排班編號'] === shiftId);
    if (!target) throw new Error('查無此排班紀錄');
    if (target['核銷狀態'] === '已核銷') {
      return { ok: true, alreadyApproved: true, message: '該筆時數已核銷，未重複加總。' };
    }

    const hours = Number(target['服務時數']) || 0;
    const now = formatDateTime_(new Date());
    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.VOL_SHIFTS, '排班編號', shiftId, {
      核銷狀態: '已核銷',
      核定人員: actor.name,
      更新時間: now
    });

    const vols = readSheetObjects_(TPDA_CONFIG.SHEETS.VOLUNTEERS);
    const vol = vols.find((v) => v['志工編號'] === target['志工編號']);
    if (vol) {
      updateSheetRowByKey_(TPDA_CONFIG.SHEETS.VOLUNTEERS, '志工編號', vol['志工編號'], {
        累計時數: (Number(vol['累計時數']) || 0) + hours,
        更新時間: now
      });
    }

    writeAuditLog_(actor.name, actor.role, 'APPROVE_SHIFT', shiftId, `+${hours}小時`, 'OK');
    return { ok: true, shiftId: shiftId, addedHours: hours };
  });
}
