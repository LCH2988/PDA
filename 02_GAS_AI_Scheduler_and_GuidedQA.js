/**
 * ============================================================================
 * 02_GAS_AI_Scheduler_and_GuidedQA.gs
 * 台灣帕金森病友權益促進會 (TPDA) - AI 每日自動排程引擎與引導式即時問答
 * ============================================================================
 * 職責：
 * 1. 串接 Gemini API (gemini-2.5-flash)，透過 ScriptProperties 讀取 GEMINI_API_KEY
 * 2. 每日自動排程 (runDailyAiContentJob)：
 *    - 每日 06:00 自動產出「帕金森知識小學堂」四主題課程＋病友/家屬雙向心聲＋隨堂測驗
 *    - 每日 06:05 自動產出「活力打卡・練功房」四分類居家復健小課程
 * 3. 一鍵建立／重建 Google Apps Script 時間驅動觸發器 (setupDailyAiTriggers)
 * 4. 引導式服務即時問答 (handleAiGuidedQa_)：
 *    - 依角色（病友／家屬／志工）與引導主題動態注入協會即時活動與權益知識庫
 *    - 強制遵守醫療免責與正確權益事實（帕金森氏症不適用重大傷病卡，適用身障證明與長照 1966）
 *    - 自動記錄至 #Q1_AI問答紀錄，若偵測到高關懷／緊急／個案申請需求自動標記轉人工追蹤
 * ============================================================================
 */

const SCHOOL_THEMES = [
  { code: 'mastery', name: '症狀掌握與居家自理' },
  { code: 'comfort', name: '減緩不適與日常安全' },
  { code: 'empathy', name: '病友與家屬互相理解' },
  { code: 'welfare', name: '權益與照護資源活用' }
];

const REHAB_CATEGORIES = [
  { code: 'gait', name: '步態伸展' },
  { code: 'voice', name: '發聲吞嚥' },
  { code: 'finger', name: '手指腦力' },
  { code: 'breath', name: '正念呼吸' }
];

/* ==========================================================================
 * 1. Gemini API 呼叫核心封裝
 * ========================================================================== */

function callGeminiApi_(systemInstruction, userPrompt, expectJson) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error('尚未設定 GEMINI_API_KEY，請至 GAS「專案設定 → 指令碼屬性」填入。');
  }

  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    TPDA_CONFIG.GEMINI_MODEL +
    ':generateContent?key=' +
    encodeURIComponent(apiKey);

  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: {
      temperature: expectJson ? 0.5 : 0.4,
      maxOutputTokens: 2048
    }
  };
  if (expectJson) {
    body.generationConfig.responseMimeType = 'application/json';
  }

  const resp = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });

  const code = resp.getResponseCode();
  const text = resp.getContentText();
  if (code !== 200) {
    throw new Error('Gemini API 呼叫失敗 (HTTP ' + code + ')：' + text.slice(0, 300));
  }

  const parsed = JSON.parse(text);
  const candidate = parsed.candidates && parsed.candidates[0];
  const outText =
    candidate &&
    candidate.content &&
    candidate.content.parts &&
    candidate.content.parts[0] &&
    candidate.content.parts[0].text;

  if (!outText) throw new Error('Gemini API 未回傳有效內容。');
  return expectJson ? JSON.parse(outText) : outText.trim();
}

/* ==========================================================================
 * 2. AI 每日自動排程觸發器與內容生成
 * ========================================================================== */

/**
 * 一鍵建立每日 06:00 自動排程觸發器（可從編輯器或後台 API 觸發）
 */
function setupDailyAiTriggers(actor) {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach((t) => {
    if (t.getHandlerFunction() === 'runDailyAiContentJob') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('runDailyAiContentJob')
    .timeBased()
    .everyDays(1)
    .atHour(6)
    .nearMinute(0)
    .inTimezone(TPDA_CONFIG.TZ)
    .create();

  writeAuditLog_(
    actor ? actor.name : '系統管理員',
    actor ? actor.role : 'ADMIN',
    'AI_SETUP_TRIGGERS',
    'runDailyAiContentJob',
    '建立每日 06:00 AI 內容自動排程觸發器',
    'OK'
  );

  return { ok: true, message: '已成功啟用每日上午 06:00 (台灣時間) AI 自動排程。' };
}

/**
 * 每日排程主函式：為今日產出 4 堂小學堂課程 ＋ 4 組復健練功房課程
 * 若今日已產出則自動略過，避免重複消耗額度
 */
function runDailyAiContentJob(forceRegenerate) {
  const today = formatDate_(new Date());
  const existingSchool = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_SCHOOL).filter(
    (r) => r['排程日期'] === today && r['狀態'] !== '已刪除'
  );
  const existingRehab = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_REHAB).filter(
    (r) => r['排程日期'] === today && r['狀態'] !== '已刪除'
  );

  const summary = { date: today, schoolGenerated: 0, rehabGenerated: 0, errors: [] };

  // 1. 生成帕金森知識小學堂（4 主題）
  SCHOOL_THEMES.forEach((theme) => {
    const alreadyExists = existingSchool.some((r) => r['主題代碼'] === theme.code);
    if (alreadyExists && !forceRegenerate) return;
    try {
      const lesson = generateSingleSchoolLesson_(today, theme);
      withScriptLock_(() => {
        appendSheetObject_(TPDA_CONFIG.SHEETS.AI_SCHOOL, {
          課程編號: generateId_('SCH'),
          排程日期: today,
          主題代碼: theme.code,
          主題名稱: theme.name,
          課程標題: lesson.title,
          副標題: lesson.subtitle,
          重點內容JSON: JSON.stringify(lesson.keyPoints || []),
          病友心聲: lesson.patientVoice || '',
          家屬體貼指南: lesson.caregiverVoice || '',
          測驗題目: (lesson.quiz && lesson.quiz.question) || '',
          測驗選項JSON: JSON.stringify((lesson.quiz && lesson.quiz.options) || []),
          正確答案索引: (lesson.quiz && Number(lesson.quiz.answerIndex)) || 0,
          測驗解析: (lesson.quiz && lesson.quiz.explanation) || '',
          來源模型: TPDA_CONFIG.GEMINI_MODEL,
          狀態: '已發布',
          建立時間: formatDateTime_(new Date())
        });
      });
      summary.schoolGenerated++;
    } catch (err) {
      summary.errors.push('小學堂[' + theme.name + ']: ' + err.message);
    }
  });

  // 2. 生成活力打卡・復健練功房（4 分類）
  REHAB_CATEGORIES.forEach((cat) => {
    const alreadyExists = existingRehab.some((r) => r['分類代碼'] === cat.code);
    if (alreadyExists && !forceRegenerate) return;
    try {
      const course = generateSingleRehabCourse_(today, cat);
      withScriptLock_(() => {
        appendSheetObject_(TPDA_CONFIG.SHEETS.AI_REHAB, {
          練功編號: generateId_('RHB'),
          排程日期: today,
          分類代碼: cat.code,
          分類名稱: cat.name,
          課程標題: course.title,
          訓練目標: course.goal,
          動作步驟JSON: JSON.stringify(course.steps || []),
          安全提醒: course.safetyTip || '動作請放慢，如有頭暈或不適請立即停止並坐下休息。',
          建議秒數: Number(course.durationSec) || 60,
          來源模型: TPDA_CONFIG.GEMINI_MODEL,
          狀態: '已發布',
          建立時間: formatDateTime_(new Date())
        });
      });
      summary.rehabGenerated++;
    } catch (err) {
      summary.errors.push('練功房[' + cat.name + ']: ' + err.message);
    }
  });

  writeAuditLog_(
    'AI排程引擎',
    'SYSTEM',
    'AI_DAILY_JOB',
    today,
    `小學堂+${summary.schoolGenerated}, 練功房+${summary.rehabGenerated}, 錯誤:${summary.errors.length}`,
    summary.errors.length ? 'PARTIAL' : 'OK'
  );
  return summary;
}

function generateSingleSchoolLesson_(today, theme) {
  const sys = [
    '你是台灣帕金森病友權益促進會 (TPDA) 的專業衛教與長照編輯，使用溫暖、淺白、字句精簡的台灣繁體中文撰寫。',
    '嚴格規則：',
    '1. 絕不提供處方調藥建議，用藥調整一律提醒與神經內科主治醫師討論。',
    '2. 台灣法規事實：帕金森氏症「不符合」健保重大傷病卡資格，請引導申請「身心障礙證明」與「長照 2.0（專線 1966）」以及符合適應症之 DBS 健保給付。',
    '3. 輸出必須是合法 JSON，包含欄位：title, subtitle, keyPoints (3點陣列), patientVoice, caregiverVoice, quiz ({question, options (3個選項陣列), answerIndex (0-2), explanation})。'
  ].join('\n');

  const prompt = `請為日期 ${today} 撰寫一堂「${theme.name}」主題的每日暖心小學堂課程，對象為帕金森病友與其家屬，文字要適合長輩閱讀與語音朗讀。`;
  return callGeminiApi_(sys, prompt, true);
}

function generateSingleRehabCourse_(today, cat) {
  const sys = [
    '你是台灣帕金森病友權益促進會的居家復健動作指導編輯，使用台灣繁體中文。',
    '設計安全、可坐姿或扶穩椅背進行的 3 分鐘帕金森友善動作，避免高跌倒風險動作。',
    '輸出必須是合法 JSON，包含欄位：title, goal, steps (3至4個簡短步驟陣列), safetyTip, durationSec (數字，例如 60)。'
  ].join('\n');

  const prompt = `請為日期 ${today} 設計一組「${cat.name}」分類的每日 3 分鐘帕金森居家練功課程。`;
  return callGeminiApi_(sys, prompt, true);
}

/**
 * 提供前端官網讀取今日（或最新一日）AI 排程內容
 */
function handleGetDailyAiContent_(params) {
  const targetDate = params.date || formatDate_(new Date());
  const allSchool = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_SCHOOL).filter((r) => r['狀態'] === '已發布');
  const allRehab = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_REHAB).filter((r) => r['狀態'] === '已發布');

  let school = allSchool.filter((r) => r['排程日期'] === targetDate);
  if (school.length === 0 && allSchool.length > 0) {
    const latestDate = allSchool[allSchool.length - 1]['排程日期'];
    school = allSchool.filter((r) => r['排程日期'] === latestDate);
  }

  let rehab = allRehab.filter((r) => r['排程日期'] === targetDate);
  if (rehab.length === 0 && allRehab.length > 0) {
    const latestDate = allRehab[allRehab.length - 1]['排程日期'];
    rehab = allRehab.filter((r) => r['排程日期'] === latestDate);
  }

  return {
    ok: true,
    date: targetDate,
    schoolLessons: school.map((r) => ({
      id: r['課程編號'],
      date: r['排程日期'],
      themeCode: r['主題代碼'],
      themeName: r['主題名稱'],
      title: r['課程標題'],
      subtitle: r['副標題'],
      keyPoints: safeJsonParse_(r['重點內容JSON'], []),
      patientVoice: r['病友心聲'],
      caregiverVoice: r['家屬體貼指南'],
      quiz: {
        question: r['測驗題目'],
        options: safeJsonParse_(r['測驗選項JSON'], []),
        answerIndex: Number(r['正確答案索引']) || 0,
        explanation: r['測驗解析']
      }
    })),
    rehabCourses: rehab.map((r) => ({
      id: r['練功編號'],
      date: r['排程日期'],
      categoryCode: r['分類代碼'],
      categoryName: r['分類名稱'],
      title: r['課程標題'],
      goal: r['訓練目標'],
      steps: safeJsonParse_(r['動作步驟JSON'], []),
      safetyTip: r['安全提醒'],
      durationSec: Number(r['建議秒數']) || 60
    }))
  };
}

/* ==========================================================================
 * 3. 引導式服務即時問答 (Guided Service Real-Time Q&A)
 * ========================================================================== */

function handleAiGuidedQa_(payload) {
  const persona = String(payload.persona || '帕金森病友').trim();
  const category = String(payload.category || '一般諮詢').trim();
  const question = String(payload.question || '').trim();
  const history = Array.isArray(payload.history) ? payload.history.slice(-4) : [];

  if (!question) throw new Error('請輸入您想詢問的問題。');
  if (question.length > 800) throw new Error('提問內容請精簡於 800 字以內。');

  // 即時擷取協會已核准之近期活動，讓 AI 能精準引導報名
  const today = formatDate_(new Date());
  const upcomingEvents = readSheetObjects_(TPDA_CONFIG.SHEETS.EVENTS)
    .filter((e) => e['審核狀態'] === '已核准' && String(e['開始日期']) >= today)
    .slice(0, 6)
    .map((e) => `- ${e['開始日期']} ${e['開始時間']}《${e['活動名稱']}》地點：${e['活動地點']}（編號：${e['活動編號']}）`)
    .join('\n');

  const systemInstruction = [
    `你是「${TPDA_CONFIG.ORG_NAME} (TPDA)」的引導式 AI 暖心服務小幫手，標語為「慢，但不停。有夢就追，把握當下。」。`,
    `目前對象身分：${persona}；引導服務主題：${category}。`,
    '',
    '【協會核心事實與法規準則（務必遵守）】',
    '1. 帕金森氏症在台灣「不符合」健保重大傷病卡資格；請清楚說明並改為引導申請「身心障礙證明」（依神經與動作功能由醫師鑑定）、「長照 2.0 服務（直撥 1966）」以及符合適應症之「深腦部刺激術 (DBS) 健保給付」。',
    '2. 協會電子發票捐贈愛心碼為 8730（守護帕友）；官方 LINE 小幫手：https://line.me/R/ti/p/@192rbroc；官網：tpda.org.tw。',
    '3. 醫療安全界線：絕不診斷病情、絕不建議自行增減藥物劑量；任何涉及症狀惡化、跌倒外傷、嗆咳困難或藥物副作用，必須提醒回診諮詢神經內科主治醫師，並視緊急狀況撥打 119。',
    '4. 回覆風格：使用溫暖、同理、條理分明的台灣繁體中文，分段清楚、少用艱澀術語，並在結尾主動提供 2 至 3 個「下一步引導建議」。',
    '',
    '【協會近期已核准活動清單】',
    upcomingEvents || '（目前尚無已排定之公開活動，可引導關注官網最新公告或透過服務台許願開辦）',
    '',
    '請以合法 JSON 回覆，格式如下：',
    '{',
    '  "answer": "主要暖心回覆內容（可使用換行與條列）",',
    '  "nextSteps": ["下一步建議按鈕文字1", "下一步建議按鈕文字2", "下一步建議按鈕文字3"],',
    '  "hasMedicalDisclaimer": true/false,',
    '  "needsHumanFollowup": true/false,',
    '  "suggestedModule": "school|vitality|meetup|rights|volunteer|finance|none"',
    '}'
  ].join('\n');

  const historyText = history
    .map((h) => (h.role === 'user' ? '提問：' : '小幫手：') + String(h.text || '').slice(0, 200))
    .join('\n');

  const userPrompt = (historyText ? '【前文脈絡】\n' + historyText + '\n\n' : '') + '【本次提問】\n' + question;
  const aiResult = callGeminiApi_(systemInstruction, userPrompt, true);

  // 若偵測到關鍵敏感詞（跌倒、急診、申請補助困難、想找真人、捐款收據問題），強制標記轉人工追蹤
  const urgentPattern = /(急診|跌倒|流血|呼吸困難|嗆到|想不開|真人|專人|人工|收據|退費|入會)/;
  const needsHuman = Boolean(aiResult.needsHumanFollowup) || urgentPattern.test(question);

  let lineUid = '';
  if (payload.accessToken) {
    const u = verifyLineAccessToken_(payload.accessToken);
    if (u) lineUid = u.lineUid;
  }

  const logId = generateId_('QA');
  withScriptLock_(() => {
    appendSheetObject_(TPDA_CONFIG.SHEETS.AI_QA_LOG, {
      紀錄編號: logId,
      提問時間: formatDateTime_(new Date()),
      使用者身分: persona,
      引導分類: category,
      提問內容: question,
      AI回覆內容: aiResult.answer || '',
      是否含醫療免責: aiResult.hasMedicalDisclaimer ? '是' : '否',
      是否需人工追蹤: needsHuman ? '是' : '否',
      處理狀態: needsHuman ? '待人工關懷' : 'AI已回覆',
      LINE_UID: lineUid,
      工作人員回覆: ''
    });
  });

  return {
    ok: true,
    logId: logId,
    answer: aiResult.answer || '很抱歉，目前暫時無法取得回覆，請稍後再試。',
    nextSteps: Array.isArray(aiResult.nextSteps) ? aiResult.nextSteps.slice(0, 3) : [],
    hasMedicalDisclaimer: Boolean(aiResult.hasMedicalDisclaimer),
    needsHumanFollowup: needsHuman,
    suggestedModule: aiResult.suggestedModule || 'none'
  };
}

/* ==========================================================================
 * 4. 後台 AI 排程與問答管理 API
 * ========================================================================== */

function handleAdminAiStatus_() {
  const today = formatDate_(new Date());
  const triggers = ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'runDailyAiContentJob')
    .map((t) => ({ id: t.getUniqueId(), fn: t.getHandlerFunction(), type: String(t.getEventType()) }));

  const school = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_SCHOOL).filter((r) => r['狀態'] !== '已刪除');
  const rehab = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_REHAB).filter((r) => r['狀態'] !== '已刪除');
  const qaLogs = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_QA_LOG);

  return {
    ok: true,
    today: today,
    hasGeminiKey: Boolean(PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')),
    triggers: triggers,
    todaySchoolCount: school.filter((r) => r['排程日期'] === today).length,
    todayRehabCount: rehab.filter((r) => r['排程日期'] === today).length,
    totalSchoolCount: school.length,
    totalRehabCount: rehab.length,
    pendingHumanQaCount: qaLogs.filter((r) => r['處理狀態'] === '待人工關懷').length,
    totalQaCount: qaLogs.length
  };
}

function handleAdminRunDailyAiNow_(actor) {
  const result = runDailyAiContentJob(true);
  writeAuditLog_(actor.name, actor.role, 'ADMIN_AI_RUN_NOW', result.date, JSON.stringify(result), 'OK');
  return { ok: true, result: result };
}

function handleAdminListQaLogs_(payload) {
  const statusFilter = String(payload.status || '').trim();
  let rows = readSheetObjects_(TPDA_CONFIG.SHEETS.AI_QA_LOG).reverse();
  if (statusFilter) {
    rows = rows.filter((r) => r['處理狀態'] === statusFilter);
  }
  return { ok: true, items: rows.slice(0, 100) };
}

function handleAdminReplyQaLog_(payload, actor) {
  const id = String(payload.id || '').trim();
  const replyText = String(payload.staffReply || '').trim();
  const newStatus = String(payload.status || '已人工結案').trim();
  if (!id) throw new Error('缺少紀錄編號');

  return withScriptLock_(() => {
    updateSheetRowByKey_(TPDA_CONFIG.SHEETS.AI_QA_LOG, '紀錄編號', id, {
      工作人員回覆: replyText,
      處理狀態: newStatus
    });
    writeAuditLog_(actor.name, actor.role, 'ADMIN_REPLY_QA', id, newStatus, 'OK');
    return { ok: true, id: id, status: newStatus };
  });
}

function safeJsonParse_(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch (e) {
    return fallback;
  }
}
