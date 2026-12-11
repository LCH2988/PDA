/**
 * 台灣帕金森病友權益促進會 (TPDA) — 全站共用核心引擎 (tpda-core.js)
 * 統一連線設定、雙軌身分驗證 (LINE + 手機免LINE)、無障礙字體/高對比/語音與 API 封裝
 */
(function (global) {
  'use strict';

  const TPDA_CONFIG = {
    GAS_URL: 'https://script.google.com/macros/s/AKfycbxIEC5viIbU0nLSntQ5iu6Otl_ycXXmfH8Sntoh_TYNE4HeaeU8A393bixFOX-52xaX/exec',
    LIFF_ID: '2009456572-EflpADae',
    HOME_URL: 'https://tpda.org.tw/index.html',
    FINANCE_URL: 'https://tpda.org.tw/finance.html',
    EVENT_URL: 'https://tpda.org.tw/event.html',
    VOLUNTEER_URL: 'https://liff.line.me/2009456572-EflpADae/volunteer.html',
    LIFF_EVENT_URL: 'https://liff.line.me/2009456572-EflpADae/event.html',
    ORG_NAME: '社團法人台灣帕金森病友權益促進會',
    ORG_SHORT_NAME: '台灣帕金森病友權益促進會',
    ORG_REG_NO: '台內團字第1080027359號',
    ORG_COURT_NO: '108法登社字第000043號',
    ORG_TAX_ID: '85202581',
    ORG_ADDRESS: '新北市三重區中正北路518號8樓',
    ORG_EMAIL: 'tpdaorgtw@gmail.com',
    ORG_BANK: '第一銀行(007)三重埔分行 21110-150402',
    ORG_LOVE_CODE: '8730'
  };

  const PREFS_KEY = 'tpda_prefs';
  const SESSION_KEY = 'tpda_mem_session';
  const NOAUTO_KEY = 'tpda_noauto';

  const state = {
    lineToken: '',
    idToken: '',
    sessionToken: '',
    liffReady: false,
    user: null,
    isAdmin: false,
    isStaff: false
  };

  try {
    state.sessionToken = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY) || '';
  } catch (e) {}

  /* ---------- 1. 基礎格式化工具 ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"'`]/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;'
  }[m]));

  const fmtMoney = n => 'NT$ ' + (Math.round(Number(n) || 0)).toLocaleString('zh-TW');
  const taipeiDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
  const taipeiMonth = () => taipeiDate().slice(0, 7);
  const taipeiYear = () => taipeiDate().slice(0, 4);

  function fmtDate(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(s)) {
      const p = s.split('/');
      return `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`;
    }
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
  }

  function validUrl(v) {
    try {
      const raw = String(v || '').trim();
      if (!/^https?:\/\//i.test(raw)) return '';
      const u = new URL(raw);
      return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : '';
    } catch { return ''; }
  }

  function imageUrl(id) {
    if (!id) return '';
    if (/^(https?:|data:)/i.test(String(id))) return String(id);
    return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(String(id)) + '&sz=w1000';
  }

  /* ---------- 2. 無障礙字級、高對比與語音朗讀 ---------- */
  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; }
    catch { return {}; }
  }

  function savePrefs(prefs) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
  }

  function applyAccessibilityPrefs() {
    const prefs = loadPrefs();
    const size = Number(prefs.size);
    if (Number.isFinite(size) && size >= 15 && size <= 28) {
      document.documentElement.style.fontSize = size + 'px';
      document.documentElement.style.setProperty('--base-font', size + 'px');
      document.documentElement.classList.toggle('font-xlarge', size >= 22);
    }
    const hcOn = !!prefs.hc;
    document.documentElement.classList.toggle('hc', hcOn);
    if (document.body) document.body.classList.toggle('hc', hcOn);
  }

  function setFontSize(px) {
    const clamped = Math.min(28, Math.max(15, Number(px) || 20));
    const prefs = loadPrefs();
    prefs.size = clamped;
    savePrefs(prefs);
    applyAccessibilityPrefs();
    return clamped;
  }

  function toggleHighContrast(forceVal) {
    const prefs = loadPrefs();
    const next = typeof forceVal === 'boolean' ? forceVal : !prefs.hc;
    prefs.hc = next;
    savePrefs(prefs);
    applyAccessibilityPrefs();
    return next;
  }

  function speakText(text) {
    if (!window.speechSynthesis) throw new Error('此瀏覽器不支援語音朗讀');
    if (speechSynthesis.speaking) {
      speechSynthesis.cancel();
      return false;
    }
    const u = new SpeechSynthesisUtterance(String(text || '').slice(0, 3000));
    u.lang = 'zh-TW';
    u.rate = 0.85;
    speechSynthesis.speak(u);
    return true;
  }

  /* ---------- 3. 圖片壓縮工具 ---------- */
  async function compressImage(file, maxDim = 1600, quality = 0.85) {
    if (!file || !/^image\/(jpeg|png|webp|bmp)$/i.test(file.type)) return file;
    return new Promise(resolve => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * k));
        canvas.height = Math.max(1, Math.round(img.height * k));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(b => resolve(b || file), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  /* ---------- 4. 統一 API 呼叫 ---------- */
  function getAuthPayload() {
    const out = {};
    if (state.lineToken) out.accessToken = state.lineToken;
    if (state.idToken) out.idToken = state.idToken;
    if (state.sessionToken) out.sessionToken = state.sessionToken;
    return out;
  }

  async function api(action, data = {}, opts = {}) {
    const payload = typeof action === 'object'
      ? Object.assign({}, getAuthPayload(), action)
      : Object.assign({ action }, getAuthPayload(), data);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout || 120000);

    try {
      const res = await fetch(TPDA_CONFIG.GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error('伺服器回應錯誤：HTTP ' + res.status);
      const json = await res.json();
      if (!json || typeof json !== 'object') throw new Error('後端回傳格式異常');
      return json;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('連線逾時，請稍後再試');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async function apiGet(action, params = {}) {
    const qs = new URLSearchParams(Object.assign({ action }, params)).toString();
    const res = await fetch(TPDA_CONFIG.GAS_URL + '?' + qs);
    if (!res.ok) throw new Error('伺服器回應錯誤：HTTP ' + res.status);
    return await res.json();
  }

  /* ---------- 5. 雙軌登入與 Session 管理 ---------- */
  function setSession(token, persist = true) {
    state.sessionToken = token || '';
    try {
      if (token) {
        (persist ? localStorage : sessionStorage).setItem(SESSION_KEY, token);
        (persist ? sessionStorage : localStorage).removeItem(SESSION_KEY);
      } else {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {}
  }

  async function initAuth(options = {}) {
    const { autoLiffLogin = false } = options;

    if (window.liff && TPDA_CONFIG.LIFF_ID && !state.liffReady) {
      try {
        await liff.init({ liffId: TPDA_CONFIG.LIFF_ID, withLoginOnExternalBrowser: false });
        state.liffReady = true;
      } catch (e) {
        state.liffReady = false;
      }
    }

    let noauto = false;
    try { noauto = !!sessionStorage.getItem(NOAUTO_KEY); } catch {}

    if (state.liffReady && window.liff && !noauto) {
      if (liff.isLoggedIn()) {
        state.lineToken = liff.getAccessToken() || '';
        state.idToken = liff.getIDToken() || '';
      } else if (autoLiffLogin && liff.isInClient()) {
        const lockKey = 'tpda_liff_lock_' + location.pathname;
        const lastTry = Number(sessionStorage.getItem(lockKey) || 0);
        if (Date.now() - lastTry > 5000) {
          sessionStorage.setItem(lockKey, String(Date.now()));
          liff.login({ redirectUri: location.href });
          return null;
        }
      }
    }

    if (state.lineToken || state.sessionToken) {
      try {
        const res = await api('authUser');
        if (res && res.ok && (res.user || res.me)) {
          state.user = res.user || res.me;
          state.isAdmin = !!res.isAdmin;
          state.isStaff = !!res.isStaff;
          return state.user;
        } else {
          setSession('');
          state.lineToken = '';
        }
      } catch (e) {}
    }

    state.user = null;
    state.isAdmin = false;
    state.isStaff = false;
    return null;
  }

  async function loginByPhone(name, phone, persist = true) {
    const res = await api('memberLogin', { name: String(name || '').trim(), phone: String(phone || '').trim() });
    if (!res || !res.ok) throw new Error((res && res.message) || '驗證失敗');
    setSession(res.sessionToken, persist);
    state.user = res.user || res.me;
    state.isAdmin = !!state.user.isAdmin;
    state.isStaff = !!state.user.isAdmin;
    return state.user;
  }

  function loginByLine() {
    try { sessionStorage.removeItem(NOAUTO_KEY); } catch {}
    if (!state.liffReady || !window.liff) {
      throw new Error('LINE 登入元件尚未就緒，請改用「姓名＋手機號碼」登入');
    }
    if (liff.isLoggedIn()) {
      state.lineToken = liff.getAccessToken() || '';
      state.idToken = liff.getIDToken() || '';
      return true;
    }
    liff.login({ redirectUri: location.href });
    return false;
  }

  function logout() {
    setSession('');
    state.lineToken = '';
    state.idToken = '';
    state.user = null;
    state.isAdmin = false;
    state.isStaff = false;
    try { sessionStorage.setItem(NOAUTO_KEY, '1'); } catch {}
    if (state.liffReady && window.liff && liff.isLoggedIn()) {
      try { liff.logout(); } catch {}
    }
  }

  function navigateSystem(url) {
    if (!url) return;
    const inLineClient = window.liff && state.liffReady && typeof liff.isInClient === 'function' && liff.isInClient();
    if (inLineClient) window.location.href = url;
    else window.open(url, '_blank', 'noopener,noreferrer');
  }

  applyAccessibilityPrefs();

  global.TPDA = {
    CONFIG: TPDA_CONFIG,
    state,
    esc,
    fmtMoney,
    fmtDate,
    taipeiDate,
    taipeiMonth,
    taipeiYear,
    validUrl,
    imageUrl,
    setFontSize,
    toggleHighContrast,
    applyAccessibilityPrefs,
    speakText,
    compressImage,
    api,
    apiGet,
    getAuthPayload,
    initAuth,
    loginByPhone,
    loginByLine,
    logout,
    navigateSystem
  };
})(window);
