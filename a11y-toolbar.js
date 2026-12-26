/**
 * ============================================================================
 * 台灣帕金森病友權益促進會（tpda.org.tw）
 * 檔案名稱：a11y-toolbar.js
 * 功能說明：
 *   1. 全站共用無障礙工具列（標準／大／特大字體、黑黃高對比、Web Speech API 語音朗讀）
 *      設定值存入 localStorage 跨頁保留
 *   2. 集中管理六大核心導覽連結（100% 流動排版，嚴禁固定式導覽列）
 *   3. 集中提供前端 XSS sanitizeMessage、真實 Code 39 條碼產生器、
 *      一鍵複製、防重複點擊鎖定（withButtonLock）、GAS API 容錯呼叫與維護模式平滑切換
 * ============================================================================
 */
(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    FONT_SIZE: 'tpda_a11y_font_size',
    HIGH_CONTRAST: 'tpda_a11y_high_contrast',
    API_URL_OVERRIDE: 'tpda_api_url_override'
  };

  /**
   * 全站固定常數與 API 設定
   * 部署 GAS Web App 後，請將 DEFAULT_API_URL 替換為正式 /exec 網址
   */
  const SITE_CONFIG = {
    ORG_NAME: '台灣帕金森病友權益促進會',
    DOMAIN: 'https://tpda.org.tw',
    LOVE_CODE: '8730',
    DONATION_ACCOUNT: '第一銀行三重埔分行 (007) 211-1015-0402',
    LIFF_ID: '2009456572-EflpADae',
    DEFAULT_API_URL:
      (typeof global.TPDA_GAS_API_URL === 'string' && global.TPDA_GAS_API_URL) ||
      (global.CONFIG && global.CONFIG.API_URL) ||
      'https://script.google.com/macros/s/AKfycbwl5Jl-j8IfO2yqLuBDf-q5S206yrmmjzsTtien65v3MpWNNGLcgALkQQeiEob9MspvpQ/exec'
  };

  /**
   * 六大核心導覽入口（全站集中維護）
   */
  const NAV_ITEMS = [
    { id: 'home', label: '首頁總覽', icon: '🏠', href: 'index.html' },
    { id: 'education', label: '衛教與科研', icon: '📚', href: 'education.html' },
    { id: 'huizi', label: '惠子的慢活微光', icon: '✨', href: 'education.html#huizi' },
    { id: 'forum', label: '病友互助論壇', icon: '💬', href: 'forum.html' },
    { id: 'events', label: '揪團活動報名', icon: '📅', href: 'events.html' },
    { id: 'support', label: '支持與參與', icon: '❤️', href: 'support.html' }
  ];

  /**
   * 真實 Code 39 條碼字元編碼表（n = 窄條 1 單位，w = 寬條 3 單位，共 9 元素：黑自起始交替）
   */
  const CODE39_MAP = {
    '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
    '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
    '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
    'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
    'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
    'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
    'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
    'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
    'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
    '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn'
  };

  /* ==========================================================================
   * 安全性與通用工具
   * ========================================================================== */

  /**
   * 嚴格 XSS 跳脫處理（與後端 GAS sanitizeMessage 雙重防護）
   * @param {*} input
   * @return {string}
   */
  function sanitizeMessage(input) {
    if (input === null || input === undefined) {
      return '';
    }
    return String(input)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;')
      .replace(/\//g, '&#x2F;');
  }

  /**
   * 還原後端已跳脫之純文字以供文字節點安全呈現（搭配 textContent 或再次 escape）
   * @param {string} str
   * @return {string}
   */
  function decodeSafeText(str) {
    if (!str) return '';
    return String(str)
      .replace(/&#x2F;/g, '/')
      .replace(/&#x27;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
  }

  /**
   * 驗證網址僅允許 http(s) 協定，避免 javascript: XSS
   * @param {string} url
   * @return {string}
   */
  function safeUrl(url) {
    const clean = String(url || '').trim();
    if (/^https?:\/\//i.test(clean)) {
      return clean;
    }
    return '';
  }

  /**
   * 取得目前設定之 GAS API 網址
   * @return {string}
   */
  function getApiUrl() {
    try {
      const override = localStorage.getItem(STORAGE_KEYS.API_URL_OVERRIDE);
      if (override && /^https:\/\/script\.google\.com\//.test(override)) {
        return override;
      }
    } catch (err) {
      // 忽略私密瀏覽限制
    }
    return SITE_CONFIG.DEFAULT_API_URL;
  }

  /**
   * 顯示大字體無障礙 Toast 提示
   * @param {string} message
   */
  let toastTimer = null;
  function showToast(message) {
    let el = document.getElementById('tpda-global-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tpda-global-toast';
      el.className = 'tpda-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 3400);
  }

  /**
   * 一鍵複製文字（相容現代瀏覽器與舊版裝置）
   * @param {string} text
   * @param {string=} successMessage
   */
  async function copyText(text, successMessage) {
    const value = String(text || '');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(successMessage || '已複製到剪貼簿：' + value);
      return true;
    } catch (err) {
      showToast('複製失敗，請長按文字手動複製：' + value);
      return false;
    }
  }

  /**
   * 防重複點擊鎖定包裝器（Loading 狀態管理）
   * @param {HTMLButtonElement|null} buttonEl
   * @param {Function} asyncFn
   * @param {string=} loadingLabel
   */
  async function withButtonLock(buttonEl, asyncFn, loadingLabel) {
    if (buttonEl && buttonEl.disabled) {
      return;
    }
    const originalHtml = buttonEl ? buttonEl.innerHTML : '';
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.setAttribute('aria-busy', 'true');
      buttonEl.textContent = loadingLabel || '處理中，請稍候…';
    }
    try {
      return await asyncFn();
    } finally {
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.removeAttribute('aria-busy');
        buttonEl.innerHTML = originalHtml;
      }
    }
  }

  /**
   * 產生真實可掃描 Code 39 條碼 SVG 字串（例：8730 -> *8730*）
   * @param {string} rawCode
   * @return {string}
   */
  function renderCode39Svg(rawCode) {
    const clean = String(rawCode || SITE_CONFIG.LOVE_CODE).toUpperCase().replace(/[^0-9A-Z\-. ]/g, '');
    const encoded = '*' + clean + '*';
    const narrow = 3;
    const wide = 9;
    const gap = 3;
    const height = 74;
    const quietZone = 18;

    let x = quietZone;
    const bars = [];

    for (let i = 0; i < encoded.length; i++) {
      const pattern = CODE39_MAP[encoded.charAt(i)];
      if (!pattern) continue;
      for (let j = 0; j < pattern.length; j++) {
        const w = pattern.charAt(j) === 'w' ? wide : narrow;
        if (j % 2 === 0) {
          bars.push('<rect x="' + x + '" y="4" width="' + w + '" height="' + height + '" fill="#000000" />');
        }
        x += w;
      }
      x += gap;
    }
    const totalWidth = x + quietZone;

    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + totalWidth + ' ' + (height + 8) + '" ' +
      'width="' + Math.min(totalWidth, 340) + '" height="82" role="img" ' +
      'aria-label="電子發票愛心碼 ' + sanitizeMessage(clean) + ' Code 39 真實條碼">' +
      '<rect x="0" y="0" width="' + totalWidth + '" height="' + (height + 8) + '" fill="#FFFFFF" />' +
      bars.join('') +
      '</svg>'
    );
  }

  /* ==========================================================================
   * 無障礙偏好設定：字體縮放、黑黃高對比、Web Speech API 語音朗讀
   * ========================================================================== */

  function applyFontSize(size) {
    const valid = ['normal', 'large', 'xlarge'];
    const target = valid.indexOf(size) !== -1 ? size : 'normal';
    document.documentElement.setAttribute('data-font-size', target);
    try {
      localStorage.setItem(STORAGE_KEYS.FONT_SIZE, target);
    } catch (err) {
      // 忽略
    }
    const btns = document.querySelectorAll('[data-a11y-font]');
    btns.forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-a11y-font') === target ? 'true' : 'false');
    });
  }

  function applyHighContrast(enabled) {
    const isOn = Boolean(enabled);
    document.documentElement.classList.toggle('high-contrast', isOn);
    try {
      localStorage.setItem(STORAGE_KEYS.HIGH_CONTRAST, isOn ? 'true' : 'false');
    } catch (err) {
      // 忽略
    }
    const toggleBtn = document.getElementById('a11y-contrast-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      toggleBtn.textContent = isOn ? '☀️ 恢復一般配色' : '🌓 黑黃高對比';
    }
  }

  /**
   * Web Speech API 語音朗讀（繁體中文高齡清晰語速）
   * @param {string} text
   */
  function speakText(text) {
    if (!('speechSynthesis' in global)) {
      showToast('您目前的瀏覽器不支援語音朗讀功能。');
      return false;
    }
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) {
      showToast('找不到可供朗讀的文字內容。');
      return false;
    }

    global.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = 'zh-TW';
    utterance.rate = 0.88;
    utterance.pitch = 1.0;

    const voices = global.speechSynthesis.getVoices ? global.speechSynthesis.getVoices() : [];
    const zhTwVoice = voices.find(function (v) {
      return /zh[-_]?TW/i.test(v.lang);
    }) || voices.find(function (v) {
      return /^zh/i.test(v.lang);
    });
    if (zhTwVoice) {
      utterance.voice = zhTwVoice;
    }

    utterance.onstart = function () {
      updateSpeakButtons_(true);
    };
    utterance.onend = function () {
      updateSpeakButtons_(false);
    };
    utterance.onerror = function () {
      updateSpeakButtons_(false);
    };

    global.speechSynthesis.speak(utterance);
    showToast('已開始語音朗讀，隨時可按「停止朗讀」。');
    return true;
  }

  function stopSpeaking() {
    if ('speechSynthesis' in global) {
      global.speechSynthesis.cancel();
    }
    updateSpeakButtons_(false);
  }

  function speakMainContent() {
    const mainEl = document.querySelector('main') || document.body;
    const text = mainEl ? mainEl.innerText : '';
    speakText(text.substring(0, 4000));
  }

  function updateSpeakButtons_(isSpeaking) {
    const startBtn = document.getElementById('a11y-speak-start');
    const stopBtn = document.getElementById('a11y-speak-stop');
    if (startBtn) {
      startBtn.setAttribute('aria-pressed', isSpeaking ? 'true' : 'false');
    }
    if (stopBtn) {
      stopBtn.style.display = isSpeaking ? 'inline-flex' : 'none';
    }
  }

  // 頁面關閉或跳轉前自動停止朗讀
  global.addEventListener('beforeunload', stopSpeaking);

  /* ==========================================================================
   * GAS API 容錯呼叫與維護模式平滑切換
   * ========================================================================== */

  /**
   * 執行 GAS GET 請求（內建 try...catch、20 秒逾時與維護模式偵測）
   * @param {string} action
   * @param {Object=} params
   * @return {Promise<Object>}
   */
  async function apiGet(action, params) {
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
    }, 20000);

    try {
      const url = new URL(getApiUrl());
      url.searchParams.set('action', action);
      if (params && typeof params === 'object') {
        Object.keys(params).forEach(function (k) {
          if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
            url.searchParams.set(k, String(params[k]));
          }
        });
      }

      const resp = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal
      });
      if (!resp.ok) {
        throw new Error('伺服器回應異常（代碼 ' + resp.status + '）');
      }
      const data = await resp.json();
      if (data && data.maintenance === true && action !== 'maintenanceStatus') {
        renderMaintenanceOverlay(data);
      }
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, code: 'TIMEOUT', message: '連線逾時，請確認網路狀態後再試一次。' };
      }
      return {
        ok: false,
        code: 'NETWORK_ERROR',
        message: '目前無法連線至協會資料庫伺服器，請稍後再試或檢查網路連線。'
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 執行 GAS POST 請求（採用 text/plain 避開 CORS 預檢問題，具完整錯誤保護）
   * @param {string} action
   * @param {Object} payload
   * @return {Promise<Object>}
   */
  async function apiPost(action, payload) {
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
    }, 22000);

    try {
      const bodyObj = Object.assign({}, payload || {}, { action: action });
      const resp = await fetch(getApiUrl(), {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(bodyObj),
        signal: controller.signal
      });
      if (!resp.ok) {
        throw new Error('伺服器回應異常（代碼 ' + resp.status + '）');
      }
      const data = await resp.json();
      if (data && data.maintenance === true) {
        renderMaintenanceOverlay(data);
      }
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, code: 'TIMEOUT', message: '送出逾時，請先確認網路連線後再試。' };
      }
      return {
        ok: false,
        code: 'NETWORK_ERROR',
        message: '無法送出資料至伺服器，請稍後再試一次。'
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 啟動時檢查 MAINTENANCE_MODE；若開啟則平滑切換全螢幕友善維護畫面
   * @return {Promise<Object>}
   */
  async function checkMaintenanceOnBoot() {
    const res = await apiGet('maintenanceStatus');
    if (res && res.ok && res.maintenance === true) {
      renderMaintenanceOverlay(res);
      return res;
    }
    if (res && res.ok && res.site_notice) {
      const bar = document.getElementById('tpda-site-notice');
      const textEl = document.getElementById('tpda-site-notice-text');
      if (bar && textEl) {
        textEl.textContent = '📢 ' + res.site_notice;
        bar.hidden = false;
      }
    }
    return res;
  }

  /**
   * 平滑切換為全螢幕友善維護畫面（保留愛心碼 8730、真實條碼、捐款帳號與緊急聯絡）
   * @param {Object} state
   */
  function renderMaintenanceOverlay(state) {
    stopSpeaking();
    const msg = sanitizeMessage(
      (state && state.message) || '系統正在進行例行保養與升級，預計稍後恢復服務，感謝您的耐心等候。'
    );
    const phone = sanitizeMessage((state && state.emergency_contact && state.emergency_contact.phone) || '');
    const email = sanitizeMessage((state && state.emergency_contact && state.emergency_contact.email) || '');

    document.body.innerHTML =
      '<div class="maintenance-overlay" role="main" aria-live="polite">' +
      '  <div class="container" style="max-width: 780px;">' +
      '    <div class="card card-highlight" style="margin-bottom: 22px;">' +
      '      <p style="margin:0 0 6px; font-weight:800; color:var(--accent);">🔧 系統維護公告</p>' +
      '      <h1 style="margin:0 0 14px; font-size:1.7rem; color:var(--primary);">' + SITE_CONFIG.ORG_NAME + '</h1>' +
      '      <p style="font-size:1.15rem; font-weight:700; margin-bottom:18px;">' + msg + '</p>' +
      '      <div class="btn-row">' +
      '        <button type="button" class="btn btn-primary" onclick="location.reload()">🔄 重新檢查系統狀態</button>' +
      '        <button type="button" class="btn btn-secondary" id="maint-contrast-btn">🌓 切換黑黃高對比</button>' +
      '        <a href="maintenance.html" class="btn btn-secondary">📄 開啟獨立維護頁</a>' +
      '      </div>' +
      '    </div>' +
      '    <div class="grid-2">' +
      '      <div class="barcode-box">' +
      '        <div style="font-weight:800; font-size:1.05rem;">電子發票愛心碼（維護期間照常有效）</div>' +
      '        <div class="love-code-digits">' + SITE_CONFIG.LOVE_CODE + '</div>' +
      '        <div class="barcode-svg-wrap">' + renderCode39Svg(SITE_CONFIG.LOVE_CODE) + '</div>' +
      '        <div class="barcode-caption">結帳請出示條碼或口述「' + SITE_CONFIG.LOVE_CODE + '」</div>' +
      '        <button type="button" class="btn btn-accent btn-block" style="margin-top:12px;" id="maint-copy-love">📋 一鍵複製愛心碼 ' + SITE_CONFIG.LOVE_CODE + '</button>' +
      '      </div>' +
      '      <div class="card">' +
      '        <h2 style="margin-top:0; color:var(--primary);">匯款捐款與緊急聯絡</h2>' +
      '        <p><strong>戶名：</strong>' + SITE_CONFIG.ORG_NAME + '</p>' +
      '        <p><strong>捐款帳號：</strong><br><span style="font-size:1.1rem; font-weight:900;">' + SITE_CONFIG.DONATION_ACCOUNT + '</span></p>' +
      '        <button type="button" class="btn btn-secondary btn-block" id="maint-copy-bank" style="margin-bottom:14px;">📋 一鍵複製捐款帳號</button>' +
      (phone ? '<p><strong>緊急聯絡電話：</strong><a href="tel:' + phone + '">' + phone + '</a></p>' : '') +
      (email ? '<p><strong>緊急聯絡信箱：</strong><a href="mailto:' + email + '">' + email + '</a></p>' : '') +
      '        <p style="font-size:0.95rem; color:var(--text-muted); margin-bottom:0;">如為緊急醫療狀況，請立即撥打 119 或洽詢您的神經內科主治醫療團隊。</p>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    const copyLoveBtn = document.getElementById('maint-copy-love');
    if (copyLoveBtn) {
      copyLoveBtn.addEventListener('click', function () {
        copyText(SITE_CONFIG.LOVE_CODE, '已複製愛心碼：' + SITE_CONFIG.LOVE_CODE);
      });
    }
    const copyBankBtn = document.getElementById('maint-copy-bank');
    if (copyBankBtn) {
      copyBankBtn.addEventListener('click', function () {
        copyText('211-1015-0402', '已複製第一銀行帳號：211-1015-0402');
      });
    }
    const contrastBtn = document.getElementById('maint-contrast-btn');
    if (contrastBtn) {
      contrastBtn.addEventListener('click', function () {
        applyHighContrast(!document.documentElement.classList.contains('high-contrast'));
      });
    }
  }

  /* ==========================================================================
   * 渲染全站共用無障礙工具列、六大導覽列與頁尾
   * ========================================================================== */

  function detectCurrentPageId() {
    const path = (global.location.pathname || '').toLowerCase();
    const hash = (global.location.hash || '').toLowerCase();
    if (path.indexOf('education.html') !== -1) {
      return hash === '#huizi' ? 'huizi' : 'education';
    }
    if (path.indexOf('forum.html') !== -1) return 'forum';
    if (path.indexOf('events.html') !== -1) return 'events';
    if (path.indexOf('support.html') !== -1) return 'support';
    return 'home';
  }

  function renderHeader() {
    const mount = document.getElementById('tpda-header-mount');
    if (!mount) {
      return;
    }
    const activeId = detectCurrentPageId();
    const navHtml = NAV_ITEMS.map(function (item) {
      const isActive = item.id === activeId;
      return (
        '<li>' +
        '  <a class="nav-link' + (isActive ? ' active' : '') + '" href="' + item.href + '"' +
        (isActive ? ' aria-current="page"' : '') + '>' +
        '    <span aria-hidden="true">' + item.icon + '</span>' +
        '    <span>' + item.label + '</span>' +
        '  </a>' +
        '</li>'
      );
    }).join('');

    mount.innerHTML =
      '<a class="skip-link" href="#main-content">跳至主要內容</a>' +
      '<header class="site-header" role="banner">' +
      '  <div class="a11y-bar" role="region" aria-label="無障礙輔助工具列">' +
      '    <div class="container a11y-bar-inner">' +
      '      <div class="a11y-group" role="group" aria-label="字體大小切換">' +
      '        <span class="a11y-label">字體：</span>' +
      '        <button type="button" class="a11y-btn" data-a11y-font="normal" aria-pressed="true">標準</button>' +
      '        <button type="button" class="a11y-btn" data-a11y-font="large" aria-pressed="false">大字</button>' +
      '        <button type="button" class="a11y-btn" data-a11y-font="xlarge" aria-pressed="false">特大</button>' +
      '      </div>' +
      '      <div class="a11y-group" role="group" aria-label="顯示與語音輔助">' +
      '        <button type="button" class="a11y-btn" id="a11y-contrast-toggle" aria-pressed="false">🌓 黑黃高對比</button>' +
      '        <button type="button" class="a11y-btn" id="a11y-speak-start" aria-pressed="false">🔊 語音朗讀本頁</button>' +
      '        <button type="button" class="a11y-btn" id="a11y-speak-stop" style="display:none;">⏹ 停止朗讀</button>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '  <div class="container">' +
      '    <div class="brand-row">' +
      '      <a href="index.html" class="brand-link">' +
      '        <span class="brand-title">' + SITE_CONFIG.ORG_NAME + '</span>' +
      '        <span class="brand-sub">高齡無障礙友善官網｜與帕同行・守護病友權益</span>' +
      '      </a>' +
      '      <div class="brand-badge" aria-label="電子發票愛心碼 8730">❤️ 電子發票愛心碼：<strong>' + SITE_CONFIG.LOVE_CODE + '</strong></div>' +
      '    </div>' +
      '    <nav class="main-nav" aria-label="網站六大核心導覽">' +
      '      <ul class="nav-grid">' + navHtml + '</ul>' +
      '    </nav>' +
      '  </div>' +
      '</header>' +
      '<div id="tpda-site-notice" class="site-notice-bar" hidden>' +
      '  <div class="container" id="tpda-site-notice-text"></div>' +
      '</div>';

    // 綁定工具列事件
    mount.querySelectorAll('[data-a11y-font]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyFontSize(btn.getAttribute('data-a11y-font'));
        showToast('字體大小已切換並自動記住。');
      });
    });

    const contrastBtn = document.getElementById('a11y-contrast-toggle');
    if (contrastBtn) {
      contrastBtn.addEventListener('click', function () {
        const next = !document.documentElement.classList.contains('high-contrast');
        applyHighContrast(next);
        showToast(next ? '已開啟黑黃高對比模式。' : '已恢復一般高對比模式。');
      });
    }

    const speakStart = document.getElementById('a11y-speak-start');
    if (speakStart) {
      speakStart.addEventListener('click', speakMainContent);
    }

    const speakStop = document.getElementById('a11y-speak-stop');
    if (speakStop) {
      speakStop.addEventListener('click', function () {
        stopSpeaking();
        showToast('已停止語音朗讀。');
      });
    }
  }

  function renderFooter() {
    const mount = document.getElementById('tpda-footer-mount');
    if (!mount) {
      return;
    }
    mount.innerHTML =
      '<footer class="site-footer" role="contentinfo">' +
      '  <div class="container">' +
      '    <div class="footer-grid">' +
      '      <div>' +
      '        <h2 style="margin:0 0 8px; font-size:1.25rem;">' + SITE_CONFIG.ORG_NAME + '</h2>' +
      '        <p style="margin:0 0 8px;">推動帕金森病友醫療平權、衛教推廣與家庭照顧支持。</p>' +
      '        <p style="margin:0;">官方網站：<a href="' + SITE_CONFIG.DOMAIN + '">' + SITE_CONFIG.DOMAIN + '</a></p>' +
      '      </div>' +
      '      <div>' +
      '        <h3 style="margin:0 0 8px; font-size:1.1rem;">愛心支持資訊</h3>' +
      '        <p style="margin:0 0 6px;">電子發票愛心碼：<strong>' + SITE_CONFIG.LOVE_CODE + '</strong></p>' +
      '        <p style="margin:0 0 6px;">捐款帳號：<strong>' + SITE_CONFIG.DONATION_ACCOUNT + '</strong></p>' +
      '        <p style="margin:0;">戶名：' + SITE_CONFIG.ORG_NAME + '</p>' +
      '      </div>' +
      '      <div>' +
      '        <h3 style="margin:0 0 8px; font-size:1.1rem;">快速入口</h3>' +
      '        <p style="margin:0 0 6px;"><a href="education.html">衛教新知與科研小天地</a></p>' +
      '        <p style="margin:0 0 6px;"><a href="events.html">近期活動報名與活力打卡</a></p>' +
      '        <p style="margin:0 0 6px;"><a href="support.html">入會申請・捐款回報・志工登記</a></p>' +
      '        <p style="margin:0;"><a href="maintenance.html">急修維護備用頁</a></p>' +
      '      </div>' +
      '    </div>' +
      '    <hr style="border:0; border-top:1px solid rgba(255,255,255,0.3); margin:20px 0 14px;">' +
      '    <p style="margin:0; font-size:0.9rem;">© ' + new Date().getFullYear() + ' ' + SITE_CONFIG.ORG_NAME + '｜零伺服器成本高齡無障礙管理系統</p>' +
      '  </div>' +
      '</footer>';
  }

  /**
   * 初始化：還原跨頁無障礙偏好設定、渲染頁首與頁尾
   */
  function initToolbar() {
    let savedFont = 'normal';
    let savedContrast = false;
    try {
      savedFont = localStorage.getItem(STORAGE_KEYS.FONT_SIZE) || 'normal';
      savedContrast = localStorage.getItem(STORAGE_KEYS.HIGH_CONTRAST) === 'true';
    } catch (err) {
      // 忽略
    }
    renderHeader();
    renderFooter();
    applyFontSize(savedFont);
    applyHighContrast(savedContrast);
  }

  // 在 DOM 備妥時立即套用（先套用屬性減少畫面閃爍）
  try {
    const preFont = localStorage.getItem(STORAGE_KEYS.FONT_SIZE) || 'normal';
    const preContrast = localStorage.getItem(STORAGE_KEYS.HIGH_CONTRAST) === 'true';
    document.documentElement.setAttribute('data-font-size', preFont);
    if (preContrast) {
      document.documentElement.classList.add('high-contrast');
    }
  } catch (err) {
    // 忽略
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initToolbar);
  } else {
    initToolbar();
  }

  // 匯出全站共用介面
  global.TPDA = {
    CONFIG: SITE_CONFIG,
    NAV_ITEMS: NAV_ITEMS,
    sanitizeMessage: sanitizeMessage,
    decodeSafeText: decodeSafeText,
    safeUrl: safeUrl,
    getApiUrl: getApiUrl,
    showToast: showToast,
    copyText: copyText,
    withButtonLock: withButtonLock,
    renderCode39Svg: renderCode39Svg,
    applyFontSize: applyFontSize,
    applyHighContrast: applyHighContrast,
    speakText: speakText,
    stopSpeaking: stopSpeaking,
    speakMainContent: speakMainContent,
    apiGet: apiGet,
    apiPost: apiPost,
    checkMaintenanceOnBoot: checkMaintenanceOnBoot,
    renderMaintenanceOverlay: renderMaintenanceOverlay
  };
})(window);
