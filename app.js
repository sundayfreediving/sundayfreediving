/* =========================================================
   선데이프리다이빙 PWA — app.js
   ---------------------------------------------------------
   · 로컬 체험 모드 : Supabase 설정이 비어 있을 때 (localStorage)
   · 클라우드 모드 : config.js에 Supabase URL/ANON KEY 입력 시
   ========================================================= */
(function () {
  "use strict";

  var CFG = window.SFD_CONFIG || {};
  // 관리자(강사) 계정 판별 — 저장소·코드에 이메일 평문을 두지 않고 SHA-256 해시로만 비교합니다.
  //  · ADMIN_EMAIL 평문 키는 예전 config.js 를 쓰는 경우를 위해서만 남겨 둡니다(없으면 해시만 씁니다).
  //  · 공개되어도 되는 값이 아니므로, 바꿀 때는 새 이메일의 SHA-256(소문자 64자)으로 교체하세요.
  var ADMIN_EMAIL = String(CFG.ADMIN_EMAIL || "").toLowerCase();
  var ADMIN_EMAIL_SHA256 = String(CFG.ADMIN_EMAIL_SHA256 || "938197327883a9ba32df01e3897fbcf5f02ee32b95f2ff8cacc042ae6d23aae0").toLowerCase();
  var WEEK = ["일", "월", "화", "수", "목", "금", "토"];
  var RING_R = 142;
  var RING_C = 2 * Math.PI * RING_R;

  var LEVEL_COLORS = {
    "AIDA1": "#eab308",
    "AIDA2": "#eab308",
    "AIDA3": "#eab308",
    "AIDA4": "#eab308",
    "이론": "#eab308",
    "체험": "#eab308",
    "트레이닝": "#e8964e",
    "자율연습": "#4f9169",
    "투어": "#2563eb",
    "기타": "#78899a"
  };

  // ---------- 여러 날 투어 (v1.8.14) ----------
  //  구글 `수업일정`의 종일 투어는 gcal-sync 가 시작일(DTSTART)만 schedules 에 넣는다.
  //  여기에는 구글 캘린더에 적힌 기간을 첫날~마지막 날(마지막 날 포함)로 적는다.
  //  이 기간 동안 달력에는 점 대신 선(막대)으로 잇고, 기간의 모든 날 일정 목록에 투어를 보여 준다.
  //  기간이 비었거나 끝이 시작보다 앞이면 선을 긋지 않고 시작일의 점으로만 둔다.
  var TOUR_SPANS = [
    { title: "마나도 투어", start: "2026-12-23", end: "2026-12-27" }
  ];

  function tourSpanOf(s) {
    if (!s || !s.class_date) return null;
    for (var i = 0; i < TOUR_SPANS.length; i++) {
      var sp = TOUR_SPANS[i];
      if (sp.start !== s.class_date) continue;
      if (String(sp.title || "").replace(/\s+/g, "") !== String(s.title || "").replace(/\s+/g, "")) continue;
      if (!sp.end || sp.end <= sp.start) return null;
      return sp;
    }
    return null;
  }

  // ---------- 짧은 유틸 ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // ---------- SHA-256 (동기) — 관리자 이메일 해시 비교용 ----------
  //  Web Crypto(crypto.subtle.digest)는 비동기라, 로그인 세션을 동기로 반영하는 지금 구조를
  //  그대로 두려고 여기서 직접 계산합니다. 입력은 UTF-8 로 바꿔 처리합니다.
  function rotRight(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }

  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function utf8Bytes(str) {
    var out = [], i, c, c2, cp;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0xd800 || c > 0xdfff) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else {
        c2 = str.charCodeAt(++i);
        cp = 0x10000 + ((c - 0xd800) << 10) + (c2 & 0x3ff);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      }
    }
    return out;
  }

  function sha256Hex(str) {
    var bytes = utf8Bytes(String(str));
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    bytes.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);

    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = new Array(64), off, i, s0, s1, ch, maj, t1, t2;
    var a, b, c, d, e, f, g, h, k, hex = "";
    for (off = 0; off < bytes.length; off += 64) {
      for (i = 0; i < 16; i++) {
        k = off + i * 4;
        w[i] = ((bytes[k] << 24) | (bytes[k + 1] << 16) | (bytes[k + 2] << 8) | bytes[k + 3]) >>> 0;
      }
      for (i = 16; i < 64; i++) {
        s0 = (rotRight(w[i - 15], 7) ^ rotRight(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
        s1 = (rotRight(w[i - 2], 17) ^ rotRight(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      a = H[0]; b = H[1]; c = H[2]; d = H[3]; e = H[4]; f = H[5]; g = H[6]; h = H[7];
      for (i = 0; i < 64; i++) {
        s1 = (rotRight(e, 6) ^ rotRight(e, 11) ^ rotRight(e, 25)) >>> 0;
        ch = ((e & f) ^ (~e & g)) >>> 0;
        t1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
        s0 = (rotRight(a, 2) ^ rotRight(a, 13) ^ rotRight(a, 22)) >>> 0;
        maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        t2 = (s0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    for (i = 0; i < 8; i++) hex += ("00000000" + H[i].toString(16)).slice(-8);
    return hex;
  }

  // 로그인한 계정 이메일이 관리자 계정인지 — 평문 이메일 대신 해시로 비교합니다.
  function isAdminEmail(email) {
    var e = String(email || "").toLowerCase();
    if (!e) return false;
    if (ADMIN_EMAIL && e === ADMIN_EMAIL) return true;
    return sha256Hex(e) === ADMIN_EMAIL_SHA256;
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function fmt(sec) {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ":" + pad2(sec % 60);
  }

  function fmtLong(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    if (m && s) return m + "분 " + s + "초";
    if (m) return m + "분";
    return s + "초";
  }

  function parseTimeInput(str) {
    if (!str) return null;
    var t = String(str).trim().replace(/\s/g, "");
    var mm;
    if (t.indexOf(":") >= 0 || t.indexOf(".") >= 0) {
      var sep = t.indexOf(":") >= 0 ? ":" : ".";
      mm = t.split(sep);
      if (mm.length !== 2) return null;
      var m = parseInt(mm[0] || "0", 10);
      var s = parseInt(mm[1] || "0", 10);
      if (isNaN(m) || isNaN(s) || m < 0 || s < 0 || s > 59) return null;
      return m * 60 + s;
    }
    if (!/^\d+$/.test(t)) return null;
    if (t.length <= 2) {
      var secOnly = parseInt(t, 10);
      return secOnly;
    }
    var mins = parseInt(t.slice(0, -2), 10);
    var secs = parseInt(t.slice(-2), 10);
    if (isNaN(mins) || isNaN(secs)) return null;
    return mins * 60 + secs;
  }

  function formatDigitsAsMinSec(raw) {
    var digits = String(raw || "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    if (!digits || !/[1-9]/.test(digits)) return "";
    digits = digits.slice(-4);
    if (digits.length <= 2) {
      return "0:" + (digits.length === 1 ? "0" + digits : digits);
    }
    var mins = digits.slice(0, -2);
    var secs = digits.slice(-2);
    return mins + ":" + secs;
  }

  function attachMinSecMask(inputEl) {
    if (!inputEl || inputEl.dataset.minSecMasked) return;
    inputEl.dataset.minSecMasked = "1";
    inputEl.addEventListener("input", function () {
      var formatted = formatDigitsAsMinSec(inputEl.value);
      if (inputEl.value !== formatted) {
        inputEl.value = formatted;
        try {
          var len = formatted.length;
          inputEl.setSelectionRange(len, len);
        } catch (err) {}
      }
    });
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function uid() {
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function startOfToday() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function addDays(date, n) {
    var d = new Date(date.getTime());
    d.setDate(d.getDate() + n);
    return d;
  }

  function dateKey(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function keyToDate(key) {
    var p = String(key).split("-");
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  }

  function todayKey() { return dateKey(new Date()); }

  function isoDateKey(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? "" : dateKey(d);
  }

  function shortDate(key) {
    if (!key) return "";
    var d = keyToDate(key);
    return (d.getMonth() + 1) + "/" + d.getDate() + " (" + WEEK[d.getDay()] + ")";
  }

  // '이 달의 정기트레이닝' 한 줄 표기용 — 공백 없이 11/27(금)
  function mtShortDate(key) {
    if (!key) return "";
    var d = keyToDate(key);
    if (isNaN(d.getTime())) return "";
    return (d.getMonth() + 1) + "/" + d.getDate() + "(" + WEEK[d.getDay()] + ")";
  }

  // 화면에 보여 주지 않는 메모 문구 — 옛 네이버 캘린더 연동 안내(남아 있어도 화면에는 감춘다)
  //  v1.8.4 부터 수업일정의 원본은 구글 `수업일정` 캘린더 하나이므로 이 문구는 더 쌓이지 않는다.
  var HIDDEN_NOTE_RE = /네이버\s*\[?\s*공유\s*\]?\s*(?:교육일정|캘린더)\s*(?:연동)?\s*[·,;/|-]?/g;

  // 메모에서 연동 안내만 걷어 내고, 실제로 남는 메모가 있을 때만 보여 줍니다.
  function visibleNotes(notes) {
    if (!notes) return "";
    return String(notes).split(/\r?\n/).map(function (line) {
      return line.replace(HIDDEN_NOTE_RE, "")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/^[\s·,;/|-]+|[\s·,;/|-]+$/g, "");
    }).filter(function (line) { return line !== ""; }).join("\n");
  }

  function longDate(key) {
    var d = keyToDate(key);
    return (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + WEEK[d.getDay()] + "요일";
  }

  function timeAgo(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "방금 전";
    if (diff < 3600) return Math.floor(diff / 60) + "분 전";
    if (diff < 86400) return Math.floor(diff / 3600) + "시간 전";
    if (diff < 172800) return "어제";
    return (d.getMonth() + 1) + "월 " + d.getDate() + "일";
  }

  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }

  function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function getClientToken() {
    var tok = lsGet("sfd.clientToken", "");
    if (!tok || typeof tok !== "string") {
      tok = "tok-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
      lsSet("sfd.clientToken", tok);
    }
    return tok;
  }

  // ---------- 설정 값 ----------
  var DEFAULT_PREFS = {
    pb: 150,
    tableType: "co2",
    muted: false,
    nickname: "",
    bio: "",
    avatar: "",
    co2: { rounds: 8, holdPct: 50, restStart: 120, stepSec: 15, customRows: null },
    o2: { rounds: 8, holdPct: 50, restStart: 120, stepSec: 15, customRows: null }
  };
  var prefs = JSON.parse(JSON.stringify(DEFAULT_PREFS));

  function sanitizeCustomRows(raw) {
    if (!Array.isArray(raw) || !raw.length) return null;
    var out = raw.slice(0, 20).map(function (r) {
      return {
        hold: clamp(parseInt(r && r.hold, 10) || 60, 5, 900),
        rest: clamp(parseInt(r && r.rest, 10) || 60, 5, 900)
      };
    });
    return out.length ? out : null;
  }

  function loadPrefs() {
    var saved = lsGet("sfd.prefs", null);
    if (saved && typeof saved === "object") {
      prefs.pb = typeof saved.pb === "number" ? saved.pb : prefs.pb;
      prefs.tableType = saved.tableType === "o2" ? "o2" : "co2";
      prefs.muted = !!saved.muted;
      prefs.nickname = typeof saved.nickname === "string" ? saved.nickname : "";
      if (prefs.nickname === "관리자") prefs.nickname = "";
      prefs.bio = typeof saved.bio === "string" ? saved.bio : "";
      prefs.avatar = typeof saved.avatar === "string" ? saved.avatar : "";
      ["co2", "o2"].forEach(function (k) {
        if (saved[k] && typeof saved[k] === "object") {
          var custom = sanitizeCustomRows(saved[k].customRows);
          prefs[k] = {
            rounds: custom ? custom.length : clamp(parseInt(saved[k].rounds, 10) || 8, 3, 12),
            holdPct: clamp(parseInt(saved[k].holdPct, 10) || 50, 30, 90),
            restStart: clamp(parseInt(saved[k].restStart, 10) || 120, 30, 300),
            stepSec: clamp(parseInt(saved[k].stepSec, 10) || 15, 0, 45),
            customRows: custom
          };
        }
      });
    }
  }

  function savePrefs() { pSet("sfd.prefs", prefs); }

  // ---------- 상태 ----------
  var DISCIPLINES = [
    { code: "STA", name: "Static Apnea", unit: "time", bench: 300, hex: true, depth: false },
    { code: "DYN", name: "Dynamic with Fins", unit: "m", bench: 150, hex: true, depth: false },
    { code: "DNF", name: "Dynamic No Fins", unit: "m", bench: 100, hex: true, depth: false },
    { code: "CWT", name: "Constant Weight", unit: "m", bench: 60, hex: true, depth: true },
    { code: "CNF", name: "Constant No Fins", unit: "m", bench: 45, hex: true, depth: true },
    { code: "FIM", name: "Free Immersion", unit: "m", bench: 60, hex: true, depth: true }
  ];

  var HEX_DISCIPLINES = DISCIPLINES.filter(function (d) { return d.hex; });

  var state = {
    tab: "home",
    tableType: "co2",
    pb: 150,
    isAdmin: false,
    adminEmail: "",
    // 강사 모드에서 교육생 화면을 그대로 눌러 보는 미리보기 (v1.6.7)
    previewAsStudent: false,
    previewStudentId: "",
    registrations: [],
    // 수업채팅 강사 초대 (v1.8.13) — 내가 초대받은 일정 id 맵. chatInvitesReady=false 면 DB 미적용
    chatInvites: {},
    chatInvitesAt: 0,
    chatInvitesReady: true,
    history: [],
    logbook: [],
    logFilter: "ALL",
    pbInputOpen: true,
    schedules: [],
    posts: [],
    comments: [],
    buddyFilter: "all",
    viewMonth: null,
    selected: todayKey(),
    openComments: {},
    cloudFailed: false,
    cloudReady: false,
    busy: false
  };

  // ---------- Supabase ----------
  var sb = null;
  // 마지막으로 반영한 세션 서명 — getSession() 과 onAuthStateChange(INITIAL_SESSION) 가
  // 같은 세션을 두 번 처리해 부팅 때 API를 중복 호출하던 문제를 막는다 (v1.7.1)
  var lastSessionSig = null;

  // ── 시작 인트로 · 부팅 순서 상태 (v1.7.13) ──
  //  introActive 인 동안에는 세션 반영(기기 동기화·교육 데이터·관리자 화면 다시 그리기)과
  //  화면 그리기를 미루고, 네트워크만 먼저 받는다. 인트로가 끝나면 startBoot()가 한 번에 처리한다.
  var introActive = false;
  var pendingSession = null;
  var prefetchPromise = null;
  var prefetchResult = null;
  var bootDone = false;

  function cloudConfigured() {
    return !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  }

  function useCloud() {
    return cloudConfigured() && !state.cloudFailed;
  }

  var cloudPromise = null;

  function ensureCloud() {
    if (!cloudConfigured()) return Promise.resolve(false);
    if (cloudPromise) return cloudPromise;

    cloudPromise = new Promise(function (resolve, reject) {
      if (window.supabase && window.supabase.createClient) { resolve(); return; }
      var s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("supabase-cdn")); };
      document.head.appendChild(s);
    }).then(function () {
      if (!window.supabase || !window.supabase.createClient) throw new Error("supabase-missing");
      sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      state.cloudReady = true;
      return sb.auth.getSession();
    }).then(function (res) {
      applySession(res && res.data ? res.data.session : null);
      sb.auth.onAuthStateChange(function (event, session) {
        // INITIAL_SESSION 은 바로 위 getSession() 결과로 이미 반영했으므로 건너뜁니다.
        if (event === "INITIAL_SESSION") return;
        applySession(session);
      });
      return true;
    }).catch(function (err) {
      console.warn("[SFD] Supabase 연결 실패:", err);
      state.cloudFailed = true;
      state.cloudReady = false;
      cloudPromise = null;
      return false;
    });

    return cloudPromise;
  }

  function applySession(session) {
    var user = session && session.user ? session.user : null;
    // 인트로가 도는 중이면 세션 반영을 미룬다 — 기기 동기화·교육 데이터 로드·관리자 화면
    // 다시 그리기가 애니메이션 프레임을 막지 않도록. startBoot()가 인트로 직후 다시 부른다. (v1.7.13)
    if (introActive && user) { pendingSession = session; return; }
    var sig = user ? (String(user.id) + "|" + String(session.access_token || "")) : "";
    // 같은 세션이 다시 들어오면(부팅 직후 INITIAL_SESSION · 같은 토큰 재통지) 아무것도 다시 하지 않습니다.
    if (sig && sig === lastSessionSig) return;
    lastSessionSig = sig;
    var email = user ? String(user.email || "") : "";
    // 관리자(강사) 계정으로 로그인하면 자동으로 관리자 모드입니다 — 이메일 평문 대신 SHA-256 해시로 비교합니다.
    var admin = isAdminEmail(email);
    state.adminEmail = email;
    if (admin !== state.isAdmin) {
      state.isAdmin = admin;
      if (!admin) {
        state.previewAsStudent = false;
        state.previewStudentId = "";
      }
      renderScheduleChrome();
      renderPosts();
      // 교육 화면은 아래 handleSessionChange() 의 eduLoad 가 끝날 때 한 번만 그립니다 (v1.8.1).
      //  여기서 한 번 더 그리면 같은 DOM(교육생·서류 목록)을 두 번 만들게 됩니다.
    }
    handleSessionChange(user).catch(function (err) {
      console.warn("[SFD] 세션 동기화 실패", err);
    });
  }

  // =========================================================
  //  계정 · 기기 간 동기화 (v1.4.2)
  //  · 로그인한 계정(user.id) 기준으로 개인 데이터를 Supabase user_state에 보관
  //  · 로그인할 때 이 기기의 값과 클라우드 값을 항목별로 병합 (기록은 합집합)
  //  · 값이 바뀌면 1.2초 뒤 저장, 25초마다 · 화면 복귀 시 다시 받아오기
  // =========================================================
  var PERSONAL_KEYS = ["sfd.prefs", "sfd.history", "sfd.logbook", "sfd.eq", "sfd.licensePhoto"];
  var PERSONAL_LABELS = {
    "sfd.prefs": "프로필 · PB · 라운드 설정",
    "sfd.history": "Apnea Training 훈련 기록",
    "sfd.logbook": "로그북 · 다이빙 기록",
    "sfd.eq": "EZEQ 압력계 설정",
    "sfd.licensePhoto": "자격증 사진"
  };
  var OWNER_KEY = "sfd.owner";
  var SYNC_META_KEY = "sfd.syncMeta";
  var PUSH_DELAY_MS = 1200;
  var PULL_EVERY_MS = 25000;
  var MAX_SYNC_BYTES = 3 * 1024 * 1024;

  var account = {
    userId: "",
    email: "",
    syncing: false,
    lastSyncAt: 0,
    lastError: "",
    saveTimers: {},
    pullTimer: null,
    bound: false,
    signingOut: false,
    announce: false
  };

  function teamSiteUrl() {
    var path = String(window.location.pathname || "/").replace(/index\.html$/, "");
    return window.location.origin + path;
  }

  function rawGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function rawSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function rawRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  function ownerOf() {
    var v = lsGet(OWNER_KEY, "");
    return typeof v === "string" ? v : "";
  }

  function setOwner(id) { lsSet(OWNER_KEY, id || ""); }

  function readSyncMeta() {
    var m = lsGet(SYNC_META_KEY, null);
    return m && typeof m === "object" ? m : {};
  }

  function writeSyncMeta(m) { lsSet(SYNC_META_KEY, m || {}); }

  function metaAt(key) {
    var m = readSyncMeta()[key] || {};
    return Number(m.at) || 0;
  }

  function setMeta(key, at, dirty) {
    var m = readSyncMeta();
    var prev = m[key] || {};
    m[key] = { at: Number(at) || Date.now(), dirty: !!dirty, lastPushAt: prev.lastPushAt || 0 };
    writeSyncMeta(m);
  }

  // 개인 데이터 쓰기 → 저장 후 동기화 예약
  function pSet(key, value) {
    var ok = lsSet(key, value);
    if (ok) queueKeySave(key);
    return ok;
  }

  function pSetRaw(key, rawValue) {
    var ok = rawSet(key, rawValue);
    if (ok) queueKeySave(key);
    return ok;
  }

  function queueKeySave(key, immediate) {
    if (PERSONAL_KEYS.indexOf(key) < 0) return;
    setMeta(key, Date.now(), !!(account.userId && sb && useCloud()));
    updateAccountPill();
    if (!account.userId || !sb || !useCloud()) return;
    clearTimeout(account.saveTimers[key]);
    var run = function () {
      delete account.saveTimers[key];
      pushKey(key).catch(function (err) {
        console.warn("[SFD] 클라우드 저장 실패", key, err);
        account.lastError = errText(err);
        updateAccountPill();
      });
    };
    if (immediate) run();
    else account.saveTimers[key] = setTimeout(run, PUSH_DELAY_MS);
  }

  function errText(err) {
    if (!err) return "알 수 없는 오류";
    if (typeof err === "string") return err;
    return err.message || err.error_description || err.hint || "알 수 없는 오류";
  }

  function localValueFor(key) {
    var raw = rawGet(key);
    if (raw === null) return null;
    if (key === "sfd.licensePhoto") return raw;
    try { return JSON.parse(raw); } catch (e) { return raw; }
  }

  async function pushKey(key) {
    if (!account.userId || !sb || !useCloud()) return false;
    var raw = rawGet(key);
    if (raw !== null && raw.length > MAX_SYNC_BYTES) {
      account.lastError = "자격증 사진이 너무 커서 동기화하지 못했어요";
      updateAccountPill();
      return false;
    }
    var value = localValueFor(key);
    var at = metaAt(key) || Date.now();
    var res = await sb.from("user_state").upsert({
      user_id: account.userId,
      key: key,
      value: value,
      client_updated_at: at
    }, { onConflict: "user_id,key" });
    if (res.error) throw res.error;
    setMeta(key, at, false);
    account.lastSyncAt = Date.now();
    account.lastError = "";
    updateAccountPill();
    refreshAccountSheet();
    return true;
  }

  async function flushPendingSaves() {
    Object.keys(account.saveTimers).forEach(function (k) {
      clearTimeout(account.saveTimers[k]);
      delete account.saveTimers[k];
    });
    var meta = readSyncMeta();
    var pending = PERSONAL_KEYS.filter(function (k) { return meta[k] && meta[k].dirty; });
    for (var i = 0; i < pending.length; i++) {
      try { await pushKey(pending[i]); } catch (e) { console.warn("[SFD] 저장 실패", e); }
    }
    return pending.length;
  }

  function applyRemoteRow(key, value, at) {
    if (value === null || value === undefined) {
      rawRemove(key);
    } else if (key === "sfd.licensePhoto") {
      rawSet(key, String(value));
    } else {
      lsSet(key, value);
    }
    setMeta(key, Number(at) || Date.now(), false);
  }

  function recordKeyOf(item) {
    if (!item || typeof item !== "object") return "";
    return String(item.id || (item.disc + "|" + item.date + "|" + (item.createdAt || "")));
  }

  function sortRecords(key, list) {
    if (key === "sfd.history") {
      list.sort(function (a, b) { return String(b.at || "").localeCompare(String(a.at || "")); });
      return list.slice(0, 40);
    }
    list.sort(function (a, b) {
      var da = String(a.date || ""), db = String(b.date || "");
      if (da !== db) return db.localeCompare(da);
      return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
    return list;
  }

  function unionRecords(key, localList, remoteList) {
    var byId = {};
    var order = [];
    function add(item) {
      var id = recordKeyOf(item);
      if (!id) return false;
      if (byId[id]) return false;
      byId[id] = item;
      order.push(id);
      return true;
    }
    var addedFromRemote = 0;
    (Array.isArray(localList) ? localList : []).forEach(add);
    ( Array.isArray(remoteList) ? remoteList : []).forEach(function (item) {
      if (add(item)) addedFromRemote++;
    });
    var merged = order.map(function (id) { return byId[id]; });
    return { list: sortRecords(key, merged), addedFromRemote: addedFromRemote };
  }

  // 로그인 직후 · 지금 동기화 : 클라우드와 이 기기 값을 합칩니다.
  async function mergeAccountData(adoptLocal) {
    if (!account.userId || !sb || !useCloud()) return 0;
    var res = await sb.from("user_state").select("key,value,client_updated_at");
    if (res.error) throw res.error;
    var rows = {};
    (res.data || []).forEach(function (row) { rows[row.key] = row; });
    var changed = 0;

    for (var i = 0; i < PERSONAL_KEYS.length; i++) {
      var key = PERSONAL_KEYS[i];
      var row = rows[key] || null;
      var hasLocal = rawGet(key) !== null;
      if (!hasLocal && !row) continue;

      if (!hasLocal && row) {
        applyRemoteRow(key, row.value, Number(row.client_updated_at || 0));
        changed++;
        continue;
      }

      if (hasLocal && !row) {
        await pushKey(key);
        continue;
      }

      var remoteAt = Number(row.client_updated_at || 0);
      var localAt = metaAt(key);

      if (key === "sfd.history" || key === "sfd.logbook") {
        if (adoptLocal) {
          // 처음 로그인: 이 기기에서 쓰던 기록 + 클라우드 기록을 합칩니다 (유실 방지)
          var localList = localValueFor(key);
          var remoteList = Array.isArray(row.value) ? row.value : [];
          var merged = unionRecords(key, localList, remoteList);
          var mergedIds = merged.list.map(recordKeyOf).sort().join(",");
          var remoteIds = sortRecords(key, remoteList.slice()).map(recordKeyOf).sort().join(",");
          if (mergedIds !== remoteIds) {
            lsSet(key, merged.list);
            setMeta(key, Date.now(), true);
            changed++;
            await pushKey(key);
          }
          continue;
        }
        // 이후: 더 최근에 바뀐 목록을 따릅니다 (삭제도 함께 반영)
        if (remoteAt > localAt) {
          applyRemoteRow(key, row.value, remoteAt);
          changed++;
        } else if (localAt > remoteAt) {
          await pushKey(key);
        }
        continue;
      }

      if (!localAt && adoptLocal) {
        // 로그인 없이 이 기기에서 쓰던 값 → 이 기기 값 우선
        setMeta(key, Date.now(), true);
        await pushKey(key);
        continue;
      }

      if (remoteAt > localAt) {
        applyRemoteRow(key, row.value, remoteAt);
        changed++;
      } else if (localAt > remoteAt) {
        await pushKey(key);
      }
    }

    account.lastSyncAt = Date.now();
    account.lastError = "";
    updateAccountPill();
    return changed;
  }

  // 주기적 · 화면 복귀 시：바뀐 항목만 받아옵니다 (사진은 바뀌었을 때만 내려받음)
  async function pullChanged() {
    if (!account.userId || !sb || !useCloud() || account.syncing) return 0;
    account.syncing = true;
    updateAccountPill();
    var applied = 0;
    try {
      var heads = await sb.from("user_state").select("key,client_updated_at");
      if (heads.error) throw heads.error;
      var need = [];
      (heads.data || []).forEach(function (row) {
        if (PERSONAL_KEYS.indexOf(row.key) < 0) return;
        var meta = readSyncMeta()[row.key] || {};
        if (meta.dirty) return;
        if (Number(row.client_updated_at || 0) > (Number(meta.at) || 0)) need.push(row.key);
      });
      if (need.length) {
        var full = await sb.from("user_state").select("key,value,client_updated_at").in("key", need);
        if (full.error) throw full.error;
        (full.data || []).forEach(function (row) {
          applyRemoteRow(row.key, row.value, Number(row.client_updated_at || 0));
          applied++;
        });
        if (applied) reloadPersonalState();
      }
      account.lastSyncAt = Date.now();
      account.lastError = "";
    } catch (err) {
      account.lastError = errText(err);
      console.warn("[SFD] 동기화 실패", err);
    } finally {
      account.syncing = false;
      updateAccountPill();
      refreshAccountSheet();
    }
    return applied;
  }

  function reloadPersonalState() {
    try { loadPrefs(); } catch (e) { /* ignore */ }
    state.pb = prefs.pb;
    state.tableType = prefs.tableType;
    var h = lsGet("sfd.history", []);
    state.history = Array.isArray(h) ? h : [];
    var l = lsGet("sfd.logbook", []);
    state.logbook = Array.isArray(l) ? l : [];
    try { eqLoadPrefs(); } catch (e) { /* ignore */ }
    try { renderHome(); } catch (e) { /* ignore */ }
    try { renderBreath(); } catch (e) { /* ignore */ }
    try { renderLicenseVault(); } catch (e) { /* ignore */ }
    try { eqRenderValue(false); } catch (e) { /* ignore */ }
  }

  // 계정별 로컬 보관 ───────────────────────────────────────────
  function archivePersonalTo(owner) {
    if (!owner) return;
    PERSONAL_KEYS.forEach(function (k) {
      var raw = rawGet(k);
      if (raw === null) return;
      rawSet("sfd.u." + owner + "." + k, raw);
    });
    lsSet("sfd.u." + owner + ".meta", readSyncMeta());
  }

  function dropPersonalData() {
    PERSONAL_KEYS.forEach(function (k) { rawRemove(k); });
    writeSyncMeta({});
  }

  function restorePersonalFrom(owner) {
    if (!owner) return;
    PERSONAL_KEYS.forEach(function (k) {
      var raw = rawGet("sfd.u." + owner + "." + k);
      if (raw !== null) rawSet(k, raw);
    });
    var m = lsGet("sfd.u." + owner + ".meta", null);
    writeSyncMeta(m && typeof m === "object" ? m : {});
  }

  async function handleSessionChange(user) {
    if (account.signingOut) return;
    var uid = user && user.id ? String(user.id) : "";
    if (!uid) {
      if (account.userId) await endAccountSession(false);
      updateAccountPill();
      return;
    }
    if (account.userId === uid) {
      updateAccountPill();
      return;
    }

    account.userId = uid;
    account.email = String(user.email || "");
    updateAccountPill();

    var prevOwner = ownerOf();
    var adoptLocal = !prevOwner;
    try {
      if (prevOwner && prevOwner !== uid) {
        archivePersonalTo(prevOwner);
        dropPersonalData();
        restorePersonalFrom(uid);
      }
      setOwner(uid);
      if (prevOwner === uid) {
        // 같은 계정으로 다시 연 경우: 이 기기 값은 그대로 두고 바뀐 것만 맞춤
        await flushPendingSaves();
        await pullChanged();
      } else {
        await mergeAccountData(adoptLocal);
      }
      reloadPersonalState();
      startPullTimer();
      bindSyncListeners();
      if (account.announce) {
        account.announce = false;
        toast(account.email + " 계정으로 기록을 동기화했어요");
      }
    } catch (err) {
      account.lastError = errText(err);
      console.warn("[SFD] 로그인 동기화 실패", err);
      if (account.announce) {
        account.announce = false;
        toast("로그인은 됐지만 동기화에 문제가 있어요: " + errText(err));
      }
    }
    updateAccountPill();
    refreshAccountSheet();
    if (account.userId) {
      // 부팅에서 방금 받아온 신청 목록이 있으면 같은 요청을 한 번 더 보내지 않는다 (v1.7.1)
      if (state.registrationsAt && Date.now() - state.registrationsAt < 10000) refreshScheduleViews();
      else refreshRegistrations().then(function () { refreshScheduleViews(); }).catch(function () {});
      // 강사 초대받은 수업채팅 목록 (v1.8.13) — 명단이 바뀔 수 있으니 로그인 때마다 받아 온다
      refreshChatInvites().then(function () { refreshScheduleViews(); }).catch(function () {});
    }
    // 교육 화면은 eduLoad 가 새 데이터를 받은 뒤 한 번만 그린다 (v1.8.1).
    //  · 아직 아무것도 못 그린 상태(로그인 안내·불러오는 중)면 지금 그려 준다.
    //  · 이미 그려 둔 화면이면 eduLoad 끝의 renderEducation 이 바뀐 내용으로 다시 그린다.
    if (!edu.loaded) renderEducation();
    if (account.userId) eduLoad(true).catch(function () {});
    // 딥스테이션 서약서 — 연결된 예약과 내 제출 기록을 받아 두고, 작성할 것이 있으면 팝업을 띄운다 (v1.8.7)
    if (account.userId) {
      dsLoad(true).then(function () { dsMaybePopup(); }).catch(function () {});
    } else {
      dsReset();
    }
  }

  async function endAccountSession(reload) {
    stopPullTimer();
    Object.keys(account.saveTimers).forEach(function (k) {
      clearTimeout(account.saveTimers[k]);
      delete account.saveTimers[k];
    });
    var uid = account.userId || ownerOf();
    if (uid) archivePersonalTo(uid);
    dropPersonalData();
    setOwner("");
    account.userId = "";
    account.email = "";
    account.lastSyncAt = 0;
    account.lastError = "";
    state.chatInvites = {};
    state.chatInvitesAt = 0;
    updateAccountPill();
    if (reload) location.reload();
    else reloadPersonalState();
  }

  function startPullTimer() {
    stopPullTimer();
    account.pullTimer = setInterval(function () {
      if (document.visibilityState === "visible") {
        pullChanged().catch(function () { /* ignore */ });
      }
    }, PULL_EVERY_MS);
  }

  function stopPullTimer() {
    if (account.pullTimer) { clearInterval(account.pullTimer); account.pullTimer = null; }
  }

  function bindSyncListeners() {
    if (account.bound) return;
    account.bound = true;
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && account.userId) {
        pullChanged().catch(function () { /* ignore */ });
      }
    });
    window.addEventListener("focus", function () {
      if (account.userId) pullChanged().catch(function () { /* ignore */ });
    });
    window.addEventListener("online", function () {
      if (account.userId) pullChanged().catch(function () { /* ignore */ });
    });
    window.addEventListener("beforeunload", function () {
      if (account.userId) {
        flushPendingSaves().catch(function () { /* ignore */ });
      }
    });
  }

  async function syncNow() {
    if (!account.userId || !sb) return;
    try {
      await flushPendingSaves();
      var n = await mergeAccountData(false);
      account.lastSyncAt = Date.now();
      refreshAccountSheet();
      return n;
    } catch (err) {
      account.lastError = errText(err);
      throw err;
    }
  }

  // 표시 ──────────────────────────────────────────────────
  function updateAccountPill() {
    var btn = $("#accountOpenBtn");
    var dot = $("#accountDot");
    if (btn) {
      btn.classList.toggle("is-on", !!account.userId);
      btn.setAttribute("aria-label", account.userId ? "계정 · 동기화 켜짐" : "로그인 · 기기 동기화");
      btn.setAttribute("title", account.userId ? (account.email || "동기화 켜짐") : "로그인 · 기기 동기화");
    }
    if (dot) {
      dot.hidden = !account.userId;
      dot.classList.toggle("is-busy", !!account.syncing);
    }
  }

  function lastSyncText() {
    if (account.syncing) return "동기화 중…";
    if (account.lastError) return "확인 필요";
    if (!account.lastSyncAt) return "아직 없음";
    var d = new Date(account.lastSyncAt);
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + " 동기화됨";
  }

  function refreshAccountSheet() {
    var el = $("#accLastSync");
    if (el) el.textContent = lastSyncText();
    var note = $("#accSyncNote");
    if (note) {
      note.hidden = !account.lastError;
      note.textContent = account.lastError || "";
    }
  }

  function mapSchedule(row) {
    var title = row.title || "";
    var level = row.level || "";
    if (/투어/.test(title) && (!level || level === "기타")) level = "투어";
    return {
      id: row.id,
      title: title,
      class_date: String(row.class_date || row.date || "").slice(0, 10),
      start_time: String(row.start_time || "").slice(0, 5),
      end_time: row.end_time ? String(row.end_time).slice(0, 5) : "",
      location: row.location || "",
      level: level,
      capacity: row.capacity === null || row.capacity === undefined ? null : parseInt(row.capacity, 10),
      notes: row.notes || ""
    };
  }

  function mapRegistration(row) {
    return {
      id: row.id,
      schedule_id: row.schedule_id,
      user_id: row.user_id,
      name: row.name || "",
      created_at: row.created_at || ""
    };
  }

  function mapPost(row) {
    return {
      id: row.id,
      nickname: row.nickname || "익명",
      content: row.content || "",
      tag_date: row.tag_date ? String(row.tag_date).slice(0, 10) : "",
      tag_pool: row.tag_pool || "",
      author_token: row.author_token || "",
      avatar_url: row.avatar_url || "",
      created_at: row.created_at || new Date().toISOString()
    };
  }

  function mapComment(row) {
    return {
      id: row.id,
      post_id: row.post_id,
      nickname: row.nickname || "익명",
      content: row.content || "",
      created_at: row.created_at || new Date().toISOString()
    };
  }

  function sortSchedules(list) {
    return list.sort(function (a, b) {
      if (a.class_date === b.class_date) return String(a.start_time).localeCompare(String(b.start_time));
      return String(a.class_date).localeCompare(String(b.class_date));
    });
  }

  function localSchedules() {
    var list = lsGet("sfd.schedules", null);
    if (!Array.isArray(list)) return [];
    return sortSchedules(list.map(mapSchedule));
  }

  function saveLocalSchedules() {
    lsSet("sfd.schedules", state.schedules);
  }

  function localPosts() {
    var list = lsGet("sfd.posts", []);
    return Array.isArray(list) ? list.map(mapPost) : [];
  }

  function localComments() {
    var list = lsGet("sfd.comments", []);
    return Array.isArray(list) ? list.map(mapComment) : [];
  }

  function saveLocalPosts() { lsSet("sfd.posts", state.posts); }
  function saveLocalComments() { lsSet("sfd.comments", state.comments); }

  // ---------- 구글 `수업일정` 실시간 연동 (v1.8.4) ----------
  //   앱을 열거나 수업일정을 새로고침할 때 서버(Edge Function `gcal-sync`)가
  //   구글 `수업일정` 캘린더를 schedules 에 맞춰 둔다. 60초에 한 번만 부르고,
  //   부르지 못하거나 실패해도 앱은 지금 받아 둔 일정으로 그대로 움직인다.
  var GCAL_SYNC_COOLDOWN_MS = 60 * 1000;
  var GCAL_SYNC_TIMEOUT_MS = 8000;
  var gcalSyncAt = 0;
  var gcalSyncPromise = null;

  function gcalSyncUrl() {
    return String(CFG.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1/gcal-sync";
  }

  function gcalSync() {
    if (!cloudConfigured()) return Promise.resolve(false);
    if (gcalSyncPromise) return gcalSyncPromise;
    if (Date.now() - gcalSyncAt < GCAL_SYNC_COOLDOWN_MS) return Promise.resolve(false);
    gcalSyncAt = Date.now();

    var headers = { "Content-Type": "application/json" };
    if (CFG.SUPABASE_ANON_KEY) {
      headers.apikey = CFG.SUPABASE_ANON_KEY;
      headers.Authorization = "Bearer " + CFG.SUPABASE_ANON_KEY;
    }
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, GCAL_SYNC_TIMEOUT_MS) : null;

    gcalSyncPromise = fetch(gcalSyncUrl(), {
      method: "POST",
      headers: headers,
      body: "{}",
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) { return res.ok; })
      .catch(function () { return false; })
      .then(function (ok) {
        if (timer) clearTimeout(timer);
        gcalSyncPromise = null;
        return ok;
      });
    return gcalSyncPromise;
  }

  async function refreshSchedules(opts) {
    if (useCloud()) {
      if (!state.cloudReady) await ensureCloud();
      if (useCloud() && sb) {
        // 구글 `수업일정` 과 먼저 맞춘다. 실패해도 아래 조회는 그대로 진행한다.
        if (!(opts && opts.skipGcal)) {
          try { await gcalSync(); } catch (e) { console.warn("[SFD] 구글 수업일정 맞추기 실패", e); }
        }
        var res = await sb.from("schedules").select("*")
          .order("class_date", { ascending: true })
          .order("start_time", { ascending: true });
        if (res.error) throw res.error;
        state.schedules = (res.data || []).map(mapSchedule);
      } else {
        state.schedules = localSchedules();
      }
    } else {
      state.schedules = localSchedules();
    }
    sortSchedules(state.schedules);
    // silent — 인트로가 도는 동안 미리 받기만 하고 화면은 건드리지 않는다 (v1.7.13)
    if (!(opts && opts.silent)) refreshScheduleViews();
  }

  // 부팅 때 boot() 과 로그인 동기화가 거의 동시에 부르므로, 이미 받는 중이면 그 요청을 함께 기다린다 (v1.7.1)
  var regsPromise = null;

  async function refreshRegistrations() {
    if (!useCloud() || !sb) {
      state.registrations = [];
      return;
    }
    if (regsPromise) return regsPromise;
    regsPromise = (async function () {
      try {
        var res = await sb.from("schedule_registrations")
          .select("id,schedule_id,user_id,name,created_at")
          .order("created_at", { ascending: true });
        if (res.error) throw res.error;
        state.registrations = (res.data || []).map(mapRegistration);
        state.registrationsAt = Date.now();
      } finally {
        regsPromise = null;
      }
    })();
    return regsPromise;
  }

  async function refreshPosts(opts) {
    if (useCloud()) {
      if (!state.cloudReady) await ensureCloud();
      if (useCloud() && sb) {
        // 글과 댓글은 서로를 기다릴 이유가 없어 함께 보낸다 (v1.8.1).
        //  예전에는 게시글 응답이 끝난 뒤에야 댓글 요청이 출발해, 콜드 스타트에서 두 요청이
        //  왕복 두 번(약 0.5초)으로 이어졌다. 두 테이블은 서로 독립이라 병렬이 안전하다.
        var both = await Promise.all([
          sb.from("buddy_posts").select("*").order("created_at", { ascending: false }),
          sb.from("buddy_comments").select("*").order("created_at", { ascending: true })
        ]);
        var postsRes = both[0], commentsRes = both[1];
        if (postsRes.error) throw postsRes.error;
        state.posts = (postsRes.data || []).map(mapPost);
        if (commentsRes.error) throw commentsRes.error;
        state.comments = (commentsRes.data || []).map(mapComment);
      } else {
        state.posts = localPosts();
        state.comments = localComments();
      }
    } else {
      state.posts = localPosts();
      state.comments = localComments();
    }
    if (!(opts && opts.silent)) renderPosts();
  }

  async function saveScheduleRecord(payload, id) {
    if (useCloud()) {
      if (!sb) throw new Error("클라우드 연결이 준비되지 않았어요.");
      var res = await sb.rpc("upsert_schedule", {
        p_id: id || null,
        p_title: payload.title,
        p_class_date: payload.class_date,
        p_start_time: payload.start_time,
        p_end_time: payload.end_time || null,
        p_location: payload.location,
        p_level: payload.level,
        p_capacity: payload.capacity,
        p_notes: payload.notes || null
      });
      if (res.error) throw res.error;
    } else {
      if (id) {
        var found = null;
        state.schedules.forEach(function (s) { if (s.id === id) found = s; });
        if (found) {
          Object.keys(payload).forEach(function (k) { found[k] = payload[k]; });
        }
      } else {
        var row = mapSchedule(Object.assign({ id: uid() }, payload));
        state.schedules.push(row);
      }
      sortSchedules(state.schedules);
      saveLocalSchedules();
    }
    await refreshSchedules();
  }

  async function deleteScheduleRecord(id) {
    if (useCloud()) {
      var res = await sb.rpc("delete_schedule", { p_id: id });
      if (res.error) throw res.error;
      await refreshSchedules();
    } else {
      state.schedules = state.schedules.filter(function (s) { return s.id !== id; });
      saveLocalSchedules();
      renderCalendar();
      renderDay();
    }
  }

  async function addPostRecord(payload) {
    var data = Object.assign({ author_token: getClientToken() }, payload);
    if (useCloud()) {
      var res = await sb.from("buddy_posts").insert(data).select().single();
      if (res.error) throw res.error;
      await refreshPosts();
      return res.data;
    }
    var row = mapPost(Object.assign({ id: uid(), created_at: new Date().toISOString() }, data));
    state.posts.unshift(row);
    saveLocalPosts();
    renderPosts();
    return row;
  }

  async function updatePostRecord(id, payload) {
    var tok = getClientToken();
    var target = state.posts.filter(function (p) { return p.id === id; })[0];
    var isMine = !!(target && target.author_token && target.author_token === tok);
    if (!isMine && !state.isAdmin) {
      throw new Error("본인이 작성한 글만 수정할 수 있어요.");
    }
    if (useCloud()) {
      var res;
      if (isMine) {
        res = await sb.rpc("update_buddy_post", {
          p_id: id,
          p_token: tok,
          p_content: payload.content,
          p_tag_date: payload.tag_date || null,
          p_tag_pool: payload.tag_pool || null
        });
      } else {
        res = await sb.rpc("admin_update_buddy_post", {
          p_id: id,
          p_content: payload.content,
          p_tag_date: payload.tag_date || null,
          p_tag_pool: payload.tag_pool || null
        });
      }
      if (res.error) throw res.error;
      await refreshPosts();
      return;
    }
    target.content = payload.content;
    target.tag_date = payload.tag_date || "";
    target.tag_pool = payload.tag_pool || "";
    saveLocalPosts();
    renderPosts();
  }

  async function deletePostRecord(id) {
    var tok = getClientToken();
    var target = state.posts.filter(function (p) { return p.id === id; })[0];
    var isMine = !!(target && target.author_token && target.author_token === tok);
    if (!isMine && !state.isAdmin) throw new Error("본인이 작성한 글만 삭제할 수 있어요.");
    if (useCloud()) {
      var res;
      if (isMine) {
        res = await sb.rpc("delete_buddy_post", { p_id: id, p_token: tok });
      } else {
        res = await sb.rpc("admin_delete_buddy_post", {
          p_id: id
        });
      }
      if (res.error) throw res.error;
      await refreshPosts();
    } else {
      state.posts = state.posts.filter(function (p) { return p.id !== id; });
      state.comments = state.comments.filter(function (c) { return c.post_id !== id; });
      saveLocalPosts();
      saveLocalComments();
      renderPosts();
    }
  }

  async function syncProfileAvatarToPosts(avatarUrl) {
    var tok = getClientToken();
    var val = avatarUrl || "";
    if (useCloud()) {
      if (tok) {
        await sb.rpc("sync_my_avatar", { p_token: tok, p_avatar_url: val });
      }
      if (state.isAdmin) {
        await sb.rpc("admin_sync_brand_avatar", { p_avatar_url: val });
      }
      await refreshPosts();
      return;
    }
    var changed = false;
    state.posts.forEach(function (p) {
      if ((tok && p.author_token === tok) || (state.isAdmin && p.nickname === "선데이프리다이빙")) {
        p.avatar_url = val;
        changed = true;
      }
    });
    if (changed) {
      saveLocalPosts();
      renderPosts();
    }
  }

  async function addCommentRecord(payload) {
    if (useCloud()) {
      var res = await sb.from("buddy_comments").insert(payload).select().single();
      if (res.error) throw res.error;
      await refreshPosts();
      return res.data;
    }
    var row = mapComment(Object.assign({ id: uid(), created_at: new Date().toISOString() }, payload));
    state.comments.push(row);
    saveLocalComments();
    renderPosts();
    return row;
  }

  async function deleteCommentRecord(id) {
    if (!state.isAdmin) throw new Error("관리자만 삭제할 수 있어요.");
    if (useCloud()) {
      var res = await sb.rpc("admin_delete_buddy_comment", {
        p_id: id
      });
      if (res.error) throw res.error;
      await refreshPosts();
    } else {
      state.comments = state.comments.filter(function (c) { return c.id !== id; });
      saveLocalComments();
      renderPosts();
    }
  }

  // ---------- 샘플 데이터 ----------
  function seedIfNeeded() {
    lsSet("sfd.seeded", true);
    if (!Array.isArray(lsGet("sfd.schedules", null))) lsSet("sfd.schedules", []);
    if (!Array.isArray(lsGet("sfd.posts", null))) lsSet("sfd.posts", []);
    if (!Array.isArray(lsGet("sfd.comments", null))) lsSet("sfd.comments", []);
  }

  // ---------- 토스트 / 시트 ----------
  var toastEl = $("#toast");
  var toastTimer = null;

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-show"); }, 2300);
  }

  var sheetEl = $("#sheet");
  var sheetBodyEl = $("#sheetBody");
  var sheetTitleEl = $("#sheetTitle");
  // ---------- 배경 스크롤 잠금 (v1.8.8) ----------
  //  전체 화면 팝업·시트를 열 때 뒤 화면이 같이 스크롤되지 않도록 body 를 잠근다.
  //  body{overflow:hidden} 만으로는 아이폰 Safari(PWA)에서 뒤 화면이 따라 움직여서,
  //  iOS 에서는 잠글 때의 스크롤 위치에 body 를 position:fixed 로 고정했다가 풀 때 그 자리로 되돌린다.
  //  겹쳐 열리는 경우(시트 위 서약서 팝업 등)를 세어 두었다가 모두 닫혔을 때만 푼다.
  var scrollLock = { depth: 0, y: 0, pinned: false };

  function isIOSWebKit() {
    var ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
  }

  function lockScroll() {
    scrollLock.depth++;
    if (scrollLock.depth > 1) return;
    var body = document.body;
    var root = document.documentElement;
    scrollLock.y = window.pageYOffset || root.scrollTop || 0;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.classList.add("is-locked");
    if (isIOSWebKit()) {
      body.style.position = "fixed";
      body.style.top = (-scrollLock.y) + "px";
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
      scrollLock.pinned = true;
    }
  }

  function unlockScroll() {
    if (scrollLock.depth <= 0) return;
    scrollLock.depth--;
    if (scrollLock.depth > 0) return;
    var body = document.body;
    var root = document.documentElement;
    body.classList.remove("is-locked");
    body.style.overflow = "";
    root.style.overflow = "";
    if (scrollLock.pinned) {
      var y = scrollLock.y;
      body.style.position = "";
      body.style.top = "";
      body.style.left = "";
      body.style.right = "";
      body.style.width = "";
      scrollLock.pinned = false;
      scrollLock.y = 0;
      window.scrollTo(0, y);
    }
  }

  var backdropEl = $("#sheetBackdrop");
  var sheetHideTimer = null;
  var sheetCleanupFn = null;

  function openSheet(title, html) {
    if (typeof sheetCleanupFn === "function") {
      try { sheetCleanupFn(); } catch (err) {}
      sheetCleanupFn = null;
    }
    clearTimeout(sheetHideTimer);
    sheetTitleEl.textContent = title;
    sheetBodyEl.innerHTML = html;
    sheetBodyEl.scrollTop = 0;
    sheetEl.hidden = false;
    backdropEl.hidden = false;
    lockScroll();
    requestAnimationFrame(function () {
      sheetEl.classList.add("is-open");
      backdropEl.classList.add("is-open");
    });
  }

  function closeSheet() {
    if (typeof sheetCleanupFn === "function") {
      try { sheetCleanupFn(); } catch (err) {}
      sheetCleanupFn = null;
    }
    sheetEl.classList.remove("is-open");
    backdropEl.classList.remove("is-open");
    unlockScroll();
    clearTimeout(sheetHideTimer);
    sheetHideTimer = setTimeout(function () {
      sheetEl.hidden = true;
      backdropEl.hidden = true;
      sheetBodyEl.innerHTML = "";
    }, 380);
  }

  // =========================================================
  //  단톡방 (v1.8.9) — 전체 단톡방 + 세션별 임시 단톡방
  //   · 전체 : chat_rooms.room_type = 'global' (로그인한 교육생·강사 모두)
  //   · 세션 : 일정마다 1개 — ensure_session_chat_room(schedule_id) 로 자동 생성
  //   · v1.8.16 — 수업이 끝나도(closes_at 지나도) 계속 쓸 수 있다(상시 열림).
  //     방을 없애는 건 강사(대표님)가 채팅 화면 상단 '삭제'를 누를 때만.
  //   · iOS Safari PWA 키보드 : Visual Viewport API 로 화면 높이·위치를 맞춘다
  // =========================================================
  var chatScreenEl = $("#chatScreen");
  var chatScrollEl = $("#chatScroll");
  var chatListEl = $("#chatList");
  var chatEmptyEl = $("#chatEmpty");
  var chatTitleEl = $("#chatTitle");
  var chatSubEl = $("#chatSub");
  var chatStateEl = $("#chatState");
  var chatFormEl = $("#chatForm");
  var chatInputEl = $("#chatInput");
  var chatSendBtnEl = $("#chatSendBtn");
  var chatReadonlyEl = $("#chatReadonly");
  var chatCloseBtn = $("#chatCloseBtn");
  var chatInviteBtnEl = $("#chatInviteBtn");
  var chatDelRoomBtnEl = $("#chatDelRoomBtn");

  var chat = {
    open: false,
    room: null,
    messages: [],
    ids: {},
    channel: null,
    pollTimer: null,
    closeTimer: null,
    sending: false,
    waiting: false,
    deleting: false,
    lastId: 0,
    vvBound: false
  };

  // v1.8.16 — 수업이 끝나도(closes_at 지나도) 수업채팅은 계속 열려 있다. 읽기 전용으로 바뀌지 않는다.
  function chatIsClosed(room) {
    return false;
  }

  function sessionChatHtml(s) {
    return '<div class="event-chat-row">'
      + '<button type="button" class="session-chat-btn" data-act="chat" data-id="' + esc(s.id) + '">'
      + '<span class="sc-icon" aria-hidden="true">💬</span>'
      + '<span class="sc-label">수업채팅</span>'
      + '</button>'
      + '</div>';
  }

  function chatFmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  function chatFmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + WEEK[d.getDay()] + "요일";
  }

  function chatMyName() {
    return String(prefs.nickname || "").trim();
  }

  // 채팅 화면 머리말 제목 — 같은 슬롯으로 묶인 방이면 일정들에서 만든 합친 제목을 보여 준다 (v1.8.18)
  function chatRoomTitle(room) {
    if (!room) return "수업채팅";
    if (room.room_type === "global") return "단체채팅";
    var g = chatGroupOf(room.schedule_id);
    if (g && g.members.length > 1) return g.title;
    return room.title || "수업채팅";
  }

  // 머리말 제목은 두 줄 — ① '14:00 딥스 · 개인트레이닝·자율연습' ② 참가자 이름(작은 글씨)
  //  좁은 휴대폰 머리말에서도 묶인 수업 종류와 참가자가 보이도록 나눠 넣는다.
  function chatSetTitle(room) {
    if (!chatTitleEl) return;
    var g = room && room.room_type !== "global" ? chatGroupOf(room.schedule_id) : null;
    if (g && g.members.length > 1) {
      chatTitleEl.innerHTML = '<span class="ct-main">' + esc(g.head) + '</span>'
        + (g.names && g.names.length ? '<span class="ct-names">' + esc(g.names.join(", ")) + '</span>' : "");
      chatTitleEl.classList.add("chat-title-merged");
      return;
    }
    chatTitleEl.classList.remove("chat-title-merged");
    chatTitleEl.textContent = chatRoomTitle(room);
  }

  function chatUpdateChrome() {
    var room = chat.room;
    if (!room) return;
    // 강사 전용 — 수업채팅방 상단의 '회원 초대'(v1.8.13) · '삭제'(v1.8.16) 버튼
    if (chatInviteBtnEl) chatInviteBtnEl.hidden = !(isAdminView() && room.room_type === "session" && room.schedule_id);
    if (chatDelRoomBtnEl) chatDelRoomBtnEl.hidden = !(isAdminView() && room.room_type === "session");
    chatSetTitle(room);
    if (room.room_type === "global") {
      chatSubEl.textContent = "교육생 · 강사 모두 함께하는 단체채팅";
    } else {
      var bits = [];
      if (room.session_date) bits.push(longDate(room.session_date));
      if (room.time_text) bits.push(room.time_text);
      if (room.location) bits.push(room.location);
      chatSubEl.textContent = bits.join(" · ");
    }
    // v1.8.16 — 수업이 끝나도 읽기 전용으로 바뀌지 않는다(항상 입력창 열림)
    if (room.room_type === "session") {
      chatStateEl.textContent = "열림";
      chatStateEl.className = "doc-top-state is-open";
    } else {
      chatStateEl.textContent = "단체채팅";
      chatStateEl.className = "doc-top-state is-open";
    }
    if (chatFormEl) chatFormEl.hidden = false;
    if (chatReadonlyEl) chatReadonlyEl.hidden = true;
  }

  // ---------- 채팅 화면 앞단 (v1.8.10) — 단체채팅 · 내 수업채팅 ----------
  //  · 채팅 탭은 단체채팅이 기본 화면이고, 버디찾기는 '버디찾기' 세그먼트로 내려감
  //  · 수업채팅 목록은 내가 참여하는 수업만 — DB(chat_room_readable) 참여자 규칙을 화면용으로 옮긴 것
  var chatSegEl = $("#chatSeg");
  var chatPaneEl = $("#chatPane");
  var buddyPaneEl = $("#buddyPane");
  var classChatListEl = $("#classChatList");
  var classChatEmptyEl = $("#classChatEmpty");
  var classChatAllBtn = $("#classChatAllBtn");
  var chatLobby = { seg: "chat" };

  function setChatSeg(seg) {
    seg = seg === "buddy" ? "buddy" : "chat";
    chatLobby.seg = seg;
    if (chatPaneEl) chatPaneEl.hidden = seg !== "chat";
    if (buddyPaneEl) buddyPaneEl.hidden = seg !== "buddy";
    if (chatSegEl) {
      $$(".chat-seg-btn", chatSegEl).forEach(function (b) {
        var on = b.getAttribute("data-chat-seg") === seg;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
    if (seg === "chat") renderChatLobby();
  }

  function chatMyNameKey() {
    return nameKey(String(prefs.nickname || "").trim());
  }

  // ---------- 같은 날짜·시간·장소 수업채팅 묶음 (v1.8.18) ----------
  //  · 달력·일정 목록은 지금처럼 수업과 자율연습이 따로 나뉘어 있어도,
  //    같은 날짜 + 같은 시작 시각 + 같은 장소(미정·빈 값 제외)면 수업채팅은 한 방으로 묶는다.
  //  · 예) 12/30 14:00 딥스테이션 '개인트레이닝 암갈란님' + '자율연습 마랄, 유지운, 박인옥님'
  //        → 한 채팅방 '14:00 딥스 · 개인트레이닝·자율연습 (암갈란, 마랄, 유지운, 박인옥)'
  //  · DB(migration-v1.8.18.sql)의 chat_location_key() / chat_slot_key() 와 같은 규칙이다.
  function chatLocationKey(loc) {
    var raw = String(loc || "").replace(/\s+/g, " ").trim();
    if (!raw) return "";
    if (/^미정/.test(raw)) return "";
    var low = raw.toLowerCase();
    if (low === "딥스" || low === "딥스테이션" || low === "deepstation") return "딥스테이션";
    if (low === "잠실" || low === "잠실 제1수영장 다이빙풀" || low === "잠실제1수영장다이빙풀") return "잠실";
    if (low === "k26") return "K26";
    return low;
  }

  function chatSlotKey(s) {
    if (!s) return "";
    var d = String(s.class_date || "").slice(0, 10);
    var t = String(s.start_time || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return "";
    var lk = chatLocationKey(s.location);
    if (!lk) return "";
    return d + "|" + t + "|" + lk;
  }

  function chatPlaceShort(loc) {
    var lk = chatLocationKey(loc);
    if (lk === "딥스테이션") return "딥스";
    if (lk === "잠실") return "잠실";
    if (lk === "K26") return "K26";
    return String(loc || "").replace(/\s+/g, " ").trim();
  }

  function chatGroupSort(a, b) {
    var ta = String(a.title || ""), tb = String(b.title || "");
    if (ta !== tb) {
      try {
        var c = ta.localeCompare(tb, "ko");
        if (c) return c;
      } catch (e) { /* ignore */ }
      return ta < tb ? -1 : 1;
    }
    return String(a.id).localeCompare(String(b.id));
  }

  // 묶음 제목에 넣을 종류 — 예: 개인트레이닝 · 자율연습 · AIDA2 · 체험
  function chatGroupKind(s) {
    var lv = String(s.level || "").trim();
    var title = String(s.title || "");
    if (lv === "트레이닝" && /개인\s*트레이닝/.test(title)) return "개인트레이닝";
    if (lv && lv !== "기타" && lv !== "투어") return lv;
    var t = title.replace(/^\s*\d{1,2}\s*[:：]\s*\d{2}\s*/, "").trim();
    ["딥스테이션", "딥스", "잠실 제1수영장 다이빙풀", "잠실", "K26"].forEach(function (w) {
      if (t.indexOf(w) === 0) t = t.slice(w.length).trim();
    });
    var first = t.split(/\s+/)[0] || "";
    first = first.replace(/\(.*$/, "");
    return first || "수업";
  }

  // 묶인 일정들의 합친 제목 — '14:00 딥스 · 개인트레이닝·자율연습 (암갈란, 마랄, 유지운, 박인옥)'
  //   head  : 참가자 이름을 뺀 앞부분 ('14:00 딥스 · 개인트레이닝·자율연습')
  //   names : 참가자 이름 목록 (제목 이름 + 앱 신청자, 중복은 하나만)
  //   title : 저장·목록에 쓰는 합친 제목 (80자 이내)
  function chatGroupParts(members) {
    if (!members || !members.length) return { title: "", head: "", names: [] };
    if (members.length === 1) {
      var only = members[0].title || "수업채팅";
      return { title: only, head: only, names: [] };
    }
    var first = members[0];
    var kinds = [];
    var names = [];
    var seen = {};
    members.forEach(function (s) {
      var k = chatGroupKind(s);
      if (k && kinds.indexOf(k) < 0) kinds.push(k);
      headcountOf(s).list.forEach(function (p) {
        var n = String(p.name || "").trim();
        var key = nameKey(n);
        if (!n || !key || seen[key]) return;
        seen[key] = true;
        names.push(n);
      });
    });
    var base = [String(first.start_time || "").trim(), chatPlaceShort(first.location)].filter(Boolean).join(" ");
    var mid = kinds.length ? (base ? base + " · " : "") + kinds.join("·") : base;
    if (!mid) mid = "수업채팅";
    var head = mid.slice(0, 80);
    if (!names.length) return { title: head, head: head, names: [] };
    var full = head + " (" + names.join(", ") + ")";
    if (full.length <= 80) return { title: full, head: head, names: names };
    // 이름이 너무 많아 80자를 넘으면 들어가는 만큼만 괄호에 넣는다
    var part = [];
    for (var i = 0; i < names.length; i++) {
      var trial = head + " (" + part.concat([names[i]]).join(", ") + ")";
      if (trial.length > 80) break;
      part.push(names[i]);
    }
    var out = part.length ? head + " (" + part.join(", ") + ")" : head;
    return { title: out.slice(0, 80), head: head, names: part.length ? part : names };
  }

  // 일정 목록을 슬롯별로 묶어 둔 색인 — state.schedules 가 새로 받아지면 다시 만든다
  var chatGroupCache = { src: null, len: -1, byId: {}, list: [] };

  function chatGroupIndex() {
    var list = state.schedules || [];
    if (chatGroupCache.src === list && chatGroupCache.len === list.length) return chatGroupCache;
    var byKey = {};
    var groups = [];
    list.forEach(function (s) {
      var k = chatSlotKey(s);
      if (!k) { groups.push([s]); return; }
      if (!byKey[k]) { byKey[k] = []; groups.push(byKey[k]); }
      byKey[k].push(s);
    });
    var next = { src: list, len: list.length, byId: {}, list: [] };
    groups.forEach(function (members) {
      members.sort(chatGroupSort);
      var parts = chatGroupParts(members);
      var g = {
        key: chatSlotKey(members[0]),
        members: members,
        anchor: members[0],
        class_date: members[0].class_date,
        start_time: members[0].start_time,
        end_time: members[0].end_time || "",
        location: members[0].location,
        title: parts.title,
        head: parts.head,
        names: parts.names
      };
      next.list.push(g);
      members.forEach(function (s) { next.byId[String(s.id)] = g; });
    });
    next.list.sort(function (a, b) {
      if (a.class_date !== b.class_date) return String(a.class_date).localeCompare(String(b.class_date));
      if (a.start_time !== b.start_time) return String(a.start_time).localeCompare(String(b.start_time));
      return String(a.title).localeCompare(String(b.title), "ko");
    });
    chatGroupCache = next;
    return next;
  }

  function chatGroupOf(scheduleId) {
    if (!scheduleId) return null;
    return chatGroupIndex().byId[String(scheduleId)] || null;
  }

  // 내가 들어갈 수 있는 수업채팅인지 (v1.8.18)
  //  · 강사(관리자)는 모든 수업채팅
  //  · 교육생은 같은 날짜·시간·장소로 묶인 일정 중 하나에라도
  //    ① 앱으로 수업 신청(schedule_registrations) ② 일정 제목에 내 이름(확정 수강생)
  //    ③ 강사가 초대(chat_room_invites) 중 하나일 때만
  //  · 참여자가 아닌 수업은 채팅 탭 목록에도, 수업일정 카드의 수업채팅 버튼에도 그리지 않는다(renderDay).
  //  · 수업이 끝난 뒤에도 참여자·초대받은 사람·강사는 그대로 쓰고 볼 수 있다(v1.8.16).
  function isChatInvited(scheduleId) {
    return !!(scheduleId && state.chatInvites[String(scheduleId)]);
  }

  function isMyChatParticipant(s) {
    if (!s) return false;
    if (state.isAdmin) return true;
    if (!account.userId) return false;
    if (isChatInvited(s.id)) return true;
    if (myRegistration(s.id)) return true;
    var head = headcountOf(s);
    if (head.list.some(function (p) { return p.isMine; })) return true;
    var my = chatMyNameKey();
    if (!my) return false;
    return head.titleNames.some(function (n) { return nameKey(n) === my; });
  }

  function isMyChatSession(s) {
    if (!s) return false;
    if (state.isAdmin) return true;
    if (!account.userId) return false;
    var g = chatGroupOf(s.id);
    var members = g ? g.members : [s];
    return members.some(isMyChatParticipant);
  }

  // 내가 강사 초대를 받은 일정 목록 (v1.8.13) — chat_room_invites 는 본인 행만 읽힌다(RLS)
  var chatInvitesPromise = null;
  async function refreshChatInvites() {
    if (!useCloud() || !sb || !account.userId) {
      state.chatInvites = {};
      state.chatInvitesAt = 0;
      return;
    }
    if (chatInvitesPromise) return chatInvitesPromise;
    chatInvitesPromise = (async function () {
      try {
        var res = await sb.from("chat_room_invites")
          .select("schedule_id,user_id")
          .eq("user_id", account.userId);
        if (res.error) throw res.error;
        var map = {};
        (res.data || []).forEach(function (row) {
          if (row && row.schedule_id) map[String(row.schedule_id)] = true;
        });
        state.chatInvites = map;
        state.chatInvitesReady = true;
        state.chatInvitesAt = Date.now();
      } catch (err) {
        // migration-v1.8.13.sql 을 아직 적용하지 않아 테이블이 없을 때 등 — 초대 없음으로 동작한다
        state.chatInvites = {};
        state.chatInvitesReady = false;
        console.warn("[SFD] 수업채팅 초대 목록을 불러오지 못했습니다:", errText(err));
      } finally {
        chatInvitesPromise = null;
      }
    })();
    return chatInvitesPromise;
  }

  // 내 수업채팅 목록 — 같은 날짜·시간·장소의 일정들은 한 묶음(한 줄)으로 센다.
  function myChatGroups() {
    // 일정이 460건 넘어서 매번 전부 이름 판독하지 않는다 — 예정된 수업 + 최근 지난 수업 30건만 본다.
    var today = todayKey();
    var upcoming = [];
    var past = [];
    chatGroupIndex().list.forEach(function (g) {
      var d = String(g.class_date || "");
      if (!d) return;
      if (!g.members.some(isMyChatSession)) return;
      (d >= today ? upcoming : past).push(g);
    });
    return upcoming.concat(past.slice(-30));
  }

  function chatLobbyRowHtml(g) {
    var time = String(g.start_time || "").trim();
    if (g.end_time) time += " – " + String(g.end_time).trim();
    var bits = [];
    if (time) bits.push(time);
    if (g.location) bits.push(g.location);
    return '<button type="button" class="class-chat-row' + (g.members.length > 1 ? " is-merged" : "") + '" data-act="chat" data-id="' + esc(g.anchor.id) + '">'
      + '<span class="cc-when">' + esc(shortDate(g.class_date)) + '</span>'
      + '<span class="cc-main">'
      + '<b class="cc-title">' + esc(g.title || "수업") + '</b>'
      + '<span class="cc-meta">' + esc(bits.join(" · "))
      + '</span>'
      + '</span>'
      + '<span class="cc-go" aria-hidden="true">›</span>'
      + '</button>';
  }

  function renderChatLobby() {
    if (!classChatListEl) return;
    if (!account.userId) {
      classChatListEl.innerHTML = "";
      if (classChatEmptyEl) {
        classChatEmptyEl.hidden = false;
        classChatEmptyEl.innerHTML = '로그인하면 단체채팅·수업채팅을 쓸 수 있어요. '
          + '<button type="button" class="link-btn" data-chat-signin>로그인</button>';
      }
      return;
    }
    var today = todayKey();
    var mine = myChatGroups();
    var upcoming = mine.filter(function (g) { return String(g.class_date || "") >= today; }).slice(0, 12);
    var past = mine.filter(function (g) { return String(g.class_date || "") < today; });
    past = past.slice(Math.max(0, past.length - 3)).reverse();

    var html = "";
    upcoming.forEach(function (g) { html += chatLobbyRowHtml(g); });
    if (past.length) {
      html += '<p class="cc-group">지난 수업</p>';
      past.forEach(function (g) { html += chatLobbyRowHtml(g); });
    }
    classChatListEl.innerHTML = html;
    if (classChatEmptyEl) {
      if (!upcoming.length && !past.length) {
        classChatEmptyEl.hidden = false;
        classChatEmptyEl.textContent = "참여 중인 수업이 없어요. 수업일정에서 신청하면 수업채팅이 열려요.";
      } else {
        classChatEmptyEl.hidden = true;
        classChatEmptyEl.innerHTML = "";
      }
    }
  }

  function chatRowHtml(m) {
    var mine = !!(m.user_id && account.userId && String(m.user_id) === String(account.userId));
    var name = esc(m.sender_name || "익명");
    var adminBadge = m.is_admin ? '<span class="chat-admin-badge">강사</span>' : "";
    // v1.8.20 — 삭제 버튼은 내가 보낸 메시지에만 붙인다. 남의 메시지에는 강사 화면에서도 뜨지 않는다.
    //  (강사가 수업채팅방 자체를 지우는 버튼은 머리말의 '삭제' — chatDelRoomBtnEl, v1.8.16 그대로)
    var delBtn = mine
      ? '<button type="button" class="chat-del-btn" data-chat-del="' + esc(String(m.id)) + '" aria-label="내 메시지 삭제">삭제</button>'
      : "";
    return '<div class="chat-row' + (mine ? " is-mine" : "") + '" data-msg-id="' + esc(String(m.id)) + '">'
      + '<div class="chat-item">'
      + '<div class="chat-meta">'
      + (mine ? "" : '<b class="chat-name">' + name + '</b>' + adminBadge)
      + (mine ? adminBadge : "")
      + '<span class="chat-time">' + esc(chatFmtTime(m.created_at)) + '</span>'
      + delBtn
      + '</div>'
      + '<div class="chat-bubble">' + esc(m.body) + '</div>'
      + '</div>'
      + '</div>';
  }

  function renderChatMessages() {
    if (!chatListEl) return;
    var list = chat.messages.slice().sort(function (a, b) {
      var ta = new Date(a.created_at).getTime() || 0;
      var tb = new Date(b.created_at).getTime() || 0;
      if (ta !== tb) return ta - tb;
      return Number(a.id) - Number(b.id);
    });
    var html = "";
    var lastDay = "";
    list.forEach(function (m) {
      var d = new Date(m.created_at);
      var day = isNaN(d.getTime()) ? "" : (d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()));
      if (day && day !== lastDay) {
        html += '<div class="chat-day"><span>' + esc(chatFmtDate(m.created_at)) + '</span></div>';
        lastDay = day;
      }
      html += chatRowHtml(m);
    });
    chatListEl.innerHTML = html;
    if (chatEmptyEl) chatEmptyEl.hidden = list.length > 0;
  }

  function chatScrollBottom() {
    if (!chatScrollEl) return;
    requestAnimationFrame(function () {
      try { chatScrollEl.scrollTop = chatScrollEl.scrollHeight; } catch (e) {}
    });
  }

  function chatAddMessage(m, opts) {
    if (!m || m.id === undefined || m.id === null) return;
    var key = String(m.id);
    if (chat.ids[key]) return;
    chat.ids[key] = true;
    chat.messages.push(m);
    var n = Number(m.id);
    if (!isNaN(n) && n > chat.lastId) chat.lastId = n;
    renderChatMessages();
    if (!opts || opts.scroll !== false) chatScrollBottom();
  }

  function chatRemoveLocal(id) {
    var key = String(id);
    if (!chat.ids[key]) return;
    delete chat.ids[key];
    chat.messages = chat.messages.filter(function (m) { return String(m.id) !== key; });
    renderChatMessages();
  }

  async function chatLoad(roomId) {
    var res = await sb.from("chat_messages")
      .select("id,room_id,user_id,sender_name,is_admin,body,created_at")
      .eq("room_id", roomId)
      .order("id", { ascending: false })
      .limit(200);
    if (res.error) throw res.error;
    var rows = (res.data || []).slice().reverse();
    chat.messages = [];
    chat.ids = {};
    chat.lastId = 0;
    rows.forEach(function (m) {
      chat.ids[String(m.id)] = true;
      chat.messages.push(m);
      var n = Number(m.id);
      if (!isNaN(n) && n > chat.lastId) chat.lastId = n;
    });
    renderChatMessages();
    chatScrollBottom();
  }

  // 실시간 채널이 끊겼을 때를 대비한 가벼운 보충 조회 (5초)
  async function chatPollOnce() {
    if (!chat.open || !chat.room || !sb) return;
    try {
      var res = await sb.from("chat_messages")
        .select("id,room_id,user_id,sender_name,is_admin,body,created_at")
        .eq("room_id", chat.room.id)
        .gt("id", chat.lastId)
        .order("id", { ascending: true })
        .limit(100);
      if (res.error || !res.data || !res.data.length) return;
      var added = 0;
      res.data.forEach(function (m) {
        var before = chat.messages.length;
        chatAddMessage(m, { scroll: false });
        if (chat.messages.length > before) added++;
      });
      if (added) chatScrollBottom();
    } catch (e) { /* ignore */ }
  }

  function chatUnsubscribe() {
    if (chat.channel && sb) {
      try { sb.removeChannel(chat.channel); } catch (e) { /* ignore */ }
    }
    chat.channel = null;
  }

  function chatSubscribe(roomId) {
    chatUnsubscribe();
    if (!sb || !sb.channel) return;
    try {
      chat.channel = sb.channel("sfd-chat-" + roomId)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter: "room_id=eq." + roomId }, function (payload) {
          if (payload && payload.new && String(payload.new.room_id) === String(roomId)) {
            chatAddMessage(payload.new);
          }
        })
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_messages", filter: "room_id=eq." + roomId }, function (payload) {
          var old = payload && payload.old ? payload.old : null;
          if (old && old.id !== undefined && old.id !== null) chatRemoveLocal(old.id);
          else if (chat.open && chat.room) chatLoad(chat.room.id).catch(function () {});
        })
        .subscribe(function (status) {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.warn("[SFD] 단톡 실시간 연결 상태:", status);
          }
        });
    } catch (e) {
      console.warn("[SFD] 단톡 실시간 연결 실패", e);
    }
  }

  // iOS Safari PWA — 키보드가 올라오면 Visual Viewport 높이에 맞춰 전체 화면을 줄인다
  function chatSyncViewport() {
    if (!chatScreenEl || !chat.open) return;
    var vv = window.visualViewport;
    var h = vv ? Math.round(vv.height) : window.innerHeight;
    var top = vv ? Math.round(vv.offsetTop) : 0;
    chatScreenEl.style.height = h + "px";
    chatScreenEl.style.top = Math.max(0, top) + "px";
    chatScreenEl.style.bottom = "auto";
    chatScrollBottom();
  }

  function chatBindViewport(on) {
    var vv = window.visualViewport;
    if (!vv) return;
    if (on && !chat.vvBound) {
      vv.addEventListener("resize", chatSyncViewport);
      vv.addEventListener("scroll", chatSyncViewport);
      window.addEventListener("orientationchange", chatSyncViewport);
      chat.vvBound = true;
    } else if (!on && chat.vvBound) {
      vv.removeEventListener("resize", chatSyncViewport);
      vv.removeEventListener("scroll", chatSyncViewport);
      window.removeEventListener("orientationchange", chatSyncViewport);
      chat.vvBound = false;
    }
  }

  function chatAutoGrow() {
    if (!chatInputEl) return;
    chatInputEl.style.height = "auto";
    var h = Math.min(120, Math.max(24, chatInputEl.scrollHeight));
    chatInputEl.style.height = h + "px";
  }

  async function openChatRoom(roomId) {
    if (!roomId) { toast("채팅방을 열지 못했어요."); return; }
    if (!useCloud() || !sb) { toast("인터넷 연결이 필요해요."); return; }
    if (!account.userId) { toast("로그인하면 채팅에 들어갈 수 있어요"); openAccountSheet("signin"); return; }

    var res = await sb.from("chat_rooms").select("*").eq("id", roomId).single();
    if (res.error || !res.data) {
      console.error(res.error);
      toast("채팅방에 들어갈 수 없어요: " + errText(res.error || "방을 찾지 못했어요"));
      return;
    }

    chat.room = res.data;
    chat.messages = [];
    chat.ids = {};
    chat.lastId = 0;
    chat.open = true;
    if (chatListEl) chatListEl.innerHTML = "";
    if (chatEmptyEl) chatEmptyEl.hidden = true;
    chatUpdateChrome();
    chatScreenEl.hidden = false;
    lockScroll();
    chatBindViewport(true);
    chatSyncViewport();

    try {
      await chatLoad(roomId);
    } catch (err) {
      console.error(err);
      toast("메시지를 불러오지 못했어요: " + errText(err));
    }
    chatSubscribe(roomId);
    clearInterval(chat.pollTimer);
    chat.pollTimer = setInterval(chatPollOnce, 5000);
    clearInterval(chat.closeTimer);
    chat.closeTimer = setInterval(async function () {
      if (!chat.open || !chat.room) return;
      // 방 제목·장소가 바뀌었거나 방이 지워졌는지 15초마다 최신 방 정보를 다시 읽는다
      var rid = chat.room.id;
      try {
        var rr = await sb.from("chat_rooms").select("*").eq("id", rid).maybeSingle();
        if (chat.open && chat.room && String(chat.room.id) === String(rid)) {
          if (!rr.data) { closeChat(); toast("삭제된 채팅방이에요."); return; }
          chat.room = rr.data;
        }
      } catch (e) { /* ignore */ }
      chatUpdateChrome();
    }, 15000);
  }

  async function openGlobalChat() {
    if (!useCloud() || !sb) { toast("인터넷 연결이 필요해요."); return; }
    if (!account.userId) { toast("로그인하면 단체채팅에 들어갈 수 있어요"); openAccountSheet("signin"); return; }
    var res = await sb.rpc("ensure_global_chat_room");
    if (res.error) {
      console.error(res.error);
      toast("단체채팅을 열지 못했어요: " + errText(res.error));
      return;
    }
    await openChatRoom(res.data);
  }

  // ---------- 수업채팅 방 열기 (v1.8.18 — 같은 슬롯은 한 방) ----------
  //  · DB(migration-v1.8.18)에서는 같은 날짜·시각·장소면 어느 일정 id 로 불러도 같은 방이 나온다.
  //    (ensure_session_chat_room(p_schedule_id, p_title) — p_title 은 목록·머리말에 쓰는 합친 제목)
  //  · 아직 migration-v1.8.18 을 적용하지 않은 DB 에서는 일정(schedule_id)마다 방이 따로 생기므로,
  //    묶음의 대표 일정(이미 방이 있으면 그 방이 붙은 일정) id 로 부른다.
  //    이때는 예전 DB(is_schedule_participant v1.8.9)의 '같은 슬롯 다른 일정 참여자' 규칙으로
  //    묶음의 누구나 같은 방에 들어올 수 있다.
  var chatMergeDb = null;   // null: 아직 모름 · true: v1.8.18 함수(p_title) 사용 · false: 예전 함수만 있음

  function chatRpcMissingFunction(err) {
    var m = errText(err);
    return !!(err && err.code === "PGRST202") || /Could not find the function|schema cache/i.test(m);
  }

  async function chatExistingRoomScheduleId(group) {
    if (!group || !group.members.length) return "";
    if (chatMergeDb === true) return group.anchor.id;   // DB 가 슬롯으로 찾아 준다
    var ids = group.members.map(function (s) { return s.id; });
    try {
      var res = await sb.from("chat_rooms").select("id,schedule_id").in("schedule_id", ids);
      if (!res.error && res.data && res.data.length) {
        var has = {};
        res.data.forEach(function (r) { if (r && r.schedule_id) has[String(r.schedule_id)] = true; });
        if (has[String(group.anchor.id)]) return group.anchor.id;
        for (var i = 0; i < ids.length; i++) if (has[String(ids[i])]) return ids[i];
      }
    } catch (e) { /* ignore */ }
    return group.anchor.id;
  }

  async function chatEnsureSessionRoom(scheduleId, title) {
    if (chatMergeDb !== false) {
      var args = { p_schedule_id: scheduleId };
      if (title) args.p_title = title;
      var res = await sb.rpc("ensure_session_chat_room", args);
      if (!res.error) {
        if (title) chatMergeDb = true;
        return res;
      }
      if (!title || !chatRpcMissingFunction(res.error)) return res;
      chatMergeDb = false;   // 아직 v1.8.18 이전 DB — 예전 1인자 호출로 다시 부른다
    }
    return sb.rpc("ensure_session_chat_room", { p_schedule_id: scheduleId });
  }

  async function openSessionChat(schedule) {
    if (!schedule) return;
    if (!useCloud() || !sb) { toast("인터넷 연결이 필요해요."); return; }
    if (!account.userId) { toast("로그인하면 수업채팅에 들어갈 수 있어요"); openAccountSheet("signin"); return; }
    var group = chatGroupOf(schedule.id);
    var title = (group && group.members.length > 1) ? group.title : "";
    var sid = group ? await chatExistingRoomScheduleId(group) : schedule.id;
    var res = await chatEnsureSessionRoom(sid, title);
    if (res.error) {
      console.error(res.error);
      var emsg = errText(res.error);
      // DB 안내 문구('이 세션의 참여자…')는 화면 말투에 맞춰 다시 적는다
      toast(/참여자/.test(emsg) ? "이 수업의 참여자만 들어갈 수 있어요." : emsg);
      return;
    }
    await openChatRoom(res.data);
  }

  function closeChat() {
    if (!chat.open && (!chatScreenEl || chatScreenEl.hidden)) return;
    chat.open = false;
    chatUnsubscribe();
    clearInterval(chat.pollTimer); chat.pollTimer = null;
    clearInterval(chat.closeTimer); chat.closeTimer = null;
    chatBindViewport(false);
    if (chatScreenEl) {
      chatScreenEl.hidden = true;
      chatScreenEl.style.height = "";
      chatScreenEl.style.top = "";
      chatScreenEl.style.bottom = "";
    }
    unlockScroll();
    chat.room = null;
    chat.messages = [];
    chat.ids = {};
    chat.lastId = 0;
  }

  async function chatSend() {
    if (!chat.open || !chat.room || chat.sending) return;
    var text = String(chatInputEl && chatInputEl.value || "").trim();
    if (!text) { toast("메시지를 입력해 주세요."); return; }
    if (text.length > 500) text = text.slice(0, 500);

    chat.sending = true;
    if (chatSendBtnEl) chatSendBtnEl.disabled = true;
    try {
      var res = await sb.from("chat_messages").insert({
        room_id: chat.room.id,
        user_id: account.userId,
        sender_name: chatMyName(),
        body: text
      }).select("id,room_id,user_id,sender_name,is_admin,body,created_at").single();
      if (res.error) throw res.error;
      if (chatInputEl) chatInputEl.value = "";
      chatAutoGrow();
      chatAddMessage(res.data);
      chatScrollBottom();
    } catch (err) {
      console.error(err);
      var msg = errText(err);
      if (/row-level security|policy/i.test(msg)) {
        toast("지금은 이 채팅방에 메시지를 보낼 수 없어요. (방이 지워졌거나 참여자가 아니에요)");
      } else {
        toast("메시지를 보내지 못했어요: " + msg);
      }
    } finally {
      chat.sending = false;
      if (chatSendBtnEl) chatSendBtnEl.disabled = false;
    }
  }

  // v1.8.16 — 강사(대표님)가 요청할 때만 수업채팅방을 지운다.
  //  · chat_rooms 행을 지우면 chat_messages 는 room_id ON DELETE CASCADE 로 함께 지워진다.
  //  · DB: chat_rooms_admin_delete 정책 + authenticated DELETE 권한 (migration-v1.8.16.sql)
  async function chatDeleteRoom() {
    if (!isAdminView() || !chat.room) return;
    var room = chat.room;
    if (room.room_type !== "session") return;
    var name = chatRoomTitle(room);
    if (!window.confirm("'" + name + "' 수업채팅방을 삭제할까요?\n\n방 안의 대화가 모두 지워지고 되돌릴 수 없어요.")) return;
    try {
      var res = await sb.from("chat_rooms").delete().eq("id", room.id);
      if (res.error) throw res.error;
      closeChat();
      renderChatLobby();
      toast("수업채팅방을 삭제했어요.");
    } catch (err) {
      console.error(err);
      var msg = errText(err);
      if (/row-level security|policy/i.test(msg)) toast("채팅방을 삭제할 권한이 없어요. (강사 계정으로 로그인했는지 확인해 주세요)");
      else toast("채팅방을 삭제하지 못했어요: " + msg);
    }
  }

  // v1.8.20 — 본인이 보낸 메시지 삭제.
  //  · 남의 메시지는 화면에 버튼이 없고, 여기서도 내 메시지인지 한 번 더 확인한다.
  //  · DB: chat_messages 의 authenticated DELETE 권한 + chat_messages_own_delete 정책(user_id = auth.uid())
  //    (supabase/migration-v1.8.20.sql). 그 SQL 이 아직 없으면 RLS 가 막아 0행이 지워진 것으로 돌아온다.
  //  · 그래서 .select("id") 로 실제로 지워진 행을 확인한다 — 0행이면 성공이라고 하지 않는다.
  async function chatDeleteMessage(id) {
    if (!id || chat.deleting) return;
    if (!useCloud() || !sb) { toast("인터넷 연결이 필요해요."); return; }
    var target = chat.messages.filter(function (m) { return String(m.id) === String(id); })[0];
    if (!target) return;
    var mine = !!(target.user_id && account.userId && String(target.user_id) === String(account.userId));
    if (!mine) { toast("본인이 보낸 메시지만 삭제할 수 있어요."); return; }
    if (!window.confirm("이 메시지를 삭제할까요?\n삭제한 메시지는 되돌릴 수 없어요.")) return;
    chat.deleting = true;
    try {
      var res = await sb.from("chat_messages")
        .delete()
        .eq("id", target.id)
        .eq("user_id", account.userId)
        .select("id");
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) {
        toast("메시지를 삭제하지 못했어요. 삭제 권한이 아직 없어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      chatRemoveLocal(target.id);
      toast("메시지를 삭제했어요.");
    } catch (err) {
      console.error(err);
      var msg = errText(err);
      if (/row-level security|policy|permission|not authorized|JWT/i.test(msg)) {
        toast("메시지를 삭제할 권한이 없어요. 잠시 후 다시 시도해 주세요.");
      } else if (/Failed to fetch|network|Load failed/i.test(msg)) {
        toast("메시지를 삭제하지 못했어요: 인터넷 연결을 확인해 주세요.");
      } else {
        toast("메시지를 삭제하지 못했어요: " + msg);
      }
    } finally {
      chat.deleting = false;
    }
  }

  // ---------- 강사: 수업채팅 회원 초대 (v1.8.13) ----------
  //  · chat_room_invites(schedule_id, user_id) 에 행이 있으면 그 회원도 그 수업채팅에 들어올 수 있다.
  //  · 수업 신청 완료자(schedule_registrations·제목 이름)는 초대 없이도 이미 들어올 수 있다.
  //  · 초대·해제는 강사만 — DB RPC chat_room_invite_add / chat_room_invite_remove (migration-v1.8.13.sql)
  var chatInvite = { scheduleId: "", members: [], invited: {}, missingDb: false, busy: false, query: "" };

  function chatInviteIsMissingDb(err) {
    var m = errText(err);
    return /chat_room_invites|does not exist|schema cache|Could not find the table/i.test(m);
  }

  // 일정 하나의 초대 현황 + 초대할 수 있는 회원 목록을 불러온다
  async function chatInviteLoad(scheduleId) {
    var out = { invited: {}, members: [], missingDb: false };
    if (!useCloud() || !sb) return out;
    var rInv = await sb.from("chat_room_invites")
      .select("schedule_id,user_id,created_at")
      .eq("schedule_id", scheduleId);
    if (rInv.error) {
      if (chatInviteIsMissingDb(rInv.error)) out.missingDb = true;
      else console.warn("[SFD] 수업채팅 초대 목록 조회 실패", rInv.error);
    } else {
      (rInv.data || []).forEach(function (row) {
        if (row && row.user_id) out.invited[String(row.user_id)] = row.created_at || true;
      });
    }
    // 회원 후보 — 과정 등록 명단(student_courses) + 일정 신청자(schedule_registrations) 중 계정(user_id)이 있는 사람
    var rStu = await sb.from("student_courses").select("id,user_id,student_name,email,level");
    if (rStu && rStu.error) console.warn("[SFD] 초대 후보 명단 조회 실패", rStu.error);
    var people = {};
    function add(uid, name, note) {
      if (!uid) return;
      var k = String(uid);
      if (k === String(account.userId || "")) return;   // 강사 본인은 제외
      if (!people[k]) people[k] = { userId: k, name: "", note: "" };
      if (name && !people[k].name) people[k].name = String(name).trim();
      if (note && !people[k].note) people[k].note = String(note).trim();
    }
    ((rStu && rStu.data) || []).forEach(function (st) {
      if (!st || !st.user_id) return;
      add(st.user_id, st.student_name, st.level || "");
    });
    (state.registrations || []).forEach(function (r) {
      if (r && r.user_id) add(r.user_id, r.name, "");
    });
    Object.keys(people).forEach(function (k) {
      if (!people[k].name) people[k].name = "회원";
      out.members.push(people[k]);
    });
    out.members.sort(function (a, b) { return a.name.localeCompare(b.name, "ko"); });
    return out;
  }

  function chatInviteAlreadyIn(userId) {
    // 이 일정에 이미 신청으로 참여 중인 회원인지
    var uid = String(userId);
    return registrationsOf(chatInvite.scheduleId).some(function (r) { return String(r.user_id) === uid; });
  }

  function chatInviteSheetHtml() {
    var sid = chatInvite.scheduleId;
    var s = state.schedules.filter(function (x) { return x.id === sid; })[0] || {};
    var invitedIds = Object.keys(chatInvite.invited);
    var dis = chatInvite.missingDb ? " disabled" : "";

    var html = '<p class="sheet-text"><b>' + esc(s.title || "수업") + '</b> 수업채팅에 초대할 회원을 골라 주세요.<br>'
      + '수업 신청 완료자와 초대한 회원만 이 수업채팅을 볼 수 있어요. 수업이 끝난 뒤에도 계속 대화할 수 있고, 방은 강사가 삭제할 때만 없어져요.</p>';

    if (chatInvite.missingDb) {
      html += '<p class="ci-warn">⚠️ 서버(DB)에 초대 기능이 아직 설치되지 않았어요.<br>'
        + '<code>supabase/migration-v1.8.13.sql</code> 을 적용하면 초대·해제를 쓸 수 있어요.</p>';
    }

    html += '<div class="ci-sec"><div class="ci-sec-head"><b>초대한 회원</b><span>' + invitedIds.length + '명</span></div>';
    if (!invitedIds.length) {
      html += '<p class="ci-empty">아직 초대한 회원이 없어요.</p>';
    } else {
      html += '<div class="ci-list">' + invitedIds.map(function (uid) {
        var m = chatInvite.members.filter(function (x) { return x.userId === uid; })[0];
        var nm = m ? m.name : "회원";
        var note = m && m.note ? '<span class="ci-note">' + esc(m.note) + '</span>' : "";
        return '<div class="ci-row"><span class="ci-who"><b>' + esc(nm) + '</b>' + note + '</span>'
          + '<button type="button" class="ci-btn is-remove" data-ci-remove="' + esc(uid) + '"' + dis + '>해제</button></div>';
      }).join("") + '</div>';
    }
    html += '</div>';

    html += '<div class="ci-sec"><div class="ci-sec-head"><b>초대할 회원</b><span>' + chatInvite.members.length + '명</span></div>'
      + '<input type="search" id="ciSearch" class="ci-search" placeholder="이름 검색" autocomplete="off" value="' + esc(chatInvite.query) + '">'
      + '<div class="ci-list" id="ciCandList">';
    if (!chatInvite.members.length) {
      html += '<p class="ci-empty">초대할 수 있는 회원이 없어요. 앱에 한 번이라도 로그인한 회원만 초대할 수 있어요.</p>';
    } else {
      chatInvite.members.forEach(function (m) {
        var note = m.note ? '<span class="ci-note">' + esc(m.note) + '</span>' : "";
        var btn;
        if (chatInvite.invited[m.userId]) {
          btn = '<span class="ci-state is-in">초대됨</span>';
        } else if (chatInviteAlreadyIn(m.userId)) {
          btn = '<span class="ci-state">신청 완료 · 이미 참여</span>';
        } else {
          btn = '<button type="button" class="ci-btn" data-ci-add="' + esc(m.userId) + '"' + dis + '>초대</button>';
        }
        html += '<div class="ci-row" data-ci-name="' + esc(m.name) + '">'
          + '<span class="ci-who"><b>' + esc(m.name) + '</b>' + note + '</span>' + btn + '</div>';
      });
    }
    html += '</div></div>';
    return html;
  }

  function chatInviteFilter() {
    var q = chatInvite.query.trim().toLowerCase();
    $$("#ciCandList .ci-row").forEach(function (row) {
      var name = String(row.getAttribute("data-ci-name") || "").toLowerCase();
      row.hidden = !!q && name.indexOf(q) < 0;
    });
  }

  function renderChatInviteSheet() {
    var wrap = $("#ciWrap");
    if (!wrap) return;
    wrap.innerHTML = chatInviteSheetHtml();
    chatInviteFilter();
  }

  async function openChatInviteSheet() {
    var room = chat.room;
    if (!room || room.room_type !== "session" || !room.schedule_id) return;
    if (!isAdminView()) return;
    var sid = String(room.schedule_id);
    chatInvite.scheduleId = sid;
    chatInvite.invited = {};
    chatInvite.members = [];
    chatInvite.missingDb = false;
    chatInvite.query = "";
    chatInvite.busy = false;
    openSheet("수업채팅 회원 초대", '<div id="ciWrap"><p class="ci-empty">불러오는 중…</p></div>');
    try {
      var data = await chatInviteLoad(sid);
      if (chatInvite.scheduleId !== sid) return;
      chatInvite.invited = data.invited;
      chatInvite.members = data.members;
      chatInvite.missingDb = data.missingDb;
    } catch (err) {
      console.warn("[SFD] 수업채팅 초대 화면 불러오기 실패", err);
      chatInvite.missingDb = chatInviteIsMissingDb(err);
    }
    renderChatInviteSheet();
  }

  async function chatInviteAdd(userId) {
    userId = String(userId || "");
    if (!userId || chatInvite.busy || chatInvite.missingDb) return;
    if (!useCloud() || !sb) { toast("인터넷 연결이 필요해요."); return; }
    chatInvite.busy = true;
    try {
      var res = await sb.rpc("chat_room_invite_add", { p_schedule_id: chatInvite.scheduleId, p_user_id: userId });
      if (res.error) throw res.error;
      chatInvite.invited[userId] = new Date().toISOString();
      var m = chatInvite.members.filter(function (x) { return x.userId === userId; })[0];
      toast((m ? m.name + "님을 " : "") + "수업채팅에 초대했어요.");
    } catch (err) {
      console.error(err);
      if (chatInviteIsMissingDb(err)) chatInvite.missingDb = true;
      toast(chatInvite.missingDb ? "초대 기능이 서버에 아직 설치되지 않았어요 (migration-v1.8.13.sql 필요)" : "초대하지 못했어요: " + errText(err));
    } finally {
      chatInvite.busy = false;
      renderChatInviteSheet();
    }
  }

  async function chatInviteRemove(userId) {
    userId = String(userId || "");
    if (!userId || chatInvite.busy || chatInvite.missingDb) return;
    if (!useCloud() || !sb) { toast("인터넷 연결이 필요해요."); return; }
    chatInvite.busy = true;
    try {
      var res = await sb.rpc("chat_room_invite_remove", { p_schedule_id: chatInvite.scheduleId, p_user_id: userId });
      if (res.error) throw res.error;
      delete chatInvite.invited[userId];
      var m = chatInvite.members.filter(function (x) { return x.userId === userId; })[0];
      toast((m ? m.name + "님 " : "") + "초대를 해제했어요.");
    } catch (err) {
      console.error(err);
      if (chatInviteIsMissingDb(err)) chatInvite.missingDb = true;
      toast(chatInvite.missingDb ? "초대 기능이 서버에 아직 설치되지 않았어요 (migration-v1.8.13.sql 필요)" : "초대를 해제하지 못했어요: " + errText(err));
    } finally {
      chatInvite.busy = false;
      renderChatInviteSheet();
    }
  }

  // ---------- 숨참기 : 테이블 ----------
  var pbValueEl = $("#pbValue");
  var pbInputEl = $("#pbInput");
  var pbEditRowEl = $("#pbEditRow");
  var tablePreviewEl = $("#tablePreview");
  var tableTitleEl = $("#tableTitle");
  var tableSubEl = $("#tableSub");
  var tableTotalEl = $("#tableTotal");
  var stepLabelEl = $("#stepLabel");
  var roundsOutEl = $("#roundsOut");
  var holdPctOutEl = $("#holdPctOut");
  var restOutEl = $("#restOut");
  var stepOutEl = $("#stepOut");

  function currentSettings() { return prefs[state.tableType]; }

  function buildTable() {
    var s = currentSettings();
    if (s.customRows && s.customRows.length) {
      return s.customRows.map(function (r, i) {
        return { round: i + 1, hold: r.hold, rest: r.rest };
      });
    }
    var hold0 = Math.max(5, Math.round(prefs.pb * s.holdPct / 100));
    var rows = [];
    for (var i = 0; i < s.rounds; i++) {
      var hold = state.tableType === "co2" ? hold0 : hold0 + s.stepSec * i;
      var rest = state.tableType === "co2"
        ? Math.max(10, s.restStart - s.stepSec * i)
        : s.restStart;
      rows.push({ round: i + 1, hold: hold, rest: rest });
    }
    return rows;
  }

  function renderBreath() {
    pbValueEl.textContent = fmt(prefs.pb);
    pbInputEl.value = fmt(prefs.pb);

    var s = currentSettings();
    var isCustom = !!(s.customRows && s.customRows.length);
    var roundCount = isCustom ? s.customRows.length : s.rounds;
    roundsOutEl.textContent = roundCount;
    holdPctOutEl.textContent = s.holdPct + "%";
    restOutEl.textContent = fmt(s.restStart);
    stepOutEl.textContent = s.stepSec + "초";
    stepLabelEl.innerHTML = state.tableType === "co2"
      ? '라운드마다 휴식 <em>감소</em>'
      : '라운드마다 숨참기 <em>증가</em>';

    var resetCustomBtn = $("#resetCustomTableBtn");
    if (resetCustomBtn) resetCustomBtn.hidden = !isCustom;

    var table = buildTable();
    var hold0 = table[0].hold;
    var holdLast = table[table.length - 1].hold;
    var rest0 = table[0].rest;
    var restLast = table[table.length - 1].rest;

    tableTitleEl.textContent = (state.tableType === "co2" ? "CO2" : "O2") + " · " + roundCount + " 라운드" + (isCustom ? " (직접 설정)" : "");
    tableSubEl.textContent = isCustom
      ? "라운드별 시간 직접 설정됨 · 누르면 언제든 수정"
      : (state.tableType === "co2"
        ? "숨참기 " + fmt(hold0) + " 고정 · 휴식 " + fmt(rest0) + " → " + fmt(restLast)
        : "휴식 " + fmt(rest0) + " 고정 · 숨참기 " + fmt(hold0) + " → " + fmt(holdLast));

    var total = 0;
    var rowsHtml = '<div class="table-row head"><span>#</span><span>숨참기</span><span>휴식</span></div>';
    table.forEach(function (r, i) {
      total += r.hold + r.rest;
      rowsHtml += '<div class="table-row' + (i % 2 ? " alt" : "") + (i === table.length - 1 ? " final" : "") + '">'
        + '<span class="rnd">' + r.round + '</span>'
        + '<button type="button" class="cell-btn hold" data-idx="' + i + '" data-field="hold" aria-label="' + r.round + '라운드 숨참기 시간 수정"><span>' + fmt(r.hold) + '</span></button>'
        + '<button type="button" class="cell-btn rest" data-idx="' + i + '" data-field="rest" aria-label="' + r.round + '라운드 휴식 시간 수정"><span>' + fmt(r.rest) + '</span></button>'
        + '</div>';
    });
    if (table.length < 15) {
      rowsHtml += '<button type="button" class="table-add-row-btn" id="addTableRoundBtn">+ 라운드 추가</button>';
    }
    tablePreviewEl.innerHTML = rowsHtml;
    tableTotalEl.textContent = "총 " + Math.ceil(total / 60) + "분";

    $$("#tableSeg .seg-btn").forEach(function (b) {
      var on = b.getAttribute("data-type") === state.tableType;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });

    renderHistory();
  }

  function renderHistory() {
    var list = $("#historyList");
    var empty = $("#historyEmpty");
    var count = $("#historyCount");
    state.history = lsGet("sfd.history", []);
    if (!Array.isArray(state.history)) state.history = [];
    state.history.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });

    count.textContent = state.history.length ? state.history.length + "회" : "";
    empty.hidden = state.history.length > 0;

    list.innerHTML = state.history.map(function (h) {
      var d = new Date(h.at);
      var when = isNaN(d.getTime()) ? "" : (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
      var done = h.rounds >= h.totalRounds;
      return '<div class="history-item">'
        + '<span class="history-badge ' + (h.type === "o2" ? "o2" : "") + '">' + (h.type === "o2" ? "O2" : "CO2") + '</span>'
        + '<div class="history-main">'
        + '<p class="history-title">' + (done ? h.rounds + "라운드 완주" : h.rounds + " / " + h.totalRounds + " 라운드") + '</p>'
        + '<p class="history-sub">' + when + ' · PB ' + fmt(h.pb || 0) + ' · 총 Apnea Training ' + fmt(h.holds || 0) + '</p>'
        + '</div>'
        + '<button class="history-del" type="button" data-hid="' + esc(h.id) + '" aria-label="기록 삭제"><svg><use href="#i-trash"/></svg></button>'
        + '</div>';
    }).join("");
  }

  function saveHistoryRecord() {
    var entry = {
      id: uid(),
      at: new Date().toISOString(),
      type: timer.mode,
      pb: prefs.pb,
      rounds: timer.completedHolds,
      totalRounds: timer.totalRounds,
      holds: timer.holdTotal
    };
    state.history = lsGet("sfd.history", []);
    if (!Array.isArray(state.history)) state.history = [];
    state.history.unshift(entry);
    if (state.history.length > 40) state.history = state.history.slice(0, 40);
    pSet("sfd.history", state.history);
    renderHistory();
  }

  // ---------- 숨참기 : 타이머 ----------
  var timerScreen = $("#timerScreen");
  var timerTimeEl = $("#timerTime");
  var phaseBadgeEl = $("#phaseBadge");
  var timerHintEl = $("#timerHint");
  var timerRoundEl = $("#timerRound");
  var timerNextEl = $("#timerNext");
  var timerModeEl = $("#timerMode");
  var ringEl = $("#ringProgress");
  var ringKnobEl = $("#ringKnob");
  var ringWrapEl = $("#timerRingWrap");
  var timerToggleEl = $("#timerToggle");
  var timerNoteEl = $("#timerNote");
  var timerMuteEl = $("#timerMute");

  var timer = {
    phases: [],
    idx: 0,
    remaining: 0,
    phaseEnd: 0,
    lastTick: 0,
    running: false,
    paused: false,
    finished: false,
    raf: null,
    lastShown: -1,
    lastBeep: -1,
    mode: "co2",
    totalRounds: 0,
    completedHolds: 0,
    holdTotal: 0,
    muted: false
  };

  ringEl.style.strokeDasharray = String(RING_C);
  ringEl.style.strokeDashoffset = String(RING_C);

  var actx = null;

  function ensureAudio() {
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === "suspended") { actx.resume(); }
    return actx;
  }

  function beep(freq, dur, at, vol, type) {
    if (!actx) return;
    try {
      var osc = actx.createOscillator();
      var gain = actx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = freq;
      var t0 = actx.currentTime + (at || 0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol || 0.15, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(actx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  function cue(kind) {
    if (timer.muted) return;
    if (!ensureAudio()) return;
    if (kind === "hold") {
      beep(523, 0.16, 0, 0.16, "triangle");
      beep(784, 0.24, 0.18, 0.14, "triangle");
    } else if (kind === "rest") {
      beep(784, 0.14, 0, 0.13, "triangle");
      beep(523, 0.22, 0.16, 0.11, "triangle");
    } else if (kind === "finish") {
      beep(523, 0.2, 0, 0.14);
      beep(659, 0.2, 0.22, 0.14);
      beep(784, 0.28, 0.44, 0.15);
      beep(1046, 0.5, 0.76, 0.12);
    } else if (kind === "tick") {
      beep(1046, 0.06, 0, 0.07, "square");
    }
  }

  function unlockSpeech() {
    if (!("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance("");
      u.volume = 0;
      u.lang = "en-US";
      window.speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }

  function speak(text, rate) {
    if (timer.muted || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = rate || 0.88;
      u.pitch = 0.96;
      u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }

  var wakeLock = null;

  function requestWake() {
    if (!navigator.wakeLock || !navigator.wakeLock.request) {
      timerNoteEl.textContent = "Wake lock not supported";
      return;
    }
    navigator.wakeLock.request("screen").then(function (lock) {
      wakeLock = lock;
      timerNoteEl.textContent = "Screen stays awake";
      lock.addEventListener("release", function () { wakeLock = null; });
    }).catch(function () {
      timerNoteEl.textContent = "Wake lock unavailable";
    });
  }

  function releaseWake() {
    if (wakeLock) {
      try { wakeLock.release(); } catch (e) { /* ignore */ }
      wakeLock = null;
    }
  }

  function setUse(btn, iconId) {
    var use = btn.querySelector("use");
    if (use) use.setAttribute("href", "#" + iconId);
  }

  function buildPhases(table) {
    var out = [];
    table.forEach(function (r) {
      if (r.rest > 0) out.push({ kind: "breathe", sec: r.rest, round: r.round });
      out.push({ kind: "hold", sec: r.hold, round: r.round });
    });
    return out;
  }

  function startTimer() {
    var table = buildTable();
    if (!table.length) return;
    ensureAudio();
    unlockSpeech();

    timer.phases = buildPhases(table);
    timer.mode = state.tableType;
    timer.totalRounds = table.length;
    timer.idx = 0;
    timer.completedHolds = 0;
    timer.holdTotal = 0;
    timer.finished = false;
    timer.paused = false;
    timer.lastBeep = -1;
    timer.lastSpoken = -1;
    timer.lastShown = -1;
    timer.remaining = timer.phases[0].sec;
    timer.phaseEnd = Date.now() + timer.remaining * 1000;
    timer.lastTick = 0;
    timer.running = true;

    timerModeEl.textContent = state.tableType === "co2" ? "CO2 TABLE" : "O2 TABLE";
    timerScreen.hidden = false;
    lockScroll();
    timerScreen.classList.remove("is-hold", "is-paused");
    phaseBadgeEl.textContent = timer.phases[0].kind === "hold" ? "HOLD" : "PREPARATION";
    timerHintEl.textContent = timer.phases[0].kind === "hold" ? "Relax · Stay calm" : "Breathe slowly · Official Top";
    updateTimerUI(true);
    cue(timer.phases[0].kind === "hold" ? "hold" : "rest");
    setToggleIcon(true);
    requestWake();
    cancelAnimationFrame(timer.raf);
    timer.raf = requestAnimationFrame(frame);
  }

  function frame() {
    if (!timer.running) return;
    var now = Date.now();

    // 화면이 꺼지거나 앱이 백그라운드로 갔다 오면 시간이 크게 건너뛴다.
    // 그대로 진행시키면 하지 않은 라운드가 완료로 기록되므로, 멈추고 알린다.
    if (timer.lastTick && now - timer.lastTick > 4000) {
      timer.remaining = Math.max(0, (timer.phaseEnd - now) / 1000);
      pauseTimer();
      timerHintEl.textContent = "Paused in background. Press play to resume.";
      return;
    }
    timer.lastTick = now;

    var rem = (timer.phaseEnd - now) / 1000;

    if (rem <= 0) {
      advancePhase(now, false);
      return;
    }

    timer.remaining = rem;
    updateTimerProgress(rem);
    checkBeep(rem);
    timer.raf = requestAnimationFrame(frame);
  }

  function advancePhase(now, skipped) {
    var ph = timer.phases[timer.idx];
    if (ph && ph.kind === "hold" && !skipped) {
      timer.completedHolds += 1;
      timer.holdTotal += ph.sec;
    }

    timer.idx += 1;
    timer.lastBeep = -1;
    timer.lastSpoken = -1;

    if (timer.idx >= timer.phases.length) {
      if (!skipped) {
        speak(ph && ph.kind === "hold" ? "Breath. Session complete." : "Session complete.");
      }
      finishTimer();
      return;
    }

    var next = timer.phases[timer.idx];
    timer.remaining = next.sec;
    timer.phaseEnd = Date.now() + next.sec * 1000;
    timer.lastShown = -1;

    cancelAnimationFrame(timer.raf);

    timerScreen.classList.toggle("is-hold", next.kind === "hold");
    phaseBadgeEl.textContent = next.kind === "hold" ? "HOLD" : "PREPARATION";
    timerHintEl.textContent = next.kind === "hold" ? "Relax · Stay calm" : "Breathe slowly · Official Top";
    cue(next.kind === "hold" ? "hold" : "rest");
    if (!skipped) {
      if (next.kind === "hold") speak("Official top", 0.88);
      else if (ph && ph.kind === "hold") speak("Breath", 0.88);
    }
    updateTimerUI(true);

    timer.raf = requestAnimationFrame(frame);
  }

  function checkBeep(rem) {
    var sec = Math.ceil(rem);
    if (sec <= 0 || sec === timer.lastSpoken) return;
    var ph = timer.phases[timer.idx];
    if (!ph) return;
    var line = "";
    if (ph.kind === "breathe") {
      if (sec === 120) line = "Two minutes to official top";
      else if (sec === 90) line = "One minute thirty";
      else if (sec === 60) line = "One minute";
      else if (sec === 30) line = "Thirty seconds";
      else if (sec === 20) line = "Twenty seconds";
      else if (sec === 10) line = "Ten seconds";
      else if (sec >= 1 && sec <= 5) line = String(sec);
    } else if (ph.kind === "hold") {
      if (sec === 30) line = "Thirty seconds";
      else if (sec === 20) line = "Twenty seconds";
      else if (sec === 10) line = "Ten seconds";
      else if (sec >= 1 && sec <= 5) line = String(sec);
    }
    if (line) {
      timer.lastSpoken = sec;
      speak(line, sec <= 5 ? 0.85 : 0.88);
    }
  }

  function updateTimerProgress(rem) {
    var sec = Math.ceil(rem);
    if (sec !== timer.lastShown) {
      timer.lastShown = sec;
      timerTimeEl.textContent = fmt(sec);
    }
    var ph = timer.phases[timer.idx];
    var frac = ph ? clamp(rem / ph.sec, 0, 1) : 0;
    var elapsedFrac = 1 - frac;
    ringEl.style.strokeDashoffset = String(RING_C * frac);
    if (ringKnobEl) {
      var theta = 2 * Math.PI * elapsedFrac;
      ringKnobEl.setAttribute("cx", (160 + RING_R * Math.cos(theta)).toFixed(2));
      ringKnobEl.setAttribute("cy", (160 + RING_R * Math.sin(theta)).toFixed(2));
    }
  }

  function updateTimerUI(force) {
    var ph = timer.phases[timer.idx];
    if (!ph) return;
    if (force) {
      timerTimeEl.textContent = fmt(timer.remaining);
      timer.lastShown = Math.ceil(timer.remaining);
    }
    var next = timer.phases[timer.idx + 1];
    timerRoundEl.textContent = ph.round + " / " + timer.totalRounds;
    timerScreen.classList.toggle("is-hold", ph.kind === "hold");
    timerNextEl.textContent = next
      ? "Next · " + (next.kind === "hold" ? "Hold " : "Preparation ") + fmt(next.sec)
      : "Final Round";
    updateTimerProgress(timer.remaining);
  }

  function setToggleIcon(running) {
    setUse(timerToggleEl, running ? "i-pause" : "i-play");
    timerToggleEl.setAttribute("aria-label", running ? "Pause" : "Play");
  }

  function pauseTimer() {
    if (!timer.running) return;
    timer.remaining = Math.max(0, (timer.phaseEnd - Date.now()) / 1000);
    timer.running = false;
    timer.paused = true;
    timer.lastTick = 0;
    cancelAnimationFrame(timer.raf);
    timerScreen.classList.add("is-paused");
    setToggleIcon(false);
    releaseWake();
  }

  function resumeTimer() {
    if (timer.running || timer.finished) return;
    timer.running = true;
    timer.paused = false;
    timer.lastTick = 0;
    timer.phaseEnd = Date.now() + timer.remaining * 1000;
    timerScreen.classList.remove("is-paused");
    var ph = timer.phases[timer.idx];
    if (ph) timerHintEl.textContent = ph.kind === "hold" ? "Relax · Stay calm" : "Breathe slowly · Official Top";
    setToggleIcon(true);
    requestWake();
    cancelAnimationFrame(timer.raf);
    timer.raf = requestAnimationFrame(frame);
  }

  function finishTimer() {
    timer.running = false;
    timer.finished = true;
    cancelAnimationFrame(timer.raf);
    releaseWake();
    timer.remaining = 0;
    timerScreen.classList.remove("is-hold", "is-paused");
    phaseBadgeEl.textContent = "COMPLETE";
    timerTimeEl.textContent = "0:00";
    timerHintEl.textContent = "Session complete · Saved";
    timerRoundEl.textContent = timer.totalRounds + " / " + timer.totalRounds;
    timerNextEl.textContent = "Total Hold " + fmt(timer.holdTotal);
    ringEl.style.strokeDashoffset = "0";
    setToggleIcon(false);
    timerToggleEl.setAttribute("aria-label", "Restart");
    cue("finish");
    saveHistoryRecord();
  }

  function resetTimer() {
    cancelAnimationFrame(timer.raf);
    releaseWake();
    timer.running = false;
    timer.paused = false;
    timer.finished = false;
    timer.idx = 0;
    timer.completedHolds = 0;
    timer.holdTotal = 0;
    timer.lastBeep = -1;
    timer.lastSpoken = -1;
    timer.lastShown = -1;
    timer.lastTick = 0;
    var first = timer.phases[0];
    if (!first) return;
    timer.remaining = first.sec;
    timer.phaseEnd = Date.now() + first.sec * 1000;
    timerScreen.classList.remove("is-paused");
    timerScreen.classList.toggle("is-hold", first.kind === "hold");
    phaseBadgeEl.textContent = first.kind === "hold" ? "HOLD" : "PREPARATION";
    timerHintEl.textContent = first.kind === "hold" ? "Relax · Stay calm" : "Breathe slowly · Official Top";
    timerTimeEl.textContent = fmt(first.sec);
    timer.lastShown = Math.ceil(first.sec);
    ringEl.style.strokeDashoffset = String(RING_C);
    if (ringKnobEl) {
      ringKnobEl.setAttribute("cx", String(160 + RING_R));
      ringKnobEl.setAttribute("cy", "160");
    }
    timerRoundEl.textContent = first.round + " / " + timer.totalRounds;
    timerNextEl.textContent = timer.phases[1] ? "Next · " + (timer.phases[1].kind === "hold" ? "Hold " : "Preparation ") + fmt(timer.phases[1].sec) : "Final Round";
    setToggleIcon(false);
  }

  function closeTimer() {
    cancelAnimationFrame(timer.raf);
    releaseWake();
    timer.running = false;
    timer.paused = false;
    timer.finished = false;
    timerScreen.hidden = true;
    unlockScroll();
  }

  function toggleMute() {
    timer.muted = !timer.muted;
    prefs.muted = timer.muted;
    savePrefs();
    setUse(timerMuteEl, timer.muted ? "i-mute" : "i-volume");
    timerMuteEl.setAttribute("aria-label", timer.muted ? "소리 켜기" : "소리 끄기");
    toast(timer.muted ? "소리를 껐어요" : "소리를 켰어요");
  }

  // ---------- 캘린더 ----------
  var calGridEl = $("#calGrid");
  var calMonthLabelEl = $("#calMonthLabel");
  var dayLabelEl = $("#dayLabel");
  var dayCountEl = $("#dayCount");
  var dayListEl = $("#dayList");
  var dayEmptyEl = $("#dayEmpty");
  var addScheduleBtn = $("#addScheduleBtn");

  function eventsOn(key) {
    var list = state.schedules.filter(function (s) { return s.class_date === key; });
    // 여러 날 투어는 기간의 모든 날에 같은 일정으로 보여 준다 (v1.8.14)
    state.schedules.forEach(function (s) {
      if (s.class_date === key) return;
      var span = tourSpanOf(s);
      if (span && key > span.start && key <= span.end) list.push(s);
    });
    return list;
  }

  function renderCalendar() {
    var y = state.viewMonth.getFullYear();
    var m = state.viewMonth.getMonth();
    calMonthLabelEl.textContent = y + "년 " + (m + 1) + "월";

    var first = new Date(y, m, 1);
    var offset = first.getDay();
    var days = new Date(y, m + 1, 0).getDate();
    var cells = Math.ceil((offset + days) / 7) * 7;
    var counts = {};
    var levelsByDate = {};
    var barsByDate = {};
    state.schedules.forEach(function (s) {
      if (!s.class_date) return;
      var span = tourSpanOf(s);
      if (span) {
        // 여러 날 투어 — 기간의 모든 날에 세고, 달력에는 점 대신 기간을 잇는 선으로 그린다 (v1.8.14)
        for (var d = keyToDate(span.start); dateKey(d) <= span.end; d = addDays(d, 1)) {
          var k = dateKey(d);
          counts[k] = (counts[k] || 0) + 1;
          if (!barsByDate[k]) barsByDate[k] = [];
          barsByDate[k].push({
            start: k === span.start || d.getDay() === 0,
            end: k === span.end || d.getDay() === 6,
            color: LEVEL_COLORS["투어"] || "#2563eb"
          });
        }
        return;
      }
      counts[s.class_date] = (counts[s.class_date] || 0) + 1;
      if (!levelsByDate[s.class_date]) levelsByDate[s.class_date] = [];
      levelsByDate[s.class_date].push(s.level || "기타");
    });

    var html = "";
    for (var i = 0; i < cells; i++) {
      var dayNum = i - offset + 1;
      if (dayNum < 1 || dayNum > days) {
        html += '<span class="cal-cell is-out" aria-hidden="true"></span>';
        continue;
      }
      var dt = new Date(y, m, dayNum);
      var key = dateKey(dt);
      var dow = dt.getDay();
      var isToday = key === todayKey();
      var cls = "cal-cell";
      if (dow === 0 || dow === 6) cls += " is-sun-sat";
      if (isToday) cls += " is-today";
      if (key === state.selected) cls += " is-selected";
      if (counts[key]) cls += " has-events";
      if (barsByDate[key]) cls += " has-tour-bar";
      var label = (m + 1) + "월 " + dayNum + "일 " + WEEK[dow] + "요일" + (isToday ? " 오늘" : "") + (counts[key] ? ", 수업 " + counts[key] + "개" : "");
      var todayTag = isToday ? '<span class="cal-today-tag">오늘</span>' : "";
      var dots = "";
      if (levelsByDate[key]) {
        dots = '<span class="cal-dots">' + levelsByDate[key].slice(0, 3).map(function (lv) {
          return '<i style="background:' + (LEVEL_COLORS[lv] || LEVEL_COLORS["기타"]) + '"></i>';
        }).join("") + '</span>';
      }
      // 여러 날 투어 기간 — 날짜 칸 아래에 선을 이어 그린다. 주가 바뀌면(일요일 시작·토요일 끝) 끊어서 새 선을 그린다.
      var bars = "";
      if (barsByDate[key]) {
        bars = barsByDate[key].map(function (b) {
          return '<span class="cal-tour-bar' + (b.start ? " is-start" : "") + (b.end ? " is-end" : "")
            + '" style="background:' + b.color + '" aria-hidden="true"></span>';
        }).join("");
      }
      html += '<button type="button" class="' + cls + '" data-key="' + key + '" '
        + 'aria-pressed="' + (key === state.selected) + '" aria-label="' + esc(label) + '">' + dayNum + todayTag + dots + bars + '</button>';
    }
    calGridEl.innerHTML = html;
  }

  function renderDay() {
    var key = state.selected;
    if (!key) key = todayKey();
    var list = eventsOn(key);
    dayLabelEl.textContent = longDate(key);
    dayCountEl.textContent = list.length ? list.length + "개 수업" : "";
    dayEmptyEl.hidden = list.length > 0;

    var me = myUserId();
    dayListEl.innerHTML = list.map(function (s) {
      var color = LEVEL_COLORS[s.level] || LEVEL_COLORS["기타"];
      var time = s.start_time || "";
      if (s.end_time) time += " – " + s.end_time;
      var head = headcountOf(s);
      var mine = myRegistration(s.id);
      var cap = (s.capacity === null || s.capacity === undefined || isNaN(s.capacity)) ? null : s.capacity;
      var full = cap !== null && head.total >= cap && !mine;

      var actions = "";
      if (state.isAdmin) {
        actions = '<div class="event-actions">'
          + '<button type="button" data-act="edit" data-id="' + esc(s.id) + '" aria-label="수업 수정"><svg><use href="#i-edit"/></svg></button>'
          + '<button type="button" class="del" data-act="del" data-id="' + esc(s.id) + '" aria-label="수업 삭제"><svg><use href="#i-trash"/></svg></button>'
          + '</div>';
      }

      // 신청자 이름은 '신청 x명' 옆에 같은 회색 글씨로만 적습니다 (네모 박스 없음).
      // 관리자는 이름을 누르면 그 신청을 취소할 수 있습니다.
      var namesHtml = head.list.map(function (p) {
        var label = esc(p.name) + (p.isMine ? " (나)" : "");
        if (state.isAdmin && p.userId) {
          return '<b class="reg-name is-tap" role="button" tabindex="0" data-act="cancel-user" data-id="' + esc(s.id) + '"'
            + ' data-user="' + esc(p.userId) + '" data-name="' + esc(p.name) + '"'
            + ' title="' + esc(p.name) + ' 신청 취소" aria-label="' + esc(p.name) + ' 신청 취소">' + label + '</b>';
        }
        return '<b class="reg-name' + (p.isMine ? " is-mine" : "") + '">' + label + '</b>';
      }).join('<span class="reg-sep">,</span> ');

      var signupBtn;
      if (mine) {
        signupBtn = '<button type="button" class="signup-btn is-cancel" data-act="cancel" data-id="' + esc(s.id) + '">신청 취소</button>';
      } else if (full) {
        signupBtn = '<button type="button" class="signup-btn" disabled>정원 마감</button>';
      } else {
        signupBtn = '<button type="button" class="signup-btn" data-act="signup" data-id="' + esc(s.id) + '">신청</button>';
      }

      var seat = "신청 " + head.total + "명" + (cap !== null ? " / 정원 " + cap + "명" : "");

      var notes = visibleNotes(s.notes);

      return '<article class="event-card" data-id="' + esc(s.id) + '" style="--lv:' + color + '">'
        + '<div class="event-top">'
        + '<h3 class="event-title">' + esc(s.title) + '</h3>'
        + actions
        + '</div>'
        + '<div class="event-meta">'
        + '<span class="mi"><svg><use href="#i-clock"/></svg>' + esc(time || "시간 미정") + '</span>'
        + (s.location ? '<span class="mi"><svg><use href="#i-pin"/></svg>' + esc(s.location) + '</span>' : '')
        + (s.level ? '<span class="chip">' + esc(s.level) + '</span>' : '')
        + '</div>'
        + dsCardHtml(s)
        + (notes ? '<p class="event-notes">' + esc(notes) + '</p>' : '')
        // 수업채팅은 내가 참여(신청·제목 이름·초대)하는 수업에만 버튼을 그린다 — 아니면 아예 없음 (v1.8.13)
        + (isMyChatSession(s) ? sessionChatHtml(s) : '')
        + '<div class="event-signup">'
        + '<div class="reg-line"><span class="reg-count">' + esc(seat) + '</span>'
        + (namesHtml ? '<span class="reg-names">' + namesHtml + '</span>' : '')
        + '</div>'
        + signupBtn
        + '</div>'
        + '</article>';
    }).join("");
  }

  // ---------- 일정에 적어 둔 참가자 이름·인원 ----------
  //  예) "10:00 잠실 자율연습 (암갈란, 남오나, 이창호님)" → 3명
  //     "08:00 딥스 자율연습 (1)"            → 1명
  //     "AIDA2 홍길동님"                    → 1명
  //  장소·과정 이름(잠실, K26, 딥스테이션, 아이다2, 자율연습, 정기트레이닝 등)은
  //  사람 이름으로 보지 않습니다.
  var TITLE_STOPWORDS = [
    "딥스테이션", "개인트레이닝", "정기트레이닝", "개인 트레이닝", "정기 트레이닝",
    "자율연습", "프리다이빙", "추가인원", "트레이닝", "아이다", "AIDA",
    "잠실", "K26", "k26", "딥스", "보홀", "녹도", "뒷풀이", "모임",
    "버디", "강사", "수업", "연습", "투어", "코스", "과정",
    "여성", "남성", "부이", "대여", "오전", "오후"
  ];

  function nameKey(name) {
    return String(name || "").replace(/\s+/g, "").replace(/(님|씨|강사님)$/, "");
  }

  function looksLikeName(t) {
    if (!t) return false;
    if (/^[가-힣]{2,6}$/.test(t)) return true;
    if (/^[A-Za-z][A-Za-z.'-]{1,19}$/.test(t)) return true;
    return false;
  }

  function cleanNameToken(raw) {
    var t = " " + String(raw || "") + " ";
    t = t.replace(/[()\[\]{}<>「」『』]/g, " ");
    t = t.replace(/^\s*\d{1,2}\s*[:：]\s*\d{2}\s*/, " ");
    TITLE_STOPWORDS.forEach(function (w) { t = t.split(w).join(" "); });
    t = t.replace(/(강사님|님|씨)\s*$/, " ");
    t = t.replace(/[·•~!?:]+/g, " ");
    t = t.replace(/\s+/g, " ").trim();
    return t;
  }

  // 한 토막에서 "2명"·"여성 1인"·"(3)" 같은 인원 표기를 읽습니다.
  function countInToken(raw) {
    var t = String(raw || "").replace(/\s+/g, "");
    var m = t.match(/(\d{1,2})(명|인|분)/);
    if (m) return parseInt(m[1], 10);
    if (/^\d{1,2}$/.test(t)) return parseInt(t, 10);
    return 0;
  }

  function peopleInTitle(title) {
    var src = String(title || "");
    var names = [];
    var count = 0;
    var inner = [];
    var m;
    var reParen = /\(([^)]*)\)/g;
    while ((m = reParen.exec(src))) inner.push(m[1]);
    var reBracket = /\[([^\]]*)\]/g;
    while ((m = reBracket.exec(src))) inner.push(m[1]);

    var segments;
    if (inner.length) {
      segments = inner.join(",").split(/[,、·\/;]/);
    } else {
      var rest = src.replace(/^\s*\d{1,2}\s*[:：]\s*\d{2}\s*/, " ").trim();
      // 괄호가 없을 때는 '님'이 붙은 이름이 있을 때만 이름 목록으로 봅니다.
      if (!/님\s*$/.test(rest)) return { names: [], count: 0 };
      segments = rest.split(/[,、·\/;]/);
    }

    segments.forEach(function (seg) {
      var n = countInToken(seg);
      if (n > 0) {
        count += n;
        return;
      }
      var t = cleanNameToken(seg);
      if (!t) return;
      if (looksLikeName(t)) { names.push(t); return; }
      var parts = t.split(" ");
      for (var i = parts.length - 1; i >= 0; i--) {
        if (looksLikeName(parts[i])) { names.push(parts[i]); return; }
      }
    });
    return { names: names, count: count };
  }

  // 일정에 적힌 이름 + 앱 신청자를 합칩니다. 같은 사람은 한 번만 셉니다.
  function headcountOf(s) {
    var info = peopleInTitle(s && s.title);
    var regs = registrationsOf(s.id);
    var me = myUserId();
    var seen = {};
    var list = [];
    function push(name, userId) {
      var k = nameKey(name);
      if (!k || seen[k]) return;
      seen[k] = true;
      list.push({ name: name, userId: userId || null, isMine: !!userId && userId === me });
    }
    info.names.forEach(function (n) { push(n, null); });
    regs.forEach(function (r) { push(r.name, r.user_id); });
    var total = list.length;
    if (info.count > total) total = info.count;
    return { list: list, total: total, regs: regs, titleNames: info.names, extraCount: info.count };
  }

  // ---------- 이 달의 정기트레이닝 ----------
  var mtListEl = $("#mtList");
  var mtEmptyEl = $("#mtEmpty");
  var mtMonthEl = $("#mtMonthLabel");

  // 정기트레이닝 판별: 과정이 '트레이닝'이거나 제목에 '트레이닝'이 들어간 일정.
  // '개인 트레이닝'은 정기트레이닝으로 보지 않습니다.
  function isRegularTraining(s) {
    var title = String(s.title || "");
    if (/개인\s*트레이닝/.test(title)) return false;
    return s.level === "트레이닝" || title.indexOf("트레이닝") >= 0;
  }

  function renderMonthlyTraining() {
    if (!mtListEl) return;
    var y = state.viewMonth.getFullYear();
    var m = state.viewMonth.getMonth();
    if (mtMonthEl) mtMonthEl.textContent = (m + 1) + "월";

    var list = state.schedules.filter(function (s) {
      if (!isRegularTraining(s) || !s.class_date) return false;
      var d = keyToDate(s.class_date);
      return d.getFullYear() === y && d.getMonth() === m;
    }).sort(function (a, b) {
      if (a.class_date === b.class_date) return String(a.start_time).localeCompare(String(b.start_time));
      return String(a.class_date).localeCompare(String(b.class_date));
    });

    if (mtEmptyEl) mtEmptyEl.hidden = list.length > 0;
    mtListEl.hidden = list.length === 0;

    mtListEl.innerHTML = list.map(function (s) {
      var count = headcountOf(s).total;
      return '<li class="mt-row">'
        + '<button type="button" class="mt-main" data-mt-id="' + esc(s.id) + '" data-key="' + esc(s.class_date) + '">'
        + '<span class="mt-k">날짜</span>'
        + '<span class="mt-date">' + esc(mtShortDate(s.class_date)) + '</span>'
        + '<span class="mt-sep">·</span>'
        + '<span class="mt-k">장소</span>'
        + '<span class="mt-place">' + esc(s.location || "미정") + '</span>'
        + '<span class="mt-sep">·</span>'
        + '<span class="mt-time"><span class="mt-k">집합</span> ' + esc(s.start_time || "미정") + '</span>'
        + '</button>'
        + (count ? '<span class="mt-count">' + count + '명</span>' : '')
        + '</li>';
    }).join("");
  }

  // ---------- 일정 신청 / 취소 ----------
  function myUserId() { return account.userId || ""; }

  function registrationsOf(scheduleId) {
    return state.registrations.filter(function (r) { return r.schedule_id === scheduleId; });
  }

  function myRegistration(scheduleId) {
    var uid = myUserId();
    if (!uid) return null;
    var list = registrationsOf(scheduleId);
    for (var i = 0; i < list.length; i++) {
      if (list[i].user_id === uid) return list[i];
    }
    return null;
  }

  function daysUntilKey(key) {
    if (!key) return null;
    var d = keyToDate(key);
    if (isNaN(d.getTime())) return null;
    var today = startOfToday();
    return Math.round((d.getTime() - today.getTime()) / 86400000);
  }

  function refreshScheduleViews() {
    renderCalendar();
    renderDay();
    renderMonthlyTraining();
    renderChatLobby();
  }

  async function doRegister(schedule, name) {
    if (!useCloud() || !sb) {
      toast("로그인하면 일정을 신청할 수 있어요");
      openAccountSheet("signin");
      return;
    }
    state.busy = true;
    try {
      var res = await sb.rpc("register_schedule", { p_schedule_id: schedule.id, p_name: name });
      if (res.error) throw res.error;
      await refreshRegistrations();
      refreshScheduleViews();
      closeSheet();
      toast(name + "님, 신청 완료!");
    } catch (err) {
      console.error(err);
      toast("신청하지 못했어요: " + errText(err));
    } finally {
      state.busy = false;
    }
  }

  async function doCancel(schedule, userId, name) {
    if (!useCloud() || !sb) return;
    state.busy = true;
    try {
      var res = await sb.rpc("cancel_schedule_registration", {
        p_schedule_id: schedule.id,
        p_user_id: userId || null
      });
      if (res.error) throw res.error;
      await refreshRegistrations();
      refreshScheduleViews();
      closeSheet();
      toast((name ? name + "님 " : "") + "신청을 취소했어요");
    } catch (err) {
      console.error(err);
      toast("취소하지 못했어요: " + errText(err));
    } finally {
      state.busy = false;
    }
  }

  function startSignup(schedule) {
    if (!account.userId) {
      toast("로그인하면 일정을 신청할 수 있어요");
      openAccountSheet("signin");
      return;
    }
    var name = String(prefs.nickname || "").trim();
    if (!name) { openSignupNameSheet(schedule); return; }
    doRegister(schedule, name);
  }

  function openSignupNameSheet(schedule) {
    openSheet("신청자 이름",
      '<p class="sheet-text"><b>' + esc(schedule.title) + '</b><br>신청자 명단에 표시할 이름을 적어 주세요. 프로필 닉네임으로 저장됩니다.</p>'
      + '<div class="form-row"><label for="signupName">이름</label>'
      + '<input id="signupName" type="text" maxlength="20" placeholder="예: 김병선" autocomplete="name"></div>'
      + '<div class="form-actions"><button type="button" class="btn-primary" id="signupNameBtn" style="flex:1">이 이름으로 신청</button></div>'
    );

    var inputEl = $("#signupName");
    var btnEl = $("#signupNameBtn");
    async function submit() {
      var name = String(inputEl.value || "").trim();
      if (!name) { toast("이름을 입력해 주세요."); return; }
      prefs.nickname = name;
      savePrefs();
      var profileNick = $("#profileNickname");
      if (profileNick) profileNick.value = name;
      btnEl.disabled = true;
      await doRegister(schedule, name);
      btnEl.disabled = false;
    }
    if (btnEl) btnEl.addEventListener("click", submit);
    if (inputEl) {
      inputEl.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); submit(); }
      });
      setTimeout(function () { inputEl.focus(); }, 420);
    }
  }

  function startCancel(schedule, userId, name) {
    if (!account.userId) {
      toast("로그인하면 취소할 수 있어요");
      openAccountSheet("signin");
      return;
    }
    var days = daysUntilKey(schedule.class_date);
    // 수업일 3일 전부터 당일까지는 환불 불가 안내를 먼저 보여 줍니다.
    if (days !== null && days <= 3) {
      openCancelWarning(schedule, userId, name);
      return;
    }
    var who = name && name !== String(prefs.nickname || "").trim() ? name + "님 " : "";
    if (!window.confirm(who + "신청을 취소할까요?")) return;
    doCancel(schedule, userId, name);
  }

  function openCancelWarning(schedule, userId, name) {
    openSheet("신청 취소",
      '<p class="confirm-text">3일전 취소는 입장료 환불이 불가하며, 수업의 경우 1회 차감됩니다. 그래도 취소하시겠습니까?</p>'
      + '<p class="sheet-text confirm-sub">' + esc(schedule.title) + ' · ' + esc(shortDate(schedule.class_date)) + '</p>'
      + '<div class="form-actions">'
      + '<button type="button" class="btn-ghost" id="cancelNo" style="flex:1">아니오</button>'
      + '<button type="button" class="btn-danger" id="cancelYes" style="flex:1">예</button>'
      + '</div>'
    );
    var noBtn = $("#cancelNo");
    if (noBtn) noBtn.addEventListener("click", closeSheet);
    var yesBtn = $("#cancelYes");
    if (yesBtn) yesBtn.addEventListener("click", function () {
      yesBtn.disabled = true;
      doCancel(schedule, userId, name);
    });
  }

  function renderScheduleChrome() {
    if (addScheduleBtn) addScheduleBtn.hidden = !state.isAdmin;
    renderCalendar();
    renderMonthlyTraining();
    renderDay();
    renderChatLobby();
  }

  function shiftMonth(delta) {
    var cur = state.viewMonth;
    var next = new Date(cur.getFullYear(), cur.getMonth() + delta, 1);
    state.viewMonth = next;
    var today = new Date();
    if (next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth()) {
      state.selected = todayKey();
    } else {
      state.selected = dateKey(next);
    }
    refreshScheduleViews();
  }

  // ---------- 수업 폼 ----------
  var LOCATIONS = ["K26", "잠실", "딥스테이션", "보홀", "기타"];
  var LEVELS = ["AIDA1", "AIDA2", "AIDA3", "AIDA4", "트레이닝", "자율연습", "투어", "기타"];

  function openScheduleForm(item) {
    if (!state.isAdmin) {
      toast("일정 추가·수정은 관리자만 할 수 있어요.");
      return;
    }
    var isEdit = !!item;
    var s = item || {
      title: "", class_date: state.selected, start_time: "19:00", end_time: "21:00",
      location: "K26", level: "AIDA2", capacity: 6, notes: ""
    };

    var locOptions = LOCATIONS.map(function (v) {
      return '<option value="' + v + '"' + (s.location === v ? " selected" : "") + '>' + v + '</option>';
    }).join("");
    var lvOptions = LEVELS.map(function (v) {
      return '<option value="' + v + '"' + (s.level === v ? " selected" : "") + '>' + v + "</option>";
    }).join("");

    openSheet(isEdit ? "수업 수정" : "수업 추가",
      '<div class="form-row"><label for="evTitle">수업 이름</label>'
      + '<input id="evTitle" type="text" maxlength="40" placeholder="예: AIDA2 코스 1일차" value="' + esc(s.title) + '"></div>'
      + '<div class="form-grid">'
      + '<div class="form-row"><label for="evDate">날짜</label><input id="evDate" type="date" value="' + esc(s.class_date) + '"></div>'
      + '<div class="form-row"><label for="evLevel">과정</label><select id="evLevel">' + lvOptions + '</select></div>'
      + '</div>'
      + '<div class="form-grid">'
      + '<div class="form-row"><label for="evStart">시작</label><input id="evStart" type="time" value="' + esc(s.start_time) + '"></div>'
      + '<div class="form-row"><label for="evEnd">종료</label><input id="evEnd" type="time" value="' + esc(s.end_time) + '"></div>'
      + '</div>'
      + '<div class="form-grid">'
      + '<div class="form-row"><label for="evLocation">장소</label><select id="evLocation">' + locOptions + '</select></div>'
      + '<div class="form-row"><label for="evCapacity">정원 (명)</label><input id="evCapacity" type="number" min="0" max="99" inputmode="numeric" value="' + (s.capacity === null || s.capacity === undefined ? "" : s.capacity) + '"></div>'
      + '</div>'
      + '<div class="form-row"><label for="evNotes">메모 (선택)</label><textarea id="evNotes" maxlength="300" placeholder="준비물, 집합 시간 등">' + esc(s.notes || "") + '</textarea></div>'
      + '<div class="form-actions">'
      + (isEdit ? '<button type="button" class="btn-ghost" id="evDelete" style="color:var(--danger,#c0392b)">삭제</button>' : '')
      + '<button type="button" class="btn-primary" id="evSave">' + (isEdit ? "저장" : "추가") + '</button>'
      + '</div>'
      + '<p class="sheet-note">추가한 일정은 앱을 여는 모든 수강생에게 바로 보입니다.</p>'
    );

    if (isEdit && $("#evDelete")) {
      $("#evDelete").addEventListener("click", async function () {
        if (!window.confirm("'" + item.title + "' 수업을 삭제할까요?")) return;
        var delBtn = $("#evDelete");
        delBtn.disabled = true;
        try {
          await deleteScheduleRecord(item.id);
          closeSheet();
          toast("수업을 삭제했어요.");
        } catch (err) {
          console.error(err);
          toast("삭제하지 못했어요: " + (err.message || "오류"));
          delBtn.disabled = false;
        }
      });
    }

    $("#evSave").addEventListener("click", async function () {
      var title = $("#evTitle").value.trim();
      var date = $("#evDate").value;
      var start = $("#evStart").value;
      var end = $("#evEnd").value;
      if (!title) { toast("수업 이름을 입력해 주세요."); return; }
      if (!date) { toast("날짜를 선택해 주세요."); return; }
      if (!start) { toast("시작 시간을 입력해 주세요."); return; }

      var capacityVal = $("#evCapacity").value.trim();
      var payload = {
        title: title,
        class_date: date,
        start_time: start,
        end_time: end || null,
        location: $("#evLocation").value,
        level: $("#evLevel").value,
        capacity: capacityVal === "" ? null : clamp(parseInt(capacityVal, 10) || 0, 0, 99),
        notes: $("#evNotes").value.trim()
      };

      var btn = $("#evSave");
      btn.disabled = true;
      try {
        await saveScheduleRecord(payload, isEdit ? item.id : null);
        closeSheet();
        state.selected = date;
        state.viewMonth = new Date(keyToDate(date).getFullYear(), keyToDate(date).getMonth(), 1);
        refreshScheduleViews();
        toast(isEdit ? "수업을 수정했어요." : "수업을 추가했어요.");
      } catch (err) {
        console.error(err);
        toast("저장하지 못했어요: " + (err.message || "알 수 없는 오류"));
        btn.disabled = false;
      }
    });
  }

  // ---------- 버디 ----------
  var postListEl = $("#postList");
  var postListHtml = null;   // 마지막으로 그린 버디 목록 HTML (v1.8.1 — 같은 내용 재렌더 생략)
  var postFormEl = $("#postForm");
  var postContentEl = $("#postContent");
  var postNicknameEl = $("#postNickname");
  var postDateEl = $("#postDate");
  var postPoolEl = $("#postPool");
  var postPoolCustomEl = $("#postPoolCustom");

  function avatarClass(nick) {
    var sum = 0;
    for (var i = 0; i < nick.length; i++) sum += nick.charCodeAt(i);
    return sum % 4 === 0 ? "" : " v" + ((sum % 4) + 1);
  }

  function renderPosts() {
    var myTok = getClientToken();
    var posts = state.posts.slice().sort(function (a, b) {
      return String(b.created_at).localeCompare(String(a.created_at));
    });
    if (state.buddyFilter === "mine") {
      posts = posts.filter(function (p) { return p.author_token && p.author_token === myTok; });
    }
    $("#postCount").textContent = posts.length ? posts.length + "개" : "";
    $("#feedEmpty").hidden = posts.length > 0;
    if (!posts.length) {
      $("#feedEmpty").textContent = state.buddyFilter === "mine"
        ? "아직 내가 작성한 글이 없어요."
        : "아직 올라온 글이 없어요. 첫 번째 버디를 구해보세요.";
    }

    // 댓글을 글마다 filter 로 훑으면 글 수 × 댓글 수만큼 반복한다 — 한 번 묶어 둔다 (v1.8.1)
    var commentsByPost = {};
    (state.comments || []).forEach(function (c) {
      var key = c.post_id;
      (commentsByPost[key] || (commentsByPost[key] = [])).push(c);
    });

    var html = posts.map(function (p) {
      var comments = commentsByPost[p.id] || [];
      var open = !!state.openComments[p.id];
      var nick = p.nickname || "익명";
      var isMine = !!(p.author_token && p.author_token === myTok);
      var tags = "";
      if (p.tag_date) {
        tags += '<span class="post-tag"><svg><use href="#i-calendar"/></svg>' + esc(shortDate(p.tag_date)) + '</span>';
      }
      if (p.tag_pool) {
        tags += '<span class="post-tag"><svg><use href="#i-pin"/></svg>' + esc(p.tag_pool) + '</span>';
      }

      var commentsHtml = "";
      if (open) {
        var listHtml = comments.length
          ? comments.map(function (c) {
            var cNick = c.nickname || "익명";
            return '<div class="comment">'
              + '<button type="button" class="comment-name" data-act="full-nick" data-nick="' + esc(cNick) + '" title="' + esc(cNick) + '">' + esc(cNick) + '</button>'
              + '<span class="comment-text">' + esc(c.content) + '</span>'
              + (state.isAdmin
                ? '<button type="button" class="comment-del" data-act="del-comment" data-id="' + esc(c.id) + '" aria-label="댓글 삭제"><svg><use href="#i-close"/></svg></button>'
                : "")
              + '</div>';
          }).join("")
          : '<p class="comment-empty">첫 댓글을 남겨보세요.</p>';

        commentsHtml = '<div class="comments" data-comments="' + esc(p.id) + '">'
          + listHtml
          + '<form class="comment-form" data-post="' + esc(p.id) + '">'
          + '<input class="name" type="text" maxlength="12" placeholder="닉네임" value="' + esc(prefs.nickname || "") + '" aria-label="닉네임">'
          + '<input class="text" type="text" maxlength="80" placeholder="댓글 달기" aria-label="댓글" required>'
          + '<button type="submit" aria-label="댓글 등록"><svg><use href="#i-send"/></svg></button>'
          + '</form>'
          + '</div>';
      }

      var actionBtns = "";
      if (isMine || state.isAdmin) {
        actionBtns = '<div class="post-actions">'
          + '<button type="button" class="post-edit" data-act="edit-post" data-id="' + esc(p.id) + '" aria-label="글 수정">수정</button>'
          + '<button type="button" class="post-del" data-act="del-post" data-id="' + esc(p.id) + '" aria-label="글 삭제"><svg><use href="#i-trash"/></svg></button>'
          + '</div>';
      }

      var avatarHtml = p.avatar_url
        ? '<button type="button" class="avatar avatar-photo" data-act="view-avatar" data-id="' + esc(p.id) + '" aria-label="프로필 사진 크게 보기"><img src="' + esc(p.avatar_url) + '" alt=""></button>'
        : '<span class="avatar' + avatarClass(nick) + '">' + esc(nick.slice(0, 1)) + '</span>';

      return '<article class="post" data-post="' + esc(p.id) + '">'
        + '<div class="post-top">'
        + avatarHtml
        + '<div class="post-who">'
        + '<p class="post-name"><button type="button" class="post-name-btn" data-act="full-nick" data-nick="' + esc(nick) + '" title="' + esc(nick) + '">' + esc(nick) + '</button></p>'
        + '<p class="post-time">' + esc(timeAgo(p.created_at)) + '</p>'
        + '</div>'
        + actionBtns
        + '</div>'
        + '<p class="post-body">' + esc(p.content) + '</p>'
        + (tags ? '<div class="post-tags">' + tags + '</div>' : '')
        + '<div class="post-foot">'
        + '<button type="button" class="comment-toggle' + (open ? " is-open" : "") + '" data-act="toggle" data-id="' + esc(p.id) + '">'
        + '<svg><use href="#i-comment"/></svg>댓글 ' + comments.length + '</button>'
        + '<span class="post-date">' + esc(shortDate(isoDateKey(p.created_at))) + '</span>'
        + '</div>'
        + commentsHtml
        + '</article>';
    }).join("");
    // 같은 내용이면 목록 DOM 을 다시 만들지 않는다 (v1.8.1) — 폴링·세션 반영의 중복 그리기 방지
    if (html === postListHtml) return;
    postListHtml = html;
    postListEl.innerHTML = html;
  }

  function openPostEditSheet(post) {
    var isMine = !!(post && post.author_token && post.author_token === getClientToken());
    if (!post || (!isMine && !state.isAdmin)) {
      toast("본인이 작성한 글만 수정할 수 있어요.");
      return;
    }
    var presetPools = ["", "K26", "잠실", "딥스테이션", "보홀"];
    var isCustomPool = !!(post.tag_pool && presetPools.indexOf(post.tag_pool) < 0);
    var poolSel = isCustomPool ? "기타" : (post.tag_pool || "");

    openSheet(isMine ? "내 글 수정" : "글 수정 (관리자)",
      '<div class="form-row"><label for="editPostContent">내용</label>'
      + '<textarea id="editPostContent" maxlength="120">' + esc(post.content) + '</textarea></div>'
      + '<div class="form-grid">'
      + '<div class="form-row"><label for="editPostDate">날짜 (선택)</label><input id="editPostDate" type="date" value="' + esc(post.tag_date || "") + '"></div>'
      + '<div class="form-row"><label for="editPostPool">장소 (선택)</label>'
      + '<select id="editPostPool">'
      + '<option value=""' + (poolSel === "" ? " selected" : "") + '>장소 없음</option>'
      + '<option value="K26"' + (poolSel === "K26" ? " selected" : "") + '>K26</option>'
      + '<option value="잠실"' + (poolSel === "잠실" ? " selected" : "") + '>잠실</option>'
      + '<option value="딥스테이션"' + (poolSel === "딥스테이션" ? " selected" : "") + '>딥스테이션</option>'
      + '<option value="보홀"' + (poolSel === "보홀" ? " selected" : "") + '>보홀</option>'
      + '<option value="기타"' + (poolSel === "기타" ? " selected" : "") + '>기타 (직접 입력)</option>'
      + '</select></div>'
      + '</div>'
      + '<div class="form-row" id="editPostPoolCustomRow"' + (isCustomPool ? "" : " hidden") + '>'
      + '<label for="editPostPoolCustom">장소 직접 입력</label>'
      + '<input id="editPostPoolCustom" type="text" maxlength="20" placeholder="예: 성남종합운동장" value="' + esc(isCustomPool ? post.tag_pool : "") + '">'
      + '</div>'
      + '<div class="form-actions"><button type="button" class="btn-primary" id="editPostSave" style="flex:1">저장</button></div>'
    );

    var selEl = $("#editPostPool");
    var customRow = $("#editPostPoolCustomRow");
    var customInput = $("#editPostPoolCustom");
    selEl.addEventListener("change", function () {
      var show = selEl.value === "기타";
      customRow.hidden = !show;
      if (show) customInput.focus();
    });

    $("#editPostSave").addEventListener("click", async function () {
      var content = $("#editPostContent").value.trim();
      if (!content) { toast("내용을 입력해 주세요."); return; }
      var poolVal = selEl.value;
      if (poolVal === "기타") {
        poolVal = customInput.value.trim();
        if (!poolVal) { toast("장소를 직접 입력해 주세요."); customInput.focus(); return; }
      }
      var btn = $("#editPostSave");
      btn.disabled = true;
      try {
        await updatePostRecord(post.id, {
          content: content,
          tag_date: $("#editPostDate").value || null,
          tag_pool: poolVal || null
        });
        closeSheet();
        toast("글을 수정했어요.");
      } catch (err) {
        console.error(err);
        toast("수정하지 못했어요: " + (err.message || "오류"));
        btn.disabled = false;
      }
    });
  }

  // ---------- 계정 · 동기화 시트 ----------
  function authErrorText(err) {
    var msg = errText(err);
    var low = msg.toLowerCase();
    if (low.indexOf("invalid login credentials") >= 0) return "이메일이나 비밀번호가 맞지 않아요.";
    if (low.indexOf("email not confirmed") >= 0) return "메일함의 확인 링크를 먼저 눌러 주세요.";
    if (low.indexOf("already registered") >= 0) return "이미 계정이 있어요. 아래에서 로그인해 주세요.";
    if (low.indexOf("password should be at least") >= 0) return "비밀번호는 6자 이상이어야 해요.";
    if (low.indexOf("rate limit") >= 0) return "메일 발송 한도를 넘었어요. 조금 뒤에 다시 시도해 주세요.";
    if (low.indexOf("failed to fetch") >= 0 || low.indexOf("network") >= 0) return "인터넷 연결을 확인해 주세요.";
    if (low.indexOf("user not found") >= 0) return "이 이메일로는 계정을 찾지 못했어요.";
    return msg;
  }

  // ---------- AIDA 바로 로그인 (v1.7.2) ----------
  // 서버(Edge Function `aida-login`)가 AIDA EOS에 대신 로그인해 보고,
  // 성공하면 앱 세션용 magiclink 토큰을 돌려준다. 회원가입이 필요 없다.
  function aidaLoginUrl() {
    return String(CFG.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1/aida-login";
  }

  async function aidaLoginRequest(email, pw) {
    var headers = { "Content-Type": "application/json", apikey: CFG.SUPABASE_ANON_KEY };
    if (CFG.SUPABASE_ANON_KEY) headers.Authorization = "Bearer " + CFG.SUPABASE_ANON_KEY;
    var res;
    try {
      res = await fetch(aidaLoginUrl(), {
        method: "POST",
        headers: headers,
        body: JSON.stringify({ email: email, password: pw })
      });
    } catch (err) {
      return { ok: false, code: "network", message: "인터넷 연결을 확인해 주세요." };
    }
    var data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (!data) return { ok: false, code: "server_error", message: "로그인 서버가 응답하지 않았어요. 잠시 후 다시 시도해 주세요." };
    data.ok = !!data.ok;
    return data;
  }

  function aidaErrorText(r) {
    if (!r) return "로그인하지 못했어요. 잠시 후 다시 시도해 주세요.";
    if (r.code === "locked") return "AIDA 로그인이 잠시 잠겨 있어요. 8분 뒤에 다시 시도해 주세요.";
    if (r.code === "invalid_credentials") return "AIDA 이메일이나 비밀번호가 맞지 않아요.";
    if (r.code === "missing_fields") return r.message || "AIDA 이메일과 비밀번호를 모두 넣어 주세요.";
    if (r.code === "network") return "인터넷 연결을 확인해 주세요.";
    return r.message || "로그인하지 못했어요. 잠시 후 다시 시도해 주세요.";
  }

  function accountSheetHtml(mode) {
    if (!cloudConfigured()) {
      return '<p class="sheet-text">기기 간 동기화는 클라우드(Supabase)에 연결된 상태에서만 쓸 수 있어요.</p>';
    }

    if (account.userId) {
      var items = PERSONAL_KEYS.map(function (k) {
        return '<li><svg><use href="#i-check"/></svg>' + esc(PERSONAL_LABELS[k] || k) + '</li>';
      }).join("");
      return '<div class="acc-state"><span class="dot"></span><p><strong>' + esc(account.email || "로그인됨") + '</strong>이 계정으로 동기화 중</p></div>'
        + (state.isAdmin ? '<p class="admin-badge-line"><svg><use href="#i-check"/></svg>관리자 모드 — 일정 추가·수정·삭제 가능</p>' : '')
        + '<div class="acc-meta"><span>마지막 동기화 · <b id="accLastSync">' + esc(lastSyncText()) + '</b></span></div>'
        + '<p class="acc-err" id="accSyncNote" hidden></p>'
        + '<div class="admin-menu">'
        + '<button type="button" id="accSyncNow"><svg><use href="#i-reset"/></svg>지금 동기화</button>'
        + '<button type="button" id="accChangePwToggle"><svg><use href="#i-lock"/></svg>비밀번호 변경</button>'
        + '<button type="button" class="danger" id="accSignOut"><svg><use href="#i-close"/></svg>로그아웃</button>'
        + '</div>'
        + '<div id="accPwBox" hidden>'
        + '<div class="form-row"><label for="accNewPw">새 비밀번호</label><input id="accNewPw" type="password" autocomplete="new-password" placeholder="6자 이상"></div>'
        + '<div class="form-row"><label for="accNewPw2">새 비밀번호 확인</label><input id="accNewPw2" type="password" autocomplete="new-password"></div>'
        + '<p class="acc-err" id="accPwErr" hidden></p>'
        + '<div class="form-actions"><button type="button" class="btn-primary" id="accPwSave">비밀번호 바꾸기</button></div>'
        + '</div>'
        + '<ul class="acc-items">' + items + '</ul>'
        + '<p class="acc-sub">기록이 바뀌면 자동으로 올라가고, 다른 기기에서 바꾼 값은 앱으로 돌아올 때 받아옵니다. <b>아이폰 · 아이패드 · 맥북</b> 어디서든 그대로 이어져요.</p>';
    }

    var isSignUp = (mode === "signup");
    var fields = '<div class="form-row"><label for="accEmail">' + (isSignUp ? "이메일" : "AIDA 이메일") + '</label>'
      + '<input id="accEmail" type="email" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="name@example.com"></div>'
      + '<div class="form-row"><label for="accPw">' + (isSignUp ? "비밀번호" : "AIDA 비밀번호") + '</label>'
      + '<input id="accPw" type="password" autocomplete="current-password" placeholder="' + (isSignUp ? "6자 이상" : "AIDA 비밀번호") + '"></div>'
      + '<p class="acc-err" id="accErr" hidden></p>';

    if (mode === "signup") {
      return '<p class="sheet-text">이메일과 비밀번호로 계정을 만들면 기록이 클라우드에 저장돼요.</p>'
        + fields
        + '<div class="form-row"><label for="accPw2">비밀번호 확인</label>'
        + '<input id="accPw2" type="password" autocomplete="new-password"></div>'
        + '<div class="form-row acc-edu-row"><label for="accName">이름 <em>선택</em></label>'
        + '<input id="accName" type="text" maxlength="30" placeholder="교육생이면 이름을 적어 주세요"></div>'
        + '<div class="form-row acc-edu-row"><label for="accLevel">목표 과정 <em>선택</em></label>'
        + '<select id="accLevel"><option value="">과정 선택</option>'
        + '<option value="AIDA2">AIDA2 프리다이버</option>'
        + '<option value="AIDA3">AIDA3 어드밴스드</option>'
        + '<option value="AIDA4">AIDA4 마스터</option></select></div>'
        + '<div class="form-actions"><button type="button" class="btn-primary" id="accSignUp">계정 만들기</button></div>'
        + '<button type="button" class="acc-link" id="accToSignIn">이미 계정이 있어요 · 로그인</button>'
        + '<p class="acc-sub">이름·과정을 적으면 <b>교육 탭</b>의 내 과정성취표가 바로 만들어져요.</p>';
    }

    return '<p class="sheet-text"><b>AIDA 아이디(이메일)</b>와 <b>비밀번호</b>만 넣으면 따로 회원가입 없이 바로 로그인돼요.</p>'
      + fields
      + '<div class="form-actions"><button type="button" class="btn-primary" id="accSignIn">AIDA로 바로 로그인</button></div>'
      + '<p class="acc-sub">AIDA에 등록한 이메일로 로그인하면 <b>내 과정성취표·수업 신청·기록</b>이 그대로 이어져요.</p>'
      + '<p class="acc-sub">AIDA 비밀번호가 기억나지 않으면 <b>eos.aidainternational.org</b>에서 찾을 수 있어요.</p>';
  }

  function openAccountSheet(mode) {
    var signedIn = !!account.userId;
    openSheet(signedIn ? "내 계정 · 동기화" : "AIDA 로그인 · 기기 동기화", accountSheetHtml(mode || "signin"));

    var errEl = $("#accErr");
    function showErr(msg) {
      if (!errEl) { if (msg) toast(msg); return; }
      errEl.hidden = !msg;
      errEl.textContent = msg || "";
    }

    async function ensureSb() {
      if (sb) return true;
      var ok = await ensureCloud();
      return !!(ok && sb && useCloud());
    }

    if (signedIn) {
      var syncBtn = $("#accSyncNow");
      if (syncBtn) {
        syncBtn.addEventListener("click", async function () {
          var label = syncBtn.innerHTML;
          syncBtn.disabled = true;
          syncBtn.textContent = "동기화 중…";
          try {
            var n = await syncNow();
            refreshAccountSheet();
            toast(n ? "다른 기기의 기록 " + n + "건을 받아왔어요" : "이미 최신 상태예요");
          } catch (err) {
            toast("동기화하지 못했어요: " + authErrorText(err));
          } finally {
            syncBtn.disabled = false;
            syncBtn.innerHTML = label;
          }
        });
      }

      var pwToggle = $("#accChangePwToggle");
      if (pwToggle) {
        pwToggle.addEventListener("click", function () {
          var box = $("#accPwBox");
          if (!box) return;
          box.hidden = !box.hidden;
          if (!box.hidden) setTimeout(function () { var f = $("#accNewPw"); if (f) f.focus(); }, 90);
        });
      }

      var pwSave = $("#accPwSave");
      if (pwSave) {
        pwSave.addEventListener("click", async function () {
          var p1 = ($("#accNewPw") || {}).value || "";
          var p2 = ($("#accNewPw2") || {}).value || "";
          var errBox = $("#accPwErr");
          function pwErr(msg) { if (errBox) { errBox.hidden = !msg; errBox.textContent = msg || ""; } }
          if (p1.length < 6) { pwErr("비밀번호는 6자 이상으로 정해 주세요."); return; }
          if (p1 !== p2) { pwErr("두 비밀번호가 서로 달라요."); return; }
          pwErr("");
          pwSave.disabled = true;
          pwSave.textContent = "바꾸는 중…";
          try {
            if (!(await ensureSb())) throw new Error("클라우드에 연결하지 못했어요");
            var res = await sb.auth.updateUser({ password: p1 });
            if (res.error) throw res.error;
            closeSheet();
            toast("비밀번호를 바꿨어요. 다른 기기에서도 새 비밀번호로 로그인하세요.");
          } catch (err) {
            pwErr(authErrorText(err));
            pwSave.disabled = false;
            pwSave.textContent = "비밀번호 바꾸기";
          }
        });
      }

      var outBtn = $("#accSignOut");
      if (outBtn) {
        outBtn.addEventListener("click", async function () {
          if (!window.confirm("로그아웃할까요?\n\n이 기기에 있던 개인 기록은 지워지고, 다시 로그인하면 클라우드에서 그대로 불러옵니다.")) return;
          account.signingOut = true;
          outBtn.disabled = true;
          outBtn.textContent = "로그아웃 중…";
          try { await flushPendingSaves(); } catch (e) { /* ignore */ }
          try { if (sb) await sb.auth.signOut(); } catch (e) { /* ignore */ }
          await endAccountSession(true);
        });
      }
      return;
    }

    function readCreds() {
      var email = (($("#accEmail") || {}).value || "").trim();
      var pw = ($("#accPw") || {}).value || "";
      return { email: email, pw: pw };
    }

    var toSignUp = $("#accToSignUp");
    if (toSignUp) toSignUp.addEventListener("click", function () { openAccountSheet("signup"); });
    var toSignIn = $("#accToSignIn");
    if (toSignIn) toSignIn.addEventListener("click", function () { openAccountSheet("signin"); });

    var signInBtn = $("#accSignIn");
    if (signInBtn) {
      var doSignIn = async function () {
        var c = readCreds();
        if (!c.email || !c.pw) { showErr("AIDA 이메일과 비밀번호를 모두 넣어 주세요."); return; }
        showErr("");
        signInBtn.disabled = true;
        signInBtn.textContent = "로그인 중…";
        try {
          if (!(await ensureSb())) throw new Error("클라우드에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");

          // 1) AIDA 계정으로 먼저 확인한다 (회원가입 없이 바로 로그인)
          var aida = await aidaLoginRequest(c.email, c.pw);
          if (aida && aida.ok && aida.token_hash) {
            var otp = await sb.auth.verifyOtp({ token_hash: aida.token_hash, type: "magiclink" });
            if (otp.error) throw otp.error;
            account.announce = true;
            closeSheet();
            toast("AIDA 계정으로 로그인했어요");
            return;
          }

          // 2) AIDA 확인이 안 되면, 예전에 앱에서 만든 계정인지 한 번만 더 확인한다.
          if (aida && (aida.code === "invalid_credentials" || aida.code === "eos_error")) {
            var legacy = await sb.auth.signInWithPassword({ email: c.email, password: c.pw });
            if (!legacy.error) {
              account.announce = true;
              closeSheet();
              return;
            }
          }

          showErr(aidaErrorText(aida));
          signInBtn.disabled = false;
          signInBtn.textContent = "AIDA로 바로 로그인";
        } catch (err) {
          showErr(authErrorText(err));
          signInBtn.disabled = false;
          signInBtn.textContent = "AIDA로 바로 로그인";
        }
      };
      signInBtn.addEventListener("click", doSignIn);
      var pwInput = $("#accPw");
      if (pwInput) {
        pwInput.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); doSignIn(); }
        });
      }
    }

    var signUpBtn = $("#accSignUp");
    if (signUpBtn) {
      signUpBtn.addEventListener("click", async function () {
        var c = readCreds();
        var p2 = ($("#accPw2") || {}).value || "";
        if (!c.email || !c.pw) { showErr("이메일과 비밀번호를 입력해 주세요."); return; }
        if (c.pw.length < 6) { showErr("비밀번호는 6자 이상으로 정해 주세요."); return; }
        if (c.pw !== p2) { showErr("두 비밀번호가 서로 달라요."); return; }
        showErr("");
        signUpBtn.disabled = true;
        signUpBtn.textContent = "만드는 중…";
        try {
          if (!(await ensureSb())) throw new Error("클라우드에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
          var res = await sb.auth.signUp({
            email: c.email,
            password: c.pw,
            options: { emailRedirectTo: teamSiteUrl() }
          });
          if (res.error) throw res.error;
          if (res.data && res.data.session) {
            account.announce = true;
            var eduName = ($("#accName") || {}).value || "";
            var eduLevel = ($("#accLevel") || {}).value || "";
            closeSheet();
            toast("계정을 만들었어요. 기록이 이제 모든 기기에서 이어져요.");
            if (eduName.trim() && eduLevel) {
              sb.rpc("set_my_course", {
                p_name: eduName.trim(),
                p_level: eduLevel,
                p_force_level: false
              }).then(function (r) {
                if (!r || r.error) return;
                return eduLoad(true);
              }).catch(function () {});
            }
          } else {
            showErr("확인 메일을 보냈어요. 메일함에서 링크를 누른 뒤 이 화면에서 다시 로그인해 주세요.");
            signUpBtn.disabled = false;
            signUpBtn.textContent = "계정 만들기";
          }
        } catch (err) {
          showErr(authErrorText(err));
          signUpBtn.disabled = false;
          signUpBtn.textContent = "계정 만들기";
        }
      });
    }

    var resetBtn = $("#accReset");
    if (resetBtn) {
      resetBtn.addEventListener("click", async function () {
        var c = readCreds();
        if (!c.email) { showErr("이메일을 먼저 입력해 주세요."); return; }
        showErr("");
        resetBtn.disabled = true;
        resetBtn.textContent = "보내는 중…";
        try {
          if (!(await ensureSb())) throw new Error("클라우드에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
          var res = await sb.auth.resetPasswordForEmail(c.email, { redirectTo: teamSiteUrl() });
          if (res.error) throw res.error;
          showErr("");
          toast("재설정 링크를 메일로 보냈어요. 링크를 누른 뒤 계정 화면에서 새 비밀번호를 정하세요.");
        } catch (err) {
          showErr(authErrorText(err));
        } finally {
          resetBtn.disabled = false;
          resetBtn.textContent = "비밀번호를 잊었어요";
        }
      });
    }
  }

  // =========================================================
  //  교육 (v1.5.0) — 과정성취표 · 수업 신청 · 강사 알림함
  //  · 교육생 : 내 과정 · 과정성취표(강사 체크 동기화) · 잠실/딥스 수업 신청
  //  · 강사   : 알림함(확정/반려/삭제) · 교육생 성취표 관리 · 휴무일 관리
  // =========================================================
  var EDU_LEVELS = ["AIDA2", "AIDA3", "AIDA4"];

  // 레벨별 교재·공식 매뉴얼 (v1.7.6 · v1.7.7) — Supabase Storage 비공개 버킷 `manuals`에 올린 PDF를
  // 로그인한 교육생·강사에게만 Signed URL(1시간)로 열어 준다. 파일을 바꾸면 파일명의 버전을 올린다.
  //  · EDU_MANUALS          : 교육자료(수정본) — 수업에 쓰는 배포본
  //  · EDU_MANUAL_OFFICIAL  : AIDA 공식 매뉴얼(Manual) — 원서
  //  AIDA1은 공식 매뉴얼이 곧 교육자료라 두 버튼이 같은 파일을 연다(파일 중복 업로드 없음).
  var EDU_MANUALS = {
    AIDA1: { file: "AIDA1_v1.01.02KR.pdf", ver: "v1.01.02KR 2019", name: "프리다이빙 입문" },
    AIDA2: { file: "AIDA2_v1.02.00KR.pdf", ver: "v1.02.00KR 2019", name: "프리다이버 과정" },
    AIDA3: { file: "AIDA3_v1.03.00KR.pdf", ver: "v1.03.00KR 2019", name: "중급 프리다이버" },
    AIDA4: { file: "AIDA4_v1.01.00KR.pdf", ver: "v1.01.00KR 2019", name: "마스터 프리다이버" }
  };
  var EDU_MANUAL_OFFICIAL = {
    AIDA1: { file: "AIDA1_v1.01.02KR.pdf", ver: "v1.01.02KR 2019", name: "프리다이빙 입문", same: true },
    AIDA2: { file: "AIDA2_Manual_v1.03.00KR.pdf", ver: "v1.03.00KR 2019", name: "프리다이버 과정" },
    AIDA3: { file: "AIDA3_Manual_v1.03.00KR.pdf", ver: "v1.03.00KR 2019", name: "중급 프리다이버" },
    AIDA4: { file: "AIDA4_Manual_v1.02.00KR.pdf", ver: "v1.02.00KR 2019", name: "마스터 프리다이버" }
  };
  var EDU_MANUAL_BUCKET = "manuals";
  var eduManualLinks = {};   // 파일명 → { url, exp }
  var eduManualPending = {}; // 파일명 → Promise (같은 파일을 연달아 눌러도 요청은 한 번만)

  // 공휴일 — 양력 고정 공휴일. 음력 공휴일(설날·추석·부처님오신날)은
  // 강사가 '휴무일 · 신청 불가'에 직접 추가하면 주말 요금·3부 미운영이 적용됩니다.
  var EDU_HOLIDAYS = {
    "2026-12-25": "성탄절",
    "2027-01-01": "신정",
    "2027-03-01": "삼일절",
    "2027-05-05": "어린이날",
    "2027-06-06": "현충일",
    "2027-08-15": "광복절",
    "2027-10-03": "개천절",
    "2027-10-09": "한글날",
    "2027-12-25": "성탄절"
  };

  var POOL_INFO = {
    "이론": {
      name: "이론 교육",
      short: "이론",
      slots: [
        { key: "10:00", label: "10:00", weekend: true },
        { key: "14:00", label: "14:00", weekend: true },
        { key: "19:00", label: "19:00", weekend: true }
      ],
      fee: null
    },
    "잠실": {
      name: "잠실 KUA 다이빙풀장",
      short: "잠실",
      slots: [
        { key: "10:00", label: "1부 10:00", weekend: true },
        { key: "14:00", label: "2부 14:00", weekend: true },
        { key: "18:00", label: "3부 18:00", weekend: false }
      ],
      fee: { weekday: 18000, weekend: 22000 },
      rental: [
        { key: "js-suit-short", label: "반팔 수트", price: 4000 },
        { key: "js-suit-long", label: "긴팔 상의 수트", price: 3000 },
        { key: "js-cap", label: "수모", price: 1000 },
        { key: "js-longfin", label: "롱핀", price: 5000 },
        { key: "js-fins", label: "오리발", price: 3000 },
        { key: "js-mask", label: "마스크/스노클", price: 5000 },
        { key: "js-hood", label: "네오프렌 후드", price: 5000 },
        { key: "js-neck", label: "넥 웨이트", price: 3000 },
        { key: "js-computer", label: "다이빙 컴퓨터", price: 10000 }
      ]
    },
    "딥스테이션": {
      name: "딥스테이션",
      short: "딥스",
      slots: [
        { key: "08:00", label: "1부 08:00", weekend: true },
        { key: "11:00", label: "2부 11:00", weekend: true },
        { key: "14:00", label: "3부 14:00", weekend: true },
        { key: "17:00", label: "4부 17:00", weekend: true },
        { key: "20:00", label: "5부 20:00", weekend: true }
      ],
      fee: { weekday: 48000, weekend: 66000 },
      rental: [
        { key: "ds-suit-short", label: "반팔 수트", price: 0 },
        { key: "ds-suit-long", label: "긴팔 상의 수트", price: 3000 },
        { key: "ds-cap", label: "수모", price: 1000 },
        { key: "ds-longfin-pre", label: "롱핀(사전)", price: 10000 },
        { key: "ds-longfin-on", label: "롱핀(현장)", price: 15000 },
        { key: "ds-set", label: "마스크/스노클/오리발", price: 0 },
        { key: "ds-hood", label: "네오프렌 후드", price: 3000 },
        { key: "ds-neck", label: "넥 웨이트", price: 5000 },
        { key: "ds-computer", label: "다이빙 컴퓨터", price: 20000 }
      ]
    }
  };

  // 레벨별 과정 구성과 공식 AIDA 성취표 (AIDA International 기준)
  var EDU_PLANS = {
    AIDA2: {
      label: "AIDA2 프리다이버",
      summary: "이론 1일 + 수영장 3일 (잠실 1일 · 딥스테이션 2일)",
      poolSessions: 3,
      quota: [
        { pool: "이론", count: 1 },
        { pool: "잠실", count: 1 },
        { pool: "딥스테이션", count: 2 }
      ],
      groups: [
        {
          key: "theory", name: "강의실",
          items: [
            { id: "a2-t-1", name: "의료진술서" },
            { id: "a2-t-2", name: "책임면제 및 위험부담 동의서" },
            { id: "a2-t-3", name: "이론시험 (점수: __/100)", val: "score" }
          ]
        },
        {
          key: "pool", name: "제한수역",
          items: [
            { id: "a2-p-1", name: "스노클링 300m / 수영 200m" },
            { id: "a2-p-2", name: "긴장완화" },
            { id: "a2-p-3", name: "호흡법" },
            { id: "a2-p-4", name: "STA 버디하기" },
            { id: "a2-p-5", name: "STA ≥ 2분 (__분__초)", val: "time" },
            { id: "a2-p-6", name: "STA 구조" },
            { id: "a2-p-7", name: "DYN 버디하기" },
            { id: "a2-p-8", name: "DYN 핀차기" },
            { id: "a2-p-9", name: "DYN ≥ 40m (__m)", val: "dist" },
            { id: "a2-p-10", name: "DYN 구조" }
          ]
        },
        {
          key: "depth", name: "개방수역",
          items: [
            { id: "a2-d-1", name: "FIM" },
            { id: "a2-d-2", name: "랜야드 빠른 제거 (선택 사항)" },
            { id: "a2-d-3", name: "적절한 방향전환" },
            { id: "a2-d-4", name: "압력평형" },
            { id: "a2-d-5", name: "덕다이브" },
            { id: "a2-d-6", name: "CWT 자세" },
            { id: "a2-d-7", name: "CWT 유도줄 방향 읽기" },
            { id: "a2-d-8", name: "CWT 핀차기" },
            { id: "a2-d-9", name: "CWT 버디하기" },
            { id: "a2-d-10", name: "CWT 12~20m (__m)", val: "depth" },
            { id: "a2-d-11", name: "수면에서 구조" },
            { id: "a2-d-12", name: "수심 5~10m 구조" }
          ]
        }
      ]
    },
    AIDA3: {
      label: "AIDA3 어드밴스드 프리다이버",
      summary: "이론 1일 + 수영장 3일 (잠실 1일 · 딥스테이션 2일)",
      poolSessions: 3,
      quota: [
        { pool: "이론", count: 1 },
        { pool: "잠실", count: 1 },
        { pool: "딥스테이션", count: 2 }
      ],
      groups: [
        {
          key: "theory", name: "강의실",
          items: [
            { id: "a3-t-1", name: "의료진술서" },
            { id: "a3-t-2", name: "책임면제 및 위험부담 동의서" },
            { id: "a3-t-3", name: "O2, CO2 테이블" },
            { id: "a3-t-4", name: "이론시험 (점수: __/100)", val: "score" }
          ]
        },
        {
          key: "pool", name: "제한수역",
          items: [
            { id: "a3-p-1", name: "STA 버디하기" },
            { id: "a3-p-2", name: "STA ≥ 2.45분 (__분)", val: "time" },
            { id: "a3-p-3", name: "STA 구조" },
            { id: "a3-p-4", name: "DYN 부력 확인" },
            { id: "a3-p-5", name: "DYN CO2 테이블" },
            { id: "a3-p-6", name: "DYN 버디하기" },
            { id: "a3-p-7", name: "DYN 핀차기" },
            { id: "a3-p-8", name: "DYN ≥ 55m (__m)", val: "dist" },
            { id: "a3-p-9", name: "DYN 구조" }
          ]
        },
        {
          key: "depth", name: "개방수역",
          items: [
            { id: "a3-d-1", name: "중성부력" },
            { id: "a3-d-2", name: "랜야드 빠른 제거" },
            { id: "a3-d-3", name: "적절한 방향 전환" },
            { id: "a3-d-4", name: "수심 10m 마스크 분실" },
            { id: "a3-d-5", name: "수심 15m 양팔만 사용 상승" },
            { id: "a3-d-6", name: "CWT 유도줄 방향 읽기" },
            { id: "a3-d-7", name: "CWT 핀차기" },
            { id: "a3-d-8", name: "CWT 버디하기" },
            { id: "a3-d-9", name: "CWT ≥ 24~30m (__m)", val: "depth" },
            { id: "a3-d-10", name: "자유하강" },
            { id: "a3-d-11", name: "프렌젤 압력평형" },
            { id: "a3-d-12", name: "수면에서 구조" },
            { id: "a3-d-13", name: "50m 끌기" },
            { id: "a3-d-14", name: "수심 10~15m 구조" }
          ]
        }
      ]
    },
    AIDA4: {
      label: "AIDA4 마스터 프리다이버",
      summary: "이론 1일 + 수영장 4일 (딥스테이션 4일)",
      poolSessions: 4,
      quota: [
        { pool: "이론", count: 1 },
        { pool: "딥스테이션", count: 4 }
      ],
      groups: [
        {
          key: "theory", name: "강의실",
          items: [
            { id: "a4-t-1", name: "의료진술서" },
            { id: "a4-t-2", name: "책임면제 및 위험부담 동의서" },
            { id: "a4-t-3", name: "응급처치 및 심폐소생술 사본" },
            { id: "a4-t-4", name: "전신 스트레칭" },
            { id: "a4-t-5", name: "폐 스트레칭" },
            { id: "a4-t-6", name: "이론시험 (점수: __/100)", val: "score" }
          ]
        },
        {
          key: "pool", name: "제한수역",
          items: [
            { id: "a4-p-1", name: "STA 지도하기" },
            { id: "a4-p-2", name: "STA ≥ 3:30", val: "time" },
            { id: "a4-p-3", name: "STA 구조" },
            { id: "a4-p-4", name: "DYN ≥ 70m (__m)", val: "dist" },
            { id: "a4-p-5", name: "DYN 핀차기" },
            { id: "a4-p-6", name: "DYN 세이프티 ≥ 70m", val: "dist" },
            { id: "a4-p-7", name: "DYN 훈련 교육" },
            { id: "a4-p-8", name: "DYN 구조" }
          ]
        },
        {
          key: "depth", name: "개방수역",
          items: [
            { id: "a4-d-1", name: "유도줄 설치 / 매듭법" },
            { id: "a4-d-2", name: "FRC" },
            { id: "a4-d-3", name: "마우스필" },
            { id: "a4-d-4", name: "FRC + 마우스필" },
            { id: "a4-d-5", name: "수심 20m 핀 한쪽 분실" },
            { id: "a4-d-6", name: "수심 20m 마스크 분실" },
            { id: "a4-d-7", name: "VW (선택 사항)" },
            { id: "a4-d-8", name: "CWT ≥ 32~38m (__m)", val: "depth" },
            { id: "a4-d-9", name: "수심 20m 구조" },
            { id: "a4-d-10", name: "수심 15m (핀 한쪽 착용) 구조" },
            { id: "a4-d-11", name: "해안 / 배로 50m 이상 끌기" }
          ]
        }
      ]
    }
  };

  var edu = {
    loaded: false,
    loading: false,
    error: "",
    course: null,
    students: [],
    docs: [],
    // 마지막으로 고른 교육생 — 앱을 다시 열어도 그 사람으로 열린다 (v1.5.9)
    studentId: (function () { var v = lsGet("sfd.eduStudent", ""); return typeof v === "string" ? v : ""; })(),
    chipScroll: 0,
    requests: [],
    notifications: [],
    closures: [],
    addOpen: false,
    form: { kind: "수업", pool: "", date: "", slot: "", rentalItems: {}, rentalNote: "", carpool: false, poolAuto: true },
    busy: false,
    poolBusy: false,
    pollTimer: null,
    saveTimer: null,
    savedTimer: null,
    saveState: "",
    // AIDA EOS 실시간 반영 상태 (v1.8.0) — 저장 후 함수가 돌려준 짧은 결과 문구
    eosState: "",
    eosDetail: "",
    eosBusy: false,
    eosQueued: false,
    // 자격증 발급·PayPal 결제창 요청 진행 중 (v1.8.2)
    certBusy: false,
    // EOS → 앱 불러오기 진행 상태 (v1.8.3)
    pullBusy: false,
    pullState: "",
    pullSessionDone: false,
    // 저장 버튼을 누르기 전 화면에서 바뀐 내용이 있는지 (v1.7.4 — 자동 저장 없음)
    dirty: false,
    // 아직 저장하지 않은 수영장 회차·회차 날짜 (v1.7.5)
    //   폴링이 교육생 목록을 새로 받아와도 사라지지 않도록 학생 객체 밖에 둔다.
    //   예: { student: "uuid", sessions: [1, 2], dates: { 1: "2026-12-06" } }
    poolDraft: null,
    // 성취표 체크 날짜 — 강사가 고른 날짜(기본 오늘)와 저장 동시성 플래그 (v1.7.3)
    checkDate: "",
    // 이번 저장 전에 강사가 직접 누른 항목 — 예전에 체크돼 있던 항목에 오늘 날짜를 소급해 넣지 않기 위해 쓴다
    touched: {},
    // 오늘 이 화면에서 날짜가 새로 붙은 항목 — 저장 버튼을 눌렀을 때 한 번 반짝여 보여 준다
    pendingFlash: {},
    saving: false,
    saveQueued: false,
    saveQueuedManual: false,
    docsFold: null,
    doc: null,
    // 마지막으로 그린 데이터 서명 — 폴링에서 같으면 다시 그리지 않는다 (v1.7.1)
    lastRenderSig: "",
    // 마지막으로 그린 화면 HTML — 같으면 DOM 을 다시 만들지 않는다 (v1.8.1)
    lastHtml: null
  };

  function eduPlan(level) { return EDU_PLANS[level] || EDU_PLANS.AIDA2; }

  function eduLevelLabel(level) {
    var p = EDU_PLANS[level];
    return p ? p.label : (level || "AIDA2");
  }

  // ---------- 수영장 수업 회차 (v1.5.8) ----------
  // checklist JSONB 안의 전용 키에 완료한 회차 번호를 배열로 둔다.
  // 성취표 항목 id와 겹치지 않아 완료율 계산에는 섞이지 않는다.
  var EDU_POOL_KEY = "_pool_sessions";

  function eduPoolTotal(level) {
    var p = EDU_PLANS[level];
    var n = p && p.poolSessions ? Number(p.poolSessions) : 3;
    return n >= 1 ? Math.floor(n) : 3;
  }

  function eduPoolSessions(entity) {
    var raw = entity && entity.checklist ? entity.checklist[EDU_POOL_KEY] : null;
    var list = [];
    if (Object.prototype.toString.call(raw) === "[object Array]") {
      raw.forEach(function (v) {
        var n = parseInt(v, 10);
        if (!isNaN(n) && n >= 1 && list.indexOf(n) < 0) list.push(n);
      });
    }
    list.sort(function (a, b) { return a - b; });
    return list;
  }

  function eduPoolList(entity) {
    var total = eduPoolTotal(entity && entity.level);
    return eduPoolView(entity).sessions.filter(function (n) { return n <= total; });
  }

  // 회차별 완료 날짜 (v1.7.5) — checklist 전용 키 `_pool_session_dates`
  //   { "1": "2026-12-06", "2": "2026-12-13" }  · 회차 번호는 문자열 키로 둔다.
  //   예전에 날짜 없이 체크만 된 회차는 그대로 두고(완료 표시), 새로 체크할 때만 오늘 날짜가 붙는다.
  var EDU_POOL_DATES_KEY = "_pool_session_dates";

  function eduPoolDates(checklist) {
    var raw = checklist ? checklist[EDU_POOL_DATES_KEY] : null;
    var out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.keys(raw).forEach(function (k) {
      var n = parseInt(k, 10);
      var v = String(raw[k] || "");
      if (isNaN(n) || n < 1) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
      out[n] = v;
    });
    return out;
  }

  // 화면에 보여 줄 회차·회차 날짜 — 강사가 아직 저장하지 않은 변경(draft)이 있으면 그것을 먼저 본다 (v1.7.5)
  function eduPoolView(entity) {
    var d = edu.poolDraft;
    var saved = { sessions: eduPoolSessions(entity), dates: eduPoolDates(entity && entity.checklist) };
    if (!d || eduPreviewOn()) return saved;
    if (!entity || String(d.student) !== String(entity.id)) return saved;
    var dates = {};
    Object.keys(d.dates || {}).forEach(function (k) { dates[k] = d.dates[k]; });
    return { sessions: (d.sessions || []).slice(), dates: dates };
  }

  // 남은 회차 안내 — "1/3회 완료" 같은 X/Y 카운트 대신 남은 횟수만 보여준다 (v1.6.8)
  function eduPoolRemainText(entity) {
    var total = eduPoolTotal(entity && entity.level);
    var left = Math.max(0, total - eduPoolList(entity).length);
    return left ? "남은 " + left + "회" : "모두 완료";
  }

  // 과정별 회차 순서 — AIDA2·AIDA3 : 잠실 1 → 딥스 2, AIDA4 : 딥스 4 (v1.6.9)
  function eduPoolRoundPools(level) {
    var out = [];
    eduPlan(level).quota.forEach(function (q) {
      if (q.pool === "이론") return;
      for (var i = 0; i < (q.count || 0); i += 1) out.push(q.pool);
    });
    var total = eduPoolTotal(level);
    while (out.length && out.length < total) out.push(out[out.length - 1]);
    return out.slice(0, total);
  }

  function eduPoolShortName(pool) {
    if (pool === "딥스테이션") return "딥스";
    return pool || "";
  }

  // 한 수영장에서 이미 쓴 회차 — 마친 회차(앞에서부터)와 신청 건 중 큰 쪽 (v1.6.9)
  //   · 신청이 처리되고 회차 체크로 넘어가면 둘 다 잡히므로, 겹치면 한 번만 센다.
  function eduPoolUsedFor(level, entity, pool) {
    var rounds = eduPoolRoundPools(level);
    var done = eduPoolList(entity).length;
    var finished = 0;
    for (var i = 0; i < done && i < rounds.length; i += 1) {
      if (rounds[i] === pool) finished += 1;
    }
    return Math.max(eduMyRequests(pool).length, finished);
  }

  function eduPoolQuotaLeft(level, entity, pool) {
    return Math.max(0, eduQuotaFor(level, pool) - eduPoolUsedFor(level, entity, pool));
  }

  // 다음에 들어야 할 회차 — 완료한 회차 수와 남은 신청 자리를 함께 본다 (v1.6.9)
  //   · 이미 마친 회차는 앞에서부터 채워진 것으로 본다 (강사가 1→2→3 순서로 체크).
  //   · 아직 자리가 남은 첫 회차를 "다음 수업"으로 돌려준다. 모두 마쳤거나 신청이 차면 complete.
  function eduNextRound(entity) {
    var level = entity && entity.level;
    var total = eduPoolTotal(level);
    var rounds = eduPoolRoundPools(level);
    var done = eduPoolList(entity).length;
    for (var i = done; i < total; i += 1) {
      var pool = rounds[i];
      if (eduPoolQuotaLeft(level, entity, pool) > 0) {
        return { n: i + 1, total: total, pool: pool, done: false, complete: false };
      }
    }
    return { n: total, total: total, pool: "", done: true, complete: true };
  }

  // 과정 시작일 — 강사가 적은 이론 시작일이 기준, 없으면 과정을 만든 날 (v1.6.9)
  function eduCourseStartKey(entity) {
    return eduLocalInput(entity && entity.theory_at) || eduLocalInput(entity && entity.created_at) || "";
  }

  // 2026-11-01 → 2026.11.01 / 11.01
  function eduDotDate(value) {
    return String(value || "").replace(/-/g, ".");
  }
  function eduDotMonthDay(value) {
    var k = eduLocalInput(value);
    return k ? k.slice(5).replace(/-/g, ".") : "";
  }
  // 2026-11-07 → 26.11.07 (스텝처럼 좁은 칸에서 연도까지 보여 줄 때, v1.7.0)
  function eduShortYearDate(value) {
    var k = eduLocalInput(value);
    return k ? k.slice(2).replace(/-/g, ".") : "";
  }

  // ---------- 성취표 체크 날짜 (v1.7.3) ----------
  // 기존 checklist[itemId] === true 는 그대로 두고, 날짜만 전용 키에 모아 둔다.
  // (다른 코드가 !!checklist[itemId] 로 boolean 판정하는 곳을 건드리지 않는다.)
  var EDU_DATES_KEY = "_check_dates";

  function eduCheckDates(checklist) {
    var raw = checklist ? checklist[EDU_DATES_KEY] : null;
    var out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.keys(raw).forEach(function (id) {
      var v = String(raw[id] || "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) out[id] = v;
    });
    return out;
  }

  // 2026-12-07 → 12.07 (올해) / 25.12.07 (다른 해)
  function eduCheckDateShort(key) {
    var k = String(key || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return "";
    var thisYear = String(new Date().getFullYear());
    return (k.slice(0, 4) === thisYear ? k.slice(5) : k.slice(2)).replace(/-/g, ".");
  }

  function eduCheckDateBadge(checklist, id) {
    var d = eduCheckDates(checklist)[id];
    if (!d) return "";
    return '<span class="edu-date-badge" title="' + esc(d) + '">' + esc(eduCheckDateShort(d)) + '</span>';
  }

  // ---------- 성취표 기록 수치 (v1.7.4) ----------
  // STA·DYN·수심·이론점수처럼 숫자가 필요한 항목은 checklist 전용 키 `_item_values`에 담는다.
  // 성취표 PDF 판독 작업이 이미 넣어 둔 형식을 그대로 쓴다 — STA "2:20", 거리·수심 "40m", 점수 "99/100".
  var EDU_VALUES_KEY = "_item_values";
  var EDU_VALUE_TYPES = (function () {
    var map = {};
    Object.keys(EDU_PLANS).forEach(function (lv) {
      ((EDU_PLANS[lv] || {}).groups || []).forEach(function (g) {
        (g.items || []).forEach(function (it) { if (it.val) map[it.id] = it.val; });
      });
    });
    return map;
  })();

  function eduItemValueType(id) { return EDU_VALUE_TYPES[String(id || "")] || ""; }

  // checklist 에서 저장된 수치만 골라낸다 (다른 키·빈 값은 무시)
  function eduItemValues(checklist) {
    var raw = checklist ? checklist[EDU_VALUES_KEY] : null;
    var out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.keys(raw).forEach(function (id) {
      var v = raw[id];
      if (typeof v === "number") v = String(v);
      if (typeof v !== "string") return;
      v = v.trim();
      if (!v || v.length > 12) return;
      out[id] = v;
    });
    return out;
  }

  function eduNumText(n) {
    var x = Math.round(Number(n) * 10) / 10;
    return String(x);
  }

  // "2:02" → {m:2, s:2} / 형식이 아니면 null
  function eduValueTime(raw) {
    var v = String(raw || "").trim();
    if (!v) return null;
    var hit = v.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
    if (hit) return { m: parseInt(hit[1], 10), s: parseInt(hit[2], 10) };
    return null;
  }

  // 저장된 문자열 → 화면에 보일 짧은 수치 ("2:02" / "40m" / "99점")
  function eduValueText(value, type) {
    var v = String(value || "").trim();
    if (!v) return "";
    if (type === "time") {
      var t = eduValueTime(v);
      return t ? t.m + ":" + pad2(t.s) : v;
    }
    if (type === "score") {
      var n = parseInt(String(v).split("/")[0].replace(/[^\d]/g, ""), 10);
      return isNaN(n) ? v : n + "점";
    }
    var d = parseFloat(v.replace(/[^\d.]/g, ""));
    return isNaN(d) ? v : eduNumText(d) + "m";
  }

  // 체크된 항목의 기록 수치 배지 — 날짜 배지와 함께 오른쪽에 붙인다
  function eduValueBadgeHtml(checklist, id) {
    if (!checklist || !checklist[id]) return "";
    var type = eduItemValueType(id);
    if (!type) return "";
    var text = eduValueText(eduItemValues(checklist)[id], type);
    if (!text) return "";
    return '<span class="edu-value-badge" title="기록 ' + esc(text) + '">' + esc(text) + '</span>';
  }

  function eduItemBadgesHtml(checklist, id) {
    var v = eduValueBadgeHtml(checklist, id);
    var d = eduCheckDateBadge(checklist, id);
    if (!v && !d) return "";
    return '<span class="edu-badges">' + v + d + '</span>';
  }

  // 강사 화면 — 체크하면 항목 아래 한 줄로 열리는 입력칸 (분:초 / m / 점)
  function eduValueInputsHtml(checklist, item, checked) {
    var type = eduItemValueType(item.id);
    if (!type) return "";
    var raw = eduItemValues(checklist)[item.id] || "";
    var id = esc(item.id);
    var body = "";
    if (type === "time") {
      var t = eduValueTime(raw);
      body = '<input class="edu-val-input" type="text" inputmode="numeric" autocomplete="off" maxlength="2"'
          + ' data-edu-val="' + id + '" data-part="m" aria-label="' + esc(item.name) + ' 분"'
          + ' placeholder="0" value="' + esc(t ? String(t.m) : "") + '">'
        + '<span class="edu-val-unit">분</span>'
        + '<input class="edu-val-input" type="text" inputmode="numeric" autocomplete="off" maxlength="2"'
          + ' data-edu-val="' + id + '" data-part="s" aria-label="' + esc(item.name) + ' 초"'
          + ' placeholder="00" value="' + esc(t ? pad2(t.s) : "") + '">'
        + '<span class="edu-val-unit">초</span>';
    } else if (type === "score") {
      var n = parseInt(String(raw).split("/")[0].replace(/[^\d]/g, ""), 10);
      body = '<input class="edu-val-input" type="text" inputmode="numeric" autocomplete="off" maxlength="3"'
          + ' data-edu-val="' + id + '" data-part="n" aria-label="' + esc(item.name) + '"'
          + ' placeholder="0" value="' + esc(isNaN(n) ? "" : String(n)) + '">'
        + '<span class="edu-val-unit">점 / 100</span>';
    } else {
      var d = parseFloat(String(raw).replace(/[^\d.]/g, ""));
      body = '<input class="edu-val-input" type="text" inputmode="decimal" autocomplete="off" maxlength="5"'
          + ' data-edu-val="' + id + '" data-part="n" aria-label="' + esc(item.name) + ' 기록"'
          + ' placeholder="0" value="' + esc(isNaN(d) ? "" : eduNumText(d)) + '">'
        + '<span class="edu-val-unit">m</span>';
    }
    return '<div class="edu-val-row" data-edu-valrow="' + id + '"' + (checked ? '' : ' hidden') + '>'
      + body + '</div>';
  }

  // 입력칸 한 줄 → 저장 문자열 ("2:20" / "40m" / "99/100"). 빈 값이면 "", 형식 오류면 null
  function eduValueFromRow(row, type) {
    function part(name) {
      var el = row.querySelector('[data-part="' + name + '"]');
      return el && el.value != null ? String(el.value).trim() : "";
    }
    if (type === "time") {
      var mRaw = part("m"), sRaw = part("s");
      if (!mRaw && !sRaw) return "";
      var m = mRaw ? parseInt(mRaw, 10) : 0;
      var s = sRaw ? parseInt(sRaw, 10) : 0;
      if (isNaN(m) || isNaN(s) || m < 0 || s < 0) return null;
      var total = m * 60 + s;
      if (!total) return "";
      if (total > 59 * 60 + 59) return null;
      return Math.floor(total / 60) + ":" + pad2(total % 60);
    }
    var nRaw = part("n");
    if (!nRaw) return "";
    var n = parseFloat(nRaw.replace(",", "."));
    if (isNaN(n) || n <= 0) return null;
    if (type === "score") {
      if (n > 100) return null;
      return Math.round(n) + "/100";
    }
    if (n > 300) return null;
    return eduNumText(n) + "m";
  }

  // 화면에 열려 있는 입력칸 값을 모두 모은다. 체크를 풀어 닫혀 있는 항목은 저장된 값을 그대로 둔다.
  function eduGatherItemValues(prev) {
    var values = {};
    Object.keys(prev || {}).forEach(function (id) { values[id] = prev[id]; });
    $$('#eduChecklist [data-edu-valrow]').forEach(function (row) {
      if (row.hidden) return;
      var id = row.getAttribute("data-edu-valrow");
      var type = eduItemValueType(id);
      if (!type) return;
      var canon = eduValueFromRow(row, type);
      if (canon === null) return;          // 형식이 잘못된 입력 — 저장된 값을 건드리지 않는다
      if (canon) values[id] = canon;
      else delete values[id];
    });
    return values;
  }

  // 강사가 고른 체크 날짜 — 화면 입력칸 → 마지막 선택 → 오늘(KST)
  function eduCheckDateValue() {
    var el = $("#eduCheckDate");
    var v = el && el.value ? String(el.value) : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    return eduCheckDateInitial();
  }

  // 화면을 그릴 때 넣는 날짜 — 교육생을 바꾸면 다시 오늘로 돌아간다
  function eduCheckDateInitial() {
    if (edu.checkDate && /^\d{4}-\d{2}-\d{2}$/.test(edu.checkDate)) return edu.checkDate;
    return todayKey();
  }

  function eduPoolInnerHtml(entity, editable) {
    var total = eduPoolTotal(entity && entity.level);
    var list = eduPoolList(entity);
    var dates = eduPoolView(entity).dates;
    var done = list.length;
    var chips = [];
    var dateRows = [];
    for (var n = 1; n <= total; n += 1) {
      var on = list.indexOf(n) >= 0;
      var tick = on ? '<svg><use href="#i-check"/></svg>' : '';
      var d = on ? (dates[n] || "") : "";
      // 완료한 회차는 칩 안에 날짜(12.06 / 25.12.06)를 함께 보여준다 (v1.7.5)
      var chipDate = d ? '<em class="edu-pool-date">' + esc(eduCheckDateShort(d)) + '</em>' : '';
      if (editable) {
        chips.push('<button type="button" class="edu-pool-chip' + (on ? ' is-on' : '') + '"'
          + ' data-edu-act="pool-toggle" data-n="' + n + '"'
          + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
          + ' aria-label="' + n + '회차 수업 완료 ' + (on ? '해제' : '체크') + '">'
          + tick + n + '회차' + chipDate + '</button>');
        if (on) {
          dateRows.push('<label class="edu-pool-daterow"><span>' + n + '회차</span>'
            + '<input class="edu-pool-dateinput" type="date" data-edu-pooldate="' + n + '"'
            + ' value="' + esc(d) + '" aria-label="' + n + '회차 수업 날짜"></label>');
        }
      } else {
        chips.push('<span class="edu-pool-chip' + (on ? ' is-on' : '') + '">'
          + tick + n + '회차' + chipDate + '</span>');
      }
    }
    return '<div class="edu-pool-head">'
      + '<span class="edu-pool-title">수영장 수업</span>'
      + '<span class="edu-pool-meta">' + eduDeadlineChipHtml(entity)
      + (done >= total ? '' : '<span class="edu-pool-count">' + eduPoolRemainText(entity) + '</span>') + '</span>'
      + '</div>'
      + '<div class="edu-pool-chips">' + chips.join("") + '</div>'
      + (dateRows.length ? '<div class="edu-pool-datelist">' + dateRows.join("") + '</div>' : '')
      + (editable ? '<p class="edu-pool-hint">회차를 누르면 오늘 날짜로 담기고, 저장을 눌러야 저장됩니다.</p>' : '');
  }

  // 신청 현황 한 줄 — 아래 카드로 빼지 않고 회차 카드 안에 작게 붙인다 (v1.6.9)
  function eduAppliedLineHtml() {
    var list = eduStudentRequests().slice().sort(function (a, b) {
      if (a.req_date === b.req_date) return String(a.req_slot).localeCompare(String(b.req_slot));
      return String(a.req_date).localeCompare(String(b.req_date));
    });
    if (!list.length) {
      return '<div class="edu-applied is-empty">'
        + '<span class="edu-applied-label">신청</span>'
        + '<span class="edu-applied-none">아직 신청한 수업이 없어요</span></div>';
    }
    var items = list.map(function (r) {
      var practice = eduKindOf(r) === EDU_KIND_PRACTICE;
      var when = r.pool === "이론"
        ? (r.req_date ? '이론 ' + esc(eduDotMonthDay(r.req_date)) : '이론')
        : (practice ? '자율연습 ' : '') + esc(eduPoolShortName(r.pool)) + ' ' + esc(eduDotMonthDay(r.req_date)) + ' ' + esc(r.req_slot || '');
      var state = r.status === "confirmed" ? 'is-ok' : (r.status === "rejected" ? 'is-no' : 'is-wait');
      var stateText = r.status === "confirmed" ? '확정' : (r.status === "rejected" ? '반려' : '대기');
      var extra = [];
      if (Array.isArray(r.rental_items) && r.rental_items.length) extra.push('장비');
      if (r.carpool_needed) extra.push('카풀');
      if (r.total_fee) extra.push(Number(r.total_fee).toLocaleString('ko-KR') + '원');
      return '<span class="edu-applied-item">' + when
        + (extra.length ? '<i>' + extra.join(' · ') + '</i>' : '')
        + '<em class="' + state + '">' + stateText + '</em></span>';
    }).join('');
    return '<div class="edu-applied">'
      + '<span class="edu-applied-label">신청</span>'
      + '<div class="edu-applied-list">' + items + '</div></div>';
  }

  // 교육생 화면용 수영장 회차 카드 — 이론 → 1회차 → 2회차 흐름을 버튼 아닌 스텝으로 (v1.6.9)
  function eduPoolCardHtml(entity) {
    var level = entity && entity.level;
    var total = eduPoolTotal(level);
    var list = eduPoolList(entity);
    var next = eduNextRound(entity);
    var rounds = eduPoolRoundPools(level);
    var theoryOn = !!(entity && entity.theory_done);

    var steps = [];
    steps.push('<li class="edu-step' + (theoryOn ? ' is-done' : ' is-next') + '">'
      + '<span class="edu-step-mark">' + (theoryOn ? '<svg><use href="#i-check"/></svg>' : '') + '</span>'
      + '<span class="edu-step-name">이론</span>'
      + '<span class="edu-step-sub">' + (theoryOn ? esc(eduShortYearDate(entity.theory_at)) : '다음') + '</span></li>');
    var dates = eduPoolDates(entity && entity.checklist);
    for (var n = 1; n <= total; n += 1) {
      var on = list.indexOf(n) >= 0;
      var isNext = theoryOn && !on && !next.complete && next.n === n;
      // 마친 회차는 그 회차를 언제 했는지 함께 보여준다 — 12.06 / 다른 해는 25.12.06 (v1.7.5)
      var poolName = eduPoolShortName(rounds[n - 1]);
      var whenText = on
        ? (dates[n] ? (poolName ? poolName + ' ' : '') + eduCheckDateShort(dates[n]) : poolName + ' 완료')
        : poolName;
      steps.push('<li class="edu-step' + (on ? ' is-done' : '') + (isNext ? ' is-next' : '') + '">'
        + '<span class="edu-step-mark">' + (on ? '<svg><use href="#i-check"/></svg>' : '') + '</span>'
        + '<span class="edu-step-name">' + n + '회차</span>'
        + '<span class="edu-step-sub' + (on && dates[n] ? ' is-date' : '') + '">' + esc(whenText) + '</span></li>');
    }

    return '<div class="card edu-card" id="eduPoolCard">'
      + '<div class="card-head edu-card-head"><h2>수영장 수업 회차</h2>'
      + '<span class="edu-pool-meta">' + eduDeadlineChipHtml(entity)
      + (next.complete ? '' : '<span class="edu-pool-count">' + esc(eduPoolRemainText(entity)) + '</span>')
      + '</span></div>'
      + '<ol class="edu-steps">' + steps.join("") + '</ol>'
      + eduAppliedLineHtml()
      + '</div>';
  }

  function eduPoolBarHtml(entity, editable) {
    return '<div class="edu-pool-bar' + (editable ? '' : ' is-readonly') + '" id="eduPoolBar">'
      + eduPoolInnerHtml(entity, editable)
      + '</div>';
  }

  function eduPaintPoolBar(entity, editable) {
    var el = $("#eduPoolBar");
    if (!el) return;
    el.innerHTML = eduPoolInnerHtml(entity, editable);
  }

  // 교육생 칩의 "AIDA2 · 수영장 1/3" 표시도 바로 맞춘다.
  function eduPaintStudentChip(s) {
    if (!s) return;
    var chips = $$('button[data-edu-act="pick-student"]');
    chips.forEach(function (btn) {
      if (btn.getAttribute("data-id") !== s.id) return;
      var em = btn.querySelector("em");
      if (em) em.textContent = (s.level || "AIDA2") + " · 수영장 " + eduPoolRemainText(s);
    });
  }

  function eduFmtDateTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function eduLocalInput(iso) {
    if (!iso) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return String(iso);
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function eduMoney(n) { return Number(n || 0).toLocaleString("ko-KR") + "원"; }

  function eduIsOffDay(dateKeyValue) {
    if (!dateKeyValue) return false;
    if (EDU_HOLIDAYS[dateKeyValue]) return true;
    var d = keyToDate(dateKeyValue);
    if (isNaN(d.getTime())) return false;
    return d.getDay() === 0 || d.getDay() === 6;
  }

  function eduValidDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !isNaN(keyToDate(value).getTime());
  }

  function eduDayName(dateKeyValue) {
    var d = keyToDate(dateKeyValue);
    return isNaN(d.getTime()) ? "" : WEEK[d.getDay()];
  }

  function eduNeedSb() {
    return !!(useCloud() && sb && state.cloudReady);
  }

  // ---------- 교육생 화면 미리보기 (v1.6.7) ----------
  // 강사 모드에서 교육생 화면을 그대로 눌러 보되, 저장은 실제 계정에 남기지 않습니다.
  function isAdminView() {
    return !!state.isAdmin && !state.previewAsStudent;
  }

  function eduPreviewOn() {
    return !!(state.isAdmin && state.previewAsStudent);
  }

  // 미리보기 대상: 강사 화면에서 고른 교육생 (없거나 지워졌으면 목록 첫 사람)
  function eduPreviewStudent() {
    var list = edu.students || [];
    if (!list.length) return null;
    for (var i = 0; i < list.length; i += 1) {
      if (String(list[i].id) === String(state.previewStudentId)) return list[i];
    }
    return list[0] || null;
  }

  function eduPreviewCourse() {
    return eduPreviewOn() ? eduPreviewStudent() : null;
  }

  // 그 교육생의 신청만 (미리보기 중에만 쓰는 필터)
  function eduPreviewRequests() {
    var s = eduPreviewStudent();
    if (!s) return [];
    var uid = s.user_id ? String(s.user_id) : "";
    var mail = s.email ? String(s.email).toLowerCase() : "";
    return (edu.requests || []).filter(function (r) {
      if (uid && r.user_id) return String(r.user_id) === uid;
      return !!mail && String(r.email || "").toLowerCase() === mail;
    });
  }

  // 교육생 화면이 읽는 신청 목록 (미리보기 중에는 그 교육생 것만)
  function eduStudentRequests() {
    return eduPreviewOn() ? eduPreviewRequests() : (edu.requests || []);
  }

  // 미리보기 중 저장 시도 → 안내하고 막기
  function eduPreviewBlock() {
    if (!eduPreviewOn()) return false;
    toast("교육생 화면 미리보기 중이라 저장되지 않아요. 실제 저장은 교육생 계정에서 해요.");
    return true;
  }

  function eduEnterPreview() {
    if (!state.isAdmin) return;
    if (!state.previewStudentId) state.previewStudentId = edu.studentId || "";
    edu.form.kind = EDU_KIND_LESSON;
    edu.form.poolAuto = true;
    edu.form.slot = "";
    state.previewAsStudent = true;
    renderEducation();
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast("교육생 화면을 미리 보는 중이에요. 저장은 되지 않아요.");
  }

  function eduExitPreview() {
    state.previewAsStudent = false;
    edu.form.kind = EDU_KIND_LESSON;
    edu.form.poolAuto = true;
    edu.form.slot = "";
    renderEducation();
    toast("강사 화면으로 돌아왔어요.");
  }

  // ---------- 수업 / 자율연습 (v1.7.0) ----------
  //  · 같은 수업 신청란에서 '수업'(정규 회차)과 '자율연습'을 골라 신청한다.
  //  · 자율연습은 회차를 차감하지 않고 잠실·딥스테이션의 빈 시간대로 신청한다.
  var EDU_KIND_LESSON = "수업";
  var EDU_KIND_PRACTICE = "자율연습";
  var EDU_PRACTICE_POOLS = ["잠실", "딥스테이션"];   // 자율연습 장소 (요금·회차는 정규 수업과 같다)

  function eduKindOf(r) {
    return r && r.request_kind === EDU_KIND_PRACTICE ? EDU_KIND_PRACTICE : EDU_KIND_LESSON;
  }

  function eduKind() {
    return edu.form.kind === EDU_KIND_PRACTICE ? EDU_KIND_PRACTICE : EDU_KIND_LESSON;
  }

  // 수업 기한 — 이론 시작일(없으면 과정을 만든 날)로부터 1년 (v1.7.0)
  function eduDeadline(entity) {
    var start = eduCourseStartKey(entity);
    if (!start) return null;
    var d = keyToDate(start);
    if (isNaN(d.getTime())) return null;
    var due = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate());
    var days = Math.round((due.getTime() - startOfToday().getTime()) / 86400000);
    return { start: start, due: dateKey(due), days: days };
  }

  // 회차 카드 상단 배지 — 이수 완료 / 기한 만료 / 기한 ~27.11.07 · D-341
  function eduDeadlineChipHtml(entity) {
    var total = eduPoolTotal(entity && entity.level);
    if (eduPoolList(entity).length >= total) return '<span class="edu-due is-done">이수 완료</span>';
    var dl = eduDeadline(entity);
    if (!dl) return "";
    var short = dl.due.slice(2).replace(/-/g, ".");
    if (dl.days < 0) return '<span class="edu-due is-over">기한 만료 ' + esc(short) + '</span>';
    return '<span class="edu-due' + (dl.days <= 30 ? ' is-soon' : '') + '">기한 ~' + esc(short)
      + ' · ' + (dl.days === 0 ? '오늘 마감' : 'D-' + dl.days) + '</span>';
  }

  function eduFeeInfo(pool, dateKeyValue) {
    var info = POOL_INFO[pool];
    if (!info || !info.fee) {
      return { amount: 0, text: "이론 교육 · 별도 입장료 없음", kind: "" };
    }
    var off = eduIsOffDay(dateKeyValue);
    var kind = off ? "주말·공휴일" : "평일";
    if (off && pool === "잠실" && EDU_HOLIDAYS[dateKeyValue]) kind = "공휴일";
    var amount = off ? info.fee.weekend : info.fee.weekday;
    return { amount: amount, text: eduMoney(amount) + " (" + kind + ")", kind: kind };
  }

  function eduMyRequests(pool) {
    return eduStudentRequests().filter(function (r) {
      return (!pool || r.pool === pool) && r.status !== "rejected" && eduKindOf(r) === EDU_KIND_LESSON;
    });
  }

  // 자율연습 신청 — 정규 회차와 따로 센다
  function eduMyPracticeRequests() {
    return eduStudentRequests().filter(function (r) {
      return r.status !== "rejected" && eduKindOf(r) === EDU_KIND_PRACTICE;
    });
  }

  function eduQuotaFor(level, pool) {
    var plan = eduPlan(level);
    var q = plan.quota.filter(function (x) { return x.pool === pool; })[0];
    return q ? q.count : 0;
  }

  function eduRemaining(level, pool) {
    return Math.max(0, eduQuotaFor(level, pool) - eduMyRequests(pool).length);
  }

  function eduSlotAliases(slot) {
    var out = [slot.key, slot.label];
    out.push(slot.label.replace(/\s+/g, ""));
    out.push(slot.key.replace(/^0/, ""));
    return out;
  }

  // 날짜·회차별 신청 가능 여부
  function eduSlotStates(pool, dateKeyValue) {
    var info = POOL_INFO[pool];
    if (!info) return [];
    if (!eduValidDate(dateKeyValue)) {
      return info.slots.map(function (s) {
        return { key: s.key, label: s.label, disabled: true, reason: "날짜를 골라 주세요" };
      });
    }
    var today = todayKey();
    var off = eduIsOffDay(dateKeyValue);
    var closures = (edu.closures || []).filter(function (c) {
      return c.pool === pool && c.closed_date === dateKeyValue;
    });
    var fullClosed = closures.filter(function (c) { return !c.slot; })[0];
    var holidayName = EDU_HOLIDAYS[dateKeyValue];

    return info.slots.map(function (s) {
      var state = { key: s.key, label: s.label, disabled: false, reason: "" };
      if (dateKeyValue < today) {
        state.disabled = true; state.reason = "지난 날짜";
        return state;
      }
      if (fullClosed) {
        state.disabled = true;
        state.reason = fullClosed.reason ? "신청 불가 · " + fullClosed.reason : "신청 불가 · 휴무일";
        return state;
      }
      if (pool === "잠실" && !s.weekend && off) {
        state.disabled = true;
        state.reason = "주말·공휴일 미운영";
        return state;
      }
      var aliases = eduSlotAliases(s);
      var hit = closures.filter(function (c) {
        return c.slot && aliases.indexOf(String(c.slot).trim()) >= 0;
      })[0];
      if (hit) {
        state.disabled = true;
        state.reason = hit.reason ? "신청 불가 · " + hit.reason : "신청 불가";
        return state;
      }
      if (holidayName) state.holiday = holidayName;
      return state;
    });
  }

  // 목록에는 서명 이미지(signature_data · guardian_signature_data)처럼 큰 값은 빼고
  // 화면에 쓰는 가벼운 칼럼만 받는다. 서류는 열거나 인쇄할 때 단건으로 받아온다. (v1.7.1)
  var DOC_LIST_COLUMNS = "id,user_id,email,student_name,doc_type,payload,signed_date,created_at,updated_at";

  // ---------- 불러오기 ----------
  async function eduLoad(force) {
    if (!eduNeedSb()) {
      edu.loaded = true;
      edu.error = useCloud() ? "" : "local";
      renderEducation();
      return;
    }
    if (edu.loading) return;
    edu.loading = true;
    edu.error = "";
    var editing = eduIsEditing();
    try {
      var isAdminLoad = !!(account.userId && state.isAdmin);
      // 쿼리를 한 번에 보내고 함께 기다린다 (직렬 await 로 쌓이던 지연을 없앱니다)
      var jobs = [
        sb.from("pool_closures").select("id,pool,closed_date,slot,reason").order("closed_date", { ascending: true })
      ];
      if (isAdminLoad) {
        jobs.push(sb.from("student_courses").select("*").order("student_name", { ascending: true }));
        jobs.push(sb.from("course_requests").select("*").order("created_at", { ascending: false }).limit(300));
        jobs.push(sb.from("admin_notifications").select("*").eq("is_deleted", false).order("created_at", { ascending: false }).limit(120));
        jobs.push(sb.from("student_documents").select(DOC_LIST_COLUMNS).order("updated_at", { ascending: false }).limit(400));
      } else if (account.userId) {
        jobs.push(sb.from("student_courses").select("*"));
        jobs.push(sb.from("course_requests").select("*").order("req_date", { ascending: true }));
        jobs.push(sb.from("student_documents").select(DOC_LIST_COLUMNS));
      }
      var res = await Promise.all(jobs);
      res.forEach(function (r) { if (r && r.error) throw r.error; });
      edu.closures = res[0].data || [];

      if (isAdminLoad) {
        edu.students = res[1].data || [];
        if (edu.studentId && !edu.students.some(function (s) { return s.id === edu.studentId; })) {
          edu.studentId = "";
          lsSet("sfd.eduStudent", "");
        }
        if (!edu.studentId && edu.students.length) edu.studentId = edu.students[0].id;
        edu.requests = res[2].data || [];
        edu.notifications = res[3].data || [];
        edu.docs = res[4].data || [];
        docPruneCache(edu.docs);
        edu.course = null;
      } else if (account.userId) {
        edu.course = (res[1].data && res[1].data[0]) || null;
        edu.requests = res[2].data || [];
        edu.docs = res[3].data || [];
        docPruneCache(edu.docs);
        edu.students = [];
        edu.notifications = [];
      } else {
        edu.course = null;
        edu.students = [];
        edu.docs = [];
        edu.requests = [];
        edu.notifications = [];
      }
    } catch (err) {
      edu.error = errText(err) || "불러오지 못했어요";
      console.warn("[SFD] 교육 데이터 불러오기 실패", err);
    } finally {
      edu.loading = false;
      edu.loaded = true;
      if (!(editing && !force)) {
        // 받아온 데이터가 지난번 화면 그대로면 #eduBody 를 다시 그리지 않는다 (20초 폴링 대응)
        if (force || eduDataSig() !== edu.lastRenderSig) renderEducation({ keepScroll: true });
      }
      // 내 과정(이름) 정보가 이제 들어왔으니 서약서 팝업을 한 번 더 확인한다 (v1.8.7)
      if (account.userId) dsMaybePopup();
    }
  }

  // 화면에 보이는 값(학생·신청·알림·서류·휴무일·과정)이 바뀌었는지만 싸게 판별하는 서명 (v1.7.1)
  function eduHashStr(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return String(h) + ":" + str.length;
  }

  function eduDataSig() {
    var raw = [
      state.isAdmin ? "A" : "S",
      state.previewAsStudent ? "P" + (state.previewStudentId || "") : "",
      account.userId || "",
      edu.studentId || "",
      edu.error || "",
      edu.loaded ? "1" : "0",
      JSON.stringify(edu.students || []),
      JSON.stringify(edu.course || null)
    ];
    raw.push((edu.requests || []).map(function (r) {
      return [r.id, r.status, r.req_date, r.req_slot, r.pool, r.request_kind || "", r.confirmed_at || "", r.fee_text || ""].join("~");
    }).join("|"));
    raw.push((edu.notifications || []).map(function (n) {
      return [n.id, n.is_read ? 1 : 0, n.doc_id || "", n.created_at || ""].join("~");
    }).join("|"));
    raw.push((edu.docs || []).map(function (d) {
      return [d.id, d.doc_type, d.updated_at || "", d.signed_date || "", d.student_name || ""].join("~");
    }).join("|"));
    raw.push((edu.closures || []).map(function (c) {
      return [c.id || "", c.pool, c.closed_date, c.slot || "", c.reason || ""].join("~");
    }).join("|"));
    return eduHashStr(raw.join("#"));
  }

  function eduIsEditing() {
    var a = document && document.activeElement;
    return !!(a && a.closest && a.closest("#eduBody") && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }

  // 화면에서 아직 저장하지 않은 체크·수치·이론 상태를 잠시 담아 둔다 (v1.7.4 — 자동 저장 없음)
  function eduCaptureDraft() {
    var host = $("#eduChecklist");
    if (!host) return null;
    var checks = {};
    $$('input[data-edu-check]', host).forEach(function (c) { checks[c.getAttribute("data-edu-check")] = !!c.checked; });
    var values = {};
    $$('[data-edu-valrow]', host).forEach(function (row) {
      var id = row.getAttribute("data-edu-valrow");
      var parts = {};
      $$('input[data-part]', row).forEach(function (i) { parts[i.getAttribute("data-part")] = i.value; });
      values[id] = parts;
    });
    var th = $("#eduTheoryDone");
    return {
      student: edu.studentId,
      checks: checks,
      values: values,
      theory: th ? !!th.checked : null
    };
  }

  function eduRestoreDraft(d) {
    if (!d || d.student !== edu.studentId) return;
    var host = $("#eduChecklist");
    if (!host) return;
    $$('input[data-edu-check]', host).forEach(function (c) {
      var id = c.getAttribute("data-edu-check");
      if (Object.prototype.hasOwnProperty.call(d.checks, id)) c.checked = d.checks[id];
    });
    $$('[data-edu-valrow]', host).forEach(function (row) {
      var id = row.getAttribute("data-edu-valrow");
      var parts = d.values[id] || {};
      $$('input[data-part]', row).forEach(function (i) {
        var key = i.getAttribute("data-part");
        if (parts[key] !== undefined) i.value = parts[key];
      });
      var cb = host.querySelector('input[data-edu-check="' + String(id).replace(/"/g, "") + '"]');
      row.hidden = !(cb && cb.checked);
    });
    var th = $("#eduTheoryDone");
    if (th && d.theory !== null) th.checked = d.theory;
    eduUpdateProgressBar();
  }

  function eduStartPoll() {
    eduStopPoll();
    edu.pollTimer = setInterval(function () {
      if (state.tab === "edu" && document.visibilityState === "visible") {
        eduLoad(false).catch(function () {});
      }
    }, 20000);
  }

  function eduStopPoll() {
    if (edu.pollTimer) { clearInterval(edu.pollTimer); edu.pollTimer = null; }
  }

  // 교육 화면을 '지금 보이지 않을 때' 미리 그려 두는 일정 (v1.8.1)
  //  · 첫 화면(홈)을 그리는 순간에 교육생·서류 목록까지 만들면 부팅이 그만큼 느려진다.
  //  · 그렇다고 탭을 열 때까지 안 그리면 탭 전환이 늦어지므로, 첫 화면이 끝난 뒤 유휴 시간에 미리 만든다.
  //    (iOS Safari 에는 requestIdleCallback 이 없어 setTimeout 으로 대신한다)
  var eduIdleTimer = null;
  function eduCancelIdleRender() {
    if (!eduIdleTimer) return;
    if (window.cancelIdleCallback) window.cancelIdleCallback(eduIdleTimer);
    else clearTimeout(eduIdleTimer);
    eduIdleTimer = null;
  }
  function eduScheduleIdleRender() {
    if (eduIdleTimer || state.tab === "edu" || !account.userId || !edu.loaded || !bootDone) return;
    var run = function () {
      eduIdleTimer = null;
      if (state.tab === "edu") return;      // 그사이 사용자가 탭을 열었다 — 그때 이미 그렸다
      renderEducation({ force: true });
    };
    if (window.requestIdleCallback) eduIdleTimer = window.requestIdleCallback(run, { timeout: 4000 });
    else eduIdleTimer = window.setTimeout(run, 1500);
  }

  // ---------- 화면 ----------
  // opts.keepScroll — 폴링처럼 데이터만 새로 받아 다시 그릴 때 화면 스크롤 위치를 그대로 둔다 (v1.7.1)
  function renderEducation(opts) {
    var body = $("#eduBody");
    if (!body) return;
    // 교육 탭을 보고 있지 않으면 그리지 않는다 (v1.8.1)
    //  · 이 화면은 교육생 칩(46명) + 선택한 교육생 성취표 + 서류 목록(최대 400건) + 알림함 + 휴무일을
    //    한 번에 만드는 앱에서 가장 무거운 DOM 이다. 홈을 보는 동안 보이지도 않는 이 화면을 뒤에서
    //    만들면 그만큼 첫 화면과 탭 전환이 느려진다.
    //  · 데이터(eduLoad)는 그대로 미리 받아 두고, 보이지 않을 때는 유휴 시간에 미리 그려 둔다
    //    (eduScheduleIdleRender). 탭을 열면 setTab() 이 곧바로 그린다.
    if (state.tab !== "edu" && !(opts && opts.force)) { eduScheduleIdleRender(); return; }
    if (state.tab === "edu") eduCancelIdleRender();
    eduRenderPreviewChrome();

    if (!useCloud()) {
      body.innerHTML = '<div class="card edu-card"><p class="edu-empty">교육 기능은 클라우드(Supabase)에 연결된 상태에서 쓸 수 있어요.</p></div>';
      edu.lastHtml = null;
      edu.lastRenderSig = eduDataSig();
      return;
    }
    if (!account.userId) {
      body.innerHTML = eduLoginGateHtml();
      edu.lastHtml = null;
      edu.lastRenderSig = eduDataSig();
      return;
    }
    if (!edu.loaded) {
      body.innerHTML = '<div class="card edu-card"><p class="edu-empty">과정 정보를 불러오는 중…</p></div>';
      edu.lastHtml = null;
      if (!edu.loading) eduLoad(false).catch(function () {});
      return;
    }

    var html = "";
    if (isAdminView()) {
      html = eduAdminHtml();
    } else {
      html = eduStudentHtml();
    }
    if (edu.error && edu.error !== "local") {
      html = '<div class="card edu-card edu-error-card"><p class="edu-empty">' + esc(edu.error) + '</p>'
        + '<button type="button" class="btn-ghost btn-small" data-edu-act="reload">다시 불러오기</button></div>' + html;
    }
    // 지난번과 같은 HTML 이면 DOM 을 다시 만들지 않는다 (v1.8.1)
    //  · 20초 폴링·세션 반영이 바뀐 것 없는 같은 내용으로 #eduBody 전체를 다시 그리던 비용을 없앤다.
    //  · html 은 화면 상태에서만 나오는 문자열이라, 같다면 지금 화면이 곧 정답이다(입력 중인 값도 그대로).
    if (html === edu.lastHtml) { edu.lastRenderSig = eduDataSig(); return; }
    edu.lastHtml = html;
    var keepScroll = !!(opts && opts.keepScroll);
    // 저장 버튼을 누르기 전에 폴링·다른 화면 작업으로 다시 그려져도 입력 중인 내용을 잃지 않게 한다 (v1.7.4)
    var draft = edu.dirty ? eduCaptureDraft() : null;
    var prevChipScroll = eduReadChipScroll(); // 세로 스크롤 위치 (v1.8.15)
    var prevDetails = eduCaptureDetails();
    var prevScroll = keepScroll ? eduPageScrollTop() : 0;
    body.innerHTML = html;
    if (draft) { eduRestoreDraft(draft); eduPaintSaveState(); }
    // 목록 스크롤은 다시 그려도 그 자리에 그대로 두고, 위치가 없을 때만 선택된 칩이 보이게 맞춘다.
    eduRestoreChipScroll(prevChipScroll);
    eduRestoreDetails(prevDetails);
    edu.lastRenderSig = eduDataSig();
    requestAnimationFrame(function () {
      if (eduRestoreChipScroll(prevChipScroll) && !edu.chipScroll) eduRevealActiveChip();
      if (prevScroll) window.scrollTo(0, prevScroll);
    });
  }

  // #eduBody 안에서 펼쳐 둔 <details> 상태 — 다시 그려도 그대로 유지한다 (v1.7.1)
  function eduCaptureDetails() {
    var body = $("#eduBody");
    if (!body || !body.querySelectorAll) return null;
    var nodes = body.querySelectorAll("details");
    if (!nodes.length) return null;
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      out.push({ k: nodes[i].getAttribute("data-edu-key") || "", o: !!nodes[i].open });
    }
    return out;
  }

  function eduRestoreDetails(saved) {
    if (!saved) return;
    var body = $("#eduBody");
    if (!body || !body.querySelectorAll) return;
    var nodes = body.querySelectorAll("details");
    if (!nodes.length) return;
    var byKey = {};
    saved.forEach(function (s) { if (s.k) byKey[s.k] = s.o; });
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var key = node.getAttribute("data-edu-key") || "";
      if (key && Object.prototype.hasOwnProperty.call(byKey, key)) node.open = byKey[key];
      else if (!key && saved[i] && !saved[i].k) node.open = saved[i].o;
    }
  }

  function eduPageScrollTop() {
    var el = document.scrollingElement || document.documentElement;
    return (window.pageYOffset || (el && el.scrollTop) || 0);
  }

  // 강사 모드 보기/미리보기 버튼과 미리보기 배너 (v1.6.7)
  function eduRenderPreviewChrome() {
    var isAdmin = !!(account.userId && state.isAdmin);
    var on = isAdmin && state.previewAsStudent;
    var chip = $("#eduModeChip");
    if (chip) chip.hidden = !isAdmin || on;
    var btn = $("#eduPreviewBtn");
    if (btn) btn.hidden = !isAdmin || on;
    var bar = $("#eduPreviewBar");
    if (!bar) return;
    bar.hidden = !on;
    if (!on) { bar.innerHTML = ""; return; }
    var s = eduPreviewStudent();
    var options = (edu.students || []).map(function (st) {
      return '<option value="' + esc(st.id) + '"'
        + (s && String(st.id) === String(s.id) ? ' selected' : '') + '>'
        + esc(eduStudentLabel(st, true) || st.email || "교육생") + '</option>';
    }).join("");
    bar.innerHTML = '<span class="edu-preview-tag"><svg><use href="#i-users"/></svg>교육생 화면 미리보기</span>'
      + (options
        ? '<select class="edu-preview-select" id="eduPreviewStudent" aria-label="미리 볼 교육생">'
          + (s ? '' : '<option value="">교육생 없음</option>') + options + '</select>'
        : '')
      + '<button type="button" class="edu-preview-exit" id="eduPreviewExit">강사 화면으로 돌아가기</button>';
    var sel = $("#eduPreviewStudent");
    if (sel) {
      sel.addEventListener("change", function () {
        state.previewStudentId = sel.value;
        edu.form.kind = EDU_KIND_LESSON;
        edu.form.poolAuto = true;
        edu.form.slot = "";
        clearTimeout(edu.saveTimer);
        renderEducation();
      });
    }
    var exitBtn = $("#eduPreviewExit");
    if (exitBtn) exitBtn.addEventListener("click", eduExitPreview);
  }

  function eduLoginGateHtml() {
    return '<div class="card edu-card edu-gate">'
      + '<div class="edu-gate-icon"><svg><use href="#i-edu"/></svg></div>'
      + '<h2 class="edu-gate-title">교육생 로그인</h2>'
      + '<p class="edu-gate-text">AIDA에 등록한 <b>이메일</b>과 <b>비밀번호</b>만 넣으면 회원가입 없이 바로 로그인돼요. 로그인하면 내 과정·과정성취표·수업 신청이 열려요.</p>'
      + '<button type="button" class="btn-primary edu-gate-btn" data-edu-act="login">AIDA로 바로 로그인</button>'
      + '<p class="edu-note">로그인하지 않아도 앱의 다른 기능은 그대로 쓸 수 있어요.</p>'
      + '</div>';
  }

  // ---------- 강사 화면 ----------
  function eduAdminHtml() {
    return eduNotificationsHtml() + eduDocsOverviewHtml() + eduStudentManagerHtml() + eduClosuresHtml();
  }

  function eduRequestById(id) {
    return (edu.requests || []).filter(function (r) { return r.id === id; })[0] || null;
  }

  function eduExtraBadges(req) {
    var out = "";
    if (req && req.rental_needed) out += '<span class="edu-chip is-rent">장비대여</span>';
    if (req && req.carpool_needed) out += '<span class="edu-chip is-carpool">카풀</span>';
    return out;
  }

  function eduStatusChip(status) {
    if (status === "confirmed") return '<span class="edu-chip is-ok">확정됨</span>';
    if (status === "rejected") return '<span class="edu-chip is-no">반려됨</span>';
    return '<span class="edu-chip is-wait">대기 중</span>';
  }

  function eduNotificationsHtml() {
    var list = edu.notifications || [];
    var unread = list.filter(function (n) { return !n.is_read; }).length;
    var items = list.map(function (n) {
      var isDoc = n.kind === "document" || !!n.doc_id;
      var req = !isDoc && n.request_id ? eduRequestById(n.request_id) : null;
      var status = req ? req.status : "";
      var actions = (isDoc
          ? '<button type="button" class="edu-nbtn is-view" data-edu-act="open-doc-noti" data-id="' + esc(n.doc_id || "") + '"'
            + (n.doc_id ? '' : ' disabled') + '>서류 보기</button>'
          : '<button type="button" class="edu-nbtn is-ok" data-edu-act="noti-confirm" data-id="' + esc(n.id) + '"'
            + (!req || status === "confirmed" ? ' disabled' : '') + '>확정</button>'
            + '<button type="button" class="edu-nbtn is-no" data-edu-act="noti-reject" data-id="' + esc(n.id) + '"'
            + (!req || status === "rejected" ? ' disabled' : '') + '>반려</button>')
        + '<button type="button" class="edu-nbtn" data-edu-act="noti-read" data-id="' + esc(n.id) + '"'
        + (n.is_read ? ' disabled' : '') + '>확인</button>'
        + '<button type="button" class="edu-nbtn is-del" data-edu-act="noti-delete" data-id="' + esc(n.id) + '">삭제</button>';
      return '<li class="edu-noti' + (n.is_read ? ' is-read' : '') + (isDoc ? ' is-doc' : '') + '">'
        + '<div class="edu-noti-top">'
        + '<span class="edu-noti-dot" aria-hidden="true"></span>'
        + '<strong>' + esc(n.title) + '</strong>'
        + (isDoc ? '<span class="edu-chip is-doc">서류</span>' : '')
        + (req ? eduExtraBadges(req) : '')
        + (status ? eduStatusChip(status) : '')
        + '</div>'
        + '<p class="edu-noti-body">' + esc(n.body) + '</p>'
        + '<div class="edu-noti-foot"><span class="edu-mini">' + esc(timeAgo(n.created_at)) + '</span>'
        + '<div class="edu-noti-actions">' + actions + '</div></div>'
        + '</li>';
    }).join("");

    return '<div class="card edu-card" id="eduNotiCard">'
      + '<div class="card-head edu-card-head">'
      + '<h2><svg class="edu-head-icon"><use href="#i-bell"/></svg>알림함'
      + (unread ? '<span class="edu-badge">' + unread + '</span>' : '')
      + '</h2>'
      + '<button type="button" class="link-btn" data-edu-act="reload">새로고침</button>'
      + '</div>'
      + (items
        ? '<ul class="edu-noti-list">' + items + '</ul>'
        : '<p class="edu-empty">새 알림이 없어요.</p>')
      + '</div>';
  }

  function eduSelectedStudent() {
    return (edu.students || []).filter(function (s) { return s.id === edu.studentId; })[0] || null;
  }

  // ---------- 동명이인 구분 (v1.7.8) ----------
  // 같은 이름이 여럿이면 등록 순(created_at → id)으로 두 번째부터 '이름 (2)', '이름 (3)' …
  // 화면 표시용일 뿐 DB 의 name 값은 건드리지 않는다.
  // 교육생은 자기 이름에 번호가 붙으면 이상하므로 강사 화면에서만 쓰고, 교육생 화면은 늘 본명 그대로.
  function eduNameKey(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function eduStudentsInRegisterOrder() {
    return (edu.students || []).slice().sort(function (a, b) {
      var ca = String(a.created_at || "");
      var cb = String(b.created_at || "");
      if (ca !== cb) return ca < cb ? -1 : 1;
      var ia = String(a.id || "");
      var ib = String(b.id || "");
      return ia < ib ? -1 : (ia > ib ? 1 : 0);
    });
  }

  // { 교육생 id → '이름 (2)' } — 이름이 겹치지 않는 사람은 이름 그대로
  // 이름 목록이 그대로면 다시 정렬하지 않도록 한 번 만들어 둔다.
  function eduStudentLabels() {
    var list = edu.students || [];
    var sig = list.map(function (s) { return s.id + ":" + eduNameKey(s.student_name); }).join(",");
    if (edu.nameLabelSig === sig) return edu.nameLabelMap;
    var seen = {};
    var map = {};
    eduStudentsInRegisterOrder().forEach(function (s) {
      var key = eduNameKey(s.student_name) || eduNameKey(s.email);
      if (!key) return;
      seen[key] = (seen[key] || 0) + 1;
      map[String(s.id)] = seen[key] > 1 ? key + " (" + seen[key] + ")" : key;
    });
    edu.nameLabelSig = sig;
    edu.nameLabelMap = map;
    return map;
  }

  // 강사 화면용 이름. force 를 주면 미리보기 중이라도 번호를 붙인다(강사가 고르는 목록 등).
  function eduStudentLabel(student, force) {
    if (!student) return "";
    var plain = eduNameKey(student.student_name) || String(student.email || "");
    if (!force && !isAdminView()) return plain;
    return eduStudentLabels()[String(student.id)] || plain;
  }

  // 서류는 교육생 id 가 아니라 user_id·이메일로 이어져 있어서, 같은 사람을 찾아 이름표를 붙인다
  function eduDocLabel(doc) {
    var plain = eduNameKey(doc && doc.student_name);
    if (!plain) return "—";
    if (!isAdminView()) return plain;
    var list = edu.students || [];
    for (var i = 0; i < list.length; i += 1) {
      var s = list[i];
      if (eduNameKey(s.student_name) !== plain) continue;
      var sameUser = doc.user_id && s.user_id && String(doc.user_id) === String(s.user_id);
      var sameMail = doc.email && s.email && String(doc.email).toLowerCase() === String(s.email).toLowerCase();
      if (sameUser || sameMail) return eduStudentLabel(s) || plain;
    }
    return plain;
  }

  // 교육생 목록의 세로 스크롤 위치 — 다시 그려도 그 자리에 그대로 둔다 (v1.5.9 · v1.8.15 세로 스크롤)
  function eduChipWrap() {
    var body = $("#eduBody");
    return body ? body.querySelector(".edu-student-chips") : null;
  }

  function eduReadChipScroll() {
    var wrap = eduChipWrap();
    // 숨겨진 탭에서는 높이가 0으로 잠혀 위치를 읽을 수 없으니 저장값을 그대로 둔다.
    if (wrap && wrap.clientHeight > 0) edu.chipScroll = wrap.scrollTop || 0;
    return edu.chipScroll || 0;
  }

  function eduRestoreChipScroll(value) {
    var wrap = eduChipWrap();
    if (!wrap || wrap.clientHeight <= 0) return false;
    var target = Math.max(0, Number(value) || 0);
    var max = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
    wrap.scrollTop = Math.min(target, max);
    edu.chipScroll = wrap.scrollTop || 0;
    return true;
  }

  function eduRevealActiveChip() {
    var wrap = eduChipWrap();
    if (!wrap || wrap.clientHeight <= 0) return false;
    var act = wrap.querySelector(".edu-student-chip.is-active");
    if (!act) return false;
    var wr = wrap.getBoundingClientRect();
    var ar = act.getBoundingClientRect();
    if (ar.top < wr.top) wrap.scrollTop = Math.max(0, wrap.scrollTop - (wr.top - ar.top) - 8);
    else if (ar.bottom > wr.bottom) wrap.scrollTop = wrap.scrollTop + (ar.bottom - wr.bottom) + 8;
    edu.chipScroll = wrap.scrollTop || 0;
    return true;
  }

  // 전체를 다시 그리지 않고 선택 표시·성취표만 바꾼다 (칩 스크롤이 튀지 않게)
  function eduPaintStudentSelection() {
    $$('button[data-edu-act="pick-student"]').forEach(function (btn) {
      var on = btn.getAttribute("data-id") === edu.studentId;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function eduPaintEditor() {
    var host = $("#eduEditorHost");
    if (!host) { renderEducation(); return; }
    var s = eduSelectedStudent();
    if (s) host.innerHTML = eduStudentEditorHtml(s);
    else if (!(edu.students || []).length) host.innerHTML = '<p class="edu-empty">아직 등록된 교육생이 없어요. 이메일로 추가해 주세요.</p>';
    else host.innerHTML = "";
  }

  function eduStudentManagerHtml() {
    var chips = (edu.students || []).map(function (s) {
      var on = s.id === edu.studentId;
      return '<button type="button" class="edu-student-chip' + (on ? ' is-active' : '') + '" data-edu-act="pick-student" data-id="' + esc(s.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + '<span class="edu-chip-name">' + esc(eduStudentLabel(s) || s.email) + '</span>'
        + '<em>' + esc(s.level || "AIDA2") + ' · 수영장 ' + esc(eduPoolRemainText(s)) + '</em>'
        + '</button>';
    }).join("");

    var addForm = edu.addOpen
      ? '<div class="edu-add-form">'
        + '<div class="edu-add-row">'
        + '<input class="field" id="eduAddEmail" type="email" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="교육생 이메일">'
        + '<input class="field" id="eduAddName" type="text" maxlength="30" placeholder="이름">'
        + '</div>'
        + '<div class="edu-add-row">'
        + '<select class="select-field" id="eduAddLevel">'
        + EDU_LEVELS.map(function (l) { return '<option value="' + l + '">' + l + '</option>'; }).join("")
        + '</select>'
        + '<button type="button" class="btn-primary btn-small" data-edu-act="add-student">추가</button>'
        + '<button type="button" class="btn-ghost btn-small" data-edu-act="toggle-add">취소</button>'
        + '</div>'
        + '<p class="edu-note">이메일만 먼저 등록해 두면, 교육생이 같은 이메일로 가입할 때 자동으로 연결됩니다.</p>'
        + '</div>'
      : '';

    var body = "";
    var s = eduSelectedStudent();
    if (s) {
      body = eduStudentEditorHtml(s);
    } else if (!edu.students.length) {
      body = '<p class="edu-empty">아직 등록된 교육생이 없어요. 이메일로 추가해 주세요.</p>';
    }

    return '<div class="card edu-card">'
      + '<div class="card-head edu-card-head"><h2>교육생 과정성취표</h2>'
      + '<div class="edu-head-acts">' + eduPullBtnHtml()
      + '<button type="button" class="link-btn" data-edu-act="toggle-add">+ 교육생 추가</button></div></div>'
      + '<div class="edu-student-chips">' + (chips || '<span class="edu-mini">등록된 교육생 없음</span>') + '</div>'
      + addForm
      + '<div id="eduEditorHost">' + body + '</div>'
      + '</div>';
  }

  function eduStudentEditorHtml(s) {
    var level = s.level || "AIDA2";
    var plan = eduPlan(level);
    var checklist = s.checklist || {};
    var total = 0, done = 0;
    plan.groups.forEach(function (g) {
      g.items.forEach(function (it) {
        total += 1;
        if (checklist[it.id]) done += 1;
      });
    });
    var pct = total ? Math.round((done / total) * 100) : 0;

    var groups = plan.groups.map(function (g, idx) {
      var gdone = g.items.filter(function (it) { return !!checklist[it.id]; }).length;
      var rows = g.items.map(function (it) {
        var checked = !!checklist[it.id];
        var valInputs = eduValueInputsHtml(checklist, it, checked);
        return '<div class="edu-item-wrap' + (valInputs ? ' has-value' : '') + '">'
          + '<label class="edu-item">'
          + '<input type="checkbox" data-edu-check="' + esc(it.id) + '"' + (checked ? ' checked' : '') + '>'
          + '<span class="edu-item-name">' + esc(it.name)
          + (it.hint ? '<em>' + esc(it.hint) + '</em>' : '') + '</span>'
          + eduCheckDateBadge(checklist, it.id)
          + '</label>'
          + valInputs
          + '</div>';
      }).join("");
      return '<details class="edu-group" data-edu-key="group-' + idx + '"' + (idx === 0 ? ' open' : '') + '>'
        + '<summary class="edu-group-head"><span>' + esc(g.name) + '</span>'
        + '<span class="edu-group-count">' + gdone + '/' + g.items.length + '</span></summary>'
        + '<div class="edu-group-body">' + rows + '</div></details>';
    }).join("");

    return '<div class="edu-editor" data-student-id="' + esc(s.id) + '">'
      + '<div class="edu-editor-head">'
      + '<div class="edu-editor-who">'
      + '<strong>' + esc(eduStudentLabel(s) || "이름 없음") + '</strong>'
      + '<span>' + esc(s.email) + '</span>'
      + '</div>'
      + '<div class="edu-editor-acts">'
      + '<select class="select-field edu-level-select" data-edu-level aria-label="과정">'
      + EDU_LEVELS.map(function (l) {
        return '<option value="' + l + '"' + (l === level ? ' selected' : '') + '>' + l + '</option>';
      }).join("")
      + '</select>'
      + eduManualMiniHtml(level)
      + '</div>'
      + '</div>'
      + '<div class="edu-theory-bar">'
      + '<label class="edu-item edu-theory-check">'
      + '<input type="checkbox" id="eduTheoryDone" data-edu-theory' + (s.theory_done ? ' checked' : '') + '>'
      + '<span class="edu-item-name">이론교육</span></label>'
      + '<label class="edu-theory-date"><span>시작일</span>'
      + '<input class="field" id="eduTheoryAt" type="date" value="' + esc(eduLocalInput(s.theory_at)) + '">'
      + '</label>'
      + '</div>'
      + eduPoolBarHtml(s, true)
      + eduStudentDocsHtml(s)
      + '<div class="edu-progress"><i style="width:' + pct + '%"></i><span id="eduProgressText">' + pct + '% · ' + done + '/' + total + '</span></div>'
      + '<div class="edu-checkdate-bar">'
      + '<label class="edu-checkdate-field"><span>체크 날짜</span>'
      + '<input class="field" id="eduCheckDate" type="date" value="' + esc(eduCheckDateInitial()) + '"></label>'
      + '</div>'
      + '<div id="eduChecklist">' + groups + '</div>'
      + '<div class="edu-notes-compact">'
      + '<input class="field" id="eduNotes" type="text" maxlength="200" placeholder="강사 메모 (비공개)" value="' + esc(s.notes || "") + '">'
      + '</div>'
      + '<div class="edu-save-row">'
      + '<span class="edu-mini" id="eduSaveState">' + esc(eduSaveStateText()) + '</span>'
      + '<button type="button" class="btn-primary btn-small edu-save-btn" data-edu-act="save-progress">저장</button>'
      + '</div>'
      + eduCertBarHtml(s)
      + '</div>';
  }

  function eduClosuresHtml() {
    var today = todayKey();
    var upcoming = (edu.closures || []).filter(function (c) { return c.closed_date >= today; });
    var rows = upcoming.map(function (c) {
      var info = POOL_INFO[c.pool];
      return '<li class="edu-closure-row">'
        + '<div class="edu-closure-what">'
        + '<strong>' + esc(c.pool) + ' · ' + esc(shortDate(c.closed_date)) + '</strong>'
        + '<span>' + esc(c.slot ? "회차 " + c.slot + "만" : "종일") + (c.reason ? ' · ' + esc(c.reason) : '') + '</span>'
        + '</div>'
        + '<button type="button" class="edu-nbtn is-del" data-edu-act="del-closure" data-id="' + esc(c.id) + '">해제</button>'
        + '</li>';
    }).join("");

    var slotOptions = (POOL_INFO["잠실"].slots).map(function (s) {
      return '<option value="' + esc(s.label) + '">' + esc(POOL_INFO["잠실"].short + " " + s.label) + '</option>';
    }).concat(POOL_INFO["딥스테이션"].slots.map(function (s) {
      return '<option value="' + esc(s.label) + '">' + esc(POOL_INFO["딥스테이션"].short + " " + s.label) + '</option>';
    })).join("");

    return '<div class="card edu-card">'
      + '<div class="card-head edu-card-head"><h2>휴무일 · 신청 불가</h2>'
      + '<span class="edu-mini">잠실 셋째 주 월요일은 자동</span></div>'
      + '<p class="edu-card-sub">여기에 추가한 날짜·회차는 교육생 신청 화면에서 <b>신청 불가</b>로 막힙니다.</p>'
      + (rows ? '<ul class="edu-closure-list">' + rows + '</ul>' : '<p class="edu-empty">등록된 휴무일이 없어요.</p>')
      + '<div class="edu-closure-form">'
      + '<div class="edu-add-row">'
      + '<select class="select-field" id="eduClosurePool">'
      + '<option value="잠실">잠실</option><option value="딥스테이션">딥스테이션</option>'
      + '</select>'
      + '<input class="field" id="eduClosureDate" type="date" min="' + esc(today) + '">'
      + '</div>'
      + '<div class="edu-add-row">'
      + '<select class="select-field" id="eduClosureSlot"><option value="">종일 휴무</option>' + slotOptions + '</select>'
      + '<input class="field" id="eduClosureReason" type="text" maxlength="40" placeholder="사유 (선택)">'
      + '</div>'
      + '<button type="button" class="btn-primary btn-small" data-edu-act="add-closure">추가</button>'
      + '</div>'
      + '</div>';
  }

  // =========================================================
  //  수업 전 서류 — 면책동의서 · 의료진술서 (v1.6.0)
  //  · 교육생: 교육 탭에서 직접 작성·서명·저장
  //  · 강사: 알림함 · 교육생 카드에서 제출본 열람 · 인쇄
  // =========================================================
  var DOC_INSTRUCTOR = "김병선";
  var DOC_SHOP = "선데이 프리다이빙";
  var DOC_ORDERS = ["waiver", "medical"];
  var DOC_META = {
    waiver: {
      label: "면책동의서",
      full: "AIDA 책임면제 및 위험부담 동의서",
      ver: "V1.1.0KR",
      foot: "AIDA 책임면제 및 위험부담 동의서 - ©AIDA INTERNATIONAL 2019 - 한국어판 V1.1.0KR 2019년 2월"
    },
    medical: {
      label: "의료진술서",
      full: "AIDA 의료진술서",
      ver: "V2.2.0KR",
      foot: "AIDA 의료진술서 - ©AIDA INTERNATIONAL 2019 - 한국어판 V2.2.0KR 2019년 6월"
    }
  };

  var DOC_MED_QS = [
    { n: 1, title: "약물", body: "정기적으로 복용하는 일반의약품 또는 의사 처방 의약품.", detail: true },
    { n: 2, title: "정신과 감정 상태", body: "정신 분열증, 편집증, 히스테리성 발작 등을 포함(이에 국한되지 않음)한 현재 앓고 있는 정신 장애나 기분 장애 또는 이에 해당하는 병력.", detail: true },
    { n: 3, title: "신경 상태", body: "발작장애, 뇌졸중, 뇌수술, 반복적인 의식 상실 또는 졸도, 심한 편두통 또는 뇌혈관 동맥류를 포함(이에 국한되지 않음)한 모든 병력.", detail: true },
    { n: 4, title: "심장혈관 상태", body: "특히 심장 마비, 심장 수술, 불규칙적인 심장 박동, 심박 제거, 제어 불가능한 높은 혈압 등을 포함(이에 국한되지 않음).", detail: true },
    { n: 5, title: "폐 상태", body: "특히 천식, 자연기흉, 부상으로 인한 기흉, 폐의 낭종 또는 기포, 폐 조직의 심한 손상, 폐기종 또는 호흡을 방해하는 모든 폐 문제에 관한 병력을 포함(이에 국한되지 않음).", detail: true },
    { n: 6, title: "귀, 코, 목 상태", body: "부비강이나 비강에 발생한 종양, 용종, 낭종 등, 부비강과 관련된 대수술, 만성 부비강염, 영구적 고막 천공, 고막 파열 병력, 고막 내 영구적 튜브 삽입, 심한 난청 또는 한쪽(또는 양쪽) 청력 상실, 귀에 관련된 대수술 등을 포함(이에 국한되지 않음).", detail: true },
    { n: 7, title: "눈 상태", body: "심한 근시, 망막박리, 눈 수술 등을 포함(이에 국한되지 않음).", detail: true },
    { n: 8, title: "당뇨병", body: "1형 당뇨병(인슐린 의존) 또는 제어를 위해 인슐린이나 경구투여 약물이 요구되는 2형 당뇨병. \"부정성당뇨병\" 또는 저혈당증(저혈당 반응), 고혈당증(케톤증을 동반한 극단적 고혈당)의 증상을 발현시키는 불안정한 모든 형태의 당뇨병 또는 이와 관련된 신장 질환, 안구 질환, 심장 질환 또는 혈관 질환.", detail: true },
    { n: 9, title: "프리다이빙/스쿠버 다이빙 이력", body: "이전의 다이빙 사고, 심각한 의식상실, 감압병, 내이 감압, 역폐색, 폐압착, 분홍색 거품을 동반한 모든 폐압착, 폐출혈에 관한 병력(전력) 등을 포함(이에 국한되지 않음).", detail: true },
    { n: 10, title: "일반 의료적 문제", body: "수중환경에서 당신의 안전에 영향을 줄 수 있거나 신체적 또는 정신적 스트레스로 당신의 판단에 영향을 줄 수 있는 그리나 위에 언급되지 않은 모든 신체 그리고/또는 정신적 상태.", detail: true },
    { n: 11, title: "임신", body: "당신이 현재 임신 중인 경우.", detail: false }
  ];

  function docQ(n) {
    for (var i = 0; i < DOC_MED_QS.length; i++) if (DOC_MED_QS[i].n === n) return DOC_MED_QS[i];
    return null;
  }

  function docWaiverParas() {
    return [
      "본인(참여자 이름) {name} 은(는) 프리다이빙 활동이 중상이나 사망을 야기할 수 있는 위험성을 내재한다는 것을 본 문서를 통해 인지하고 있음을 확인합니다. 그럼에도 본인은 {shop} 와(과) 함께 프리다이빙 활동에 참여하기를 결정합니다.",
      "본인은 담당강사 {instructor} 도, AIDA 인터내셔널도, 혹은 이들 각각의 종업원, 간부, 대리인, 계약자, 양수인(이하 ‘면책 당사자’로 칭함)도, AIDA 인터내셔널과의 프리다이빙 활동에 관한 본인의 참여로 인해서나, 수동적이든지 능동적이든지 면책당사자들을 포함하여, 어떤 당사자의 태만으로 인해서 본인, 본인의 가족, 재산, 상속인 또는 양수인에게 발생할 수 있는 모든 부상, 사망, 또는 기타 피해에 대해서 어떤 식으로든 법적 책임 또는 의무를 지지 않음을 이해하며 이에 동의합니다.",
      "본인의 프리다이빙 활동 참여를 허용하는 AIDA 인터내셔널에 대한 응답으로, 본인은 {shop} 와 프리다이빙을 하는 동안 본인이 겪을 수 있는, 예측 가능한 예측 불가능한, 모든 위험에 대해 본인이 직접 책임질 것을 이로써 약속합니다.",
      "본인은 정신적으로나 육체적으로 프리다이빙을 하기에 적합한 상태이며, 음주 또는 프리다이빙에서 금지하는 약물의 영향하에 있지 않다는 사실을 진술합니다. 본인은 AIDA 의료진술서 작성결과에 따라, 필요한 경우, 의사와 상담하여 프리다이빙 활동에 참여할 수 있도록 승인받았음을 확인합니다.",
      "또한 본인은 본 책임면제에 대해 서명할 수 있는 법적으로 적합한 나이이며 법적 자격이 있음을 선언합니다. 본인은 본 문서의 조건이 단순한 서술이 아니라 계약이며, 본인의 본 문서에 대한 서명이 자유의사에 따른 행위이며 이로써 본인의 법적 권리포기에 동의한다는 사실을 이해합니다. 나아가 본인은 만약 본 동의서의 어떤 조항이 집행될 수 없거나 무효인 경우에도 그 조항은 본 동의서로부터 분리되어야 함에 동의합니다. 이후 본 동의서의 나머지 내용은 상기 집행될 수 없는 조항이 애초부터 본 동의서에 포함되지 않았던 것처럼 해석합니다.",
      "본인은 본 문서가 원본인 AIDA LIABILITY AND ASSUMPTION OF RISK V1.1.으로부터 번역되었음을 인지하였으며, 원본을 직접 확인하였음을 보증합니다."
    ];
  }

  function docMedParas() {
    return [
      "프리다이빙은 당신의 부상 위험을 높일 수 있는 물속이라는 특정한 환경에서 이행되는 격렬한 활동입니다. 당신의 신체 상태에 따라 이러한 위험은 확연히 증가할 수 있습니다. 이와같은 신체적 상태가 다른 격렬한 활동 또는 운동에서도 안전 요소에 해당되지 않을 것 입니다. 그러므로 AIDA는 당신이 이러한 상태를 파악할 수 있도록 다음과 같은 질문서를 사용합니다. 무호흡 다이빙에 참여하기 전 이러한 상태를 확인하지 않은 경우 미래에 당신의 건강, 당신의 안전 그리고 함께 다이빙 할지도 모르는 어떤 사람의 안전을 위태롭게 할 수 있습니다.",
      "이 의료 질문서는 프리다이빙에 참여하기 전 당신이 의사에게 검진을 받아야 하는지를 알아보는 데 목적을 두고 있습니다. 질문에 ‘예’라고 대답한다고 반드시 프리다이빙에 부적격하다는 것을 의미하지는 않습니다. 긍정적 답변은 프리다이빙을 하는 동안 당신의 안전에 영향을 미칠지도 모르는 이전부터 앓던 질병이 존재하므로 당신이 프리다이빙 활동에 참여하기 전에 반드시 의사와 상담을 해야 함을 의미합니다. 만약 하나라도 ‘예’ 칸에 ‘V’ 표시를 했다면 프리다이빙에 적합하지 않은 참여자의 의학적 상태를 발견하지 않았다는 의견을 표명하기 위해 의료 진술서 하단부에 담당 의사가 직접 서명을 해야합니다.",
      "당신의 과거 또는 현재 병력에 따라 다음 질문에 대하여 ‘예’ 또는 ‘아니오’ 칸에 ‘V’ 표시하여 답하십시오. 만약 확실하지 않은 경우 ‘예’ 칸에 체크 하십시오."
    ];
  }

  function docFillText(key) {
    var f = edu.doc && edu.doc.form ? edu.doc.form : {};
    if (key === "shop") return DOC_SHOP;
    if (key === "instructor") return DOC_INSTRUCTOR;
    return String(f.name || "").trim();
  }

  function docTplHtml(tpl) {
    var parts = String(tpl).split(/(\{name\}|\{shop\}|\{instructor\})/);
    return parts.map(function (p) {
      if (p === "{name}") {
        var v = docFillText("name");
        return '<b class="dc-fill' + (v ? '' : ' is-empty') + '" data-doc-fill="name">' + esc(v || "참여자 성명") + '</b>';
      }
      if (p === "{shop}") return '<b class="dc-fill is-fixed">' + esc(DOC_SHOP) + '</b>';
      if (p === "{instructor}") return '<b class="dc-fill is-fixed">' + esc(DOC_INSTRUCTOR) + '</b>';
      return esc(p);
    }).join("");
  }

  // ---------- 서류 데이터 ----------
  function docOwn(type) {
    // 미리보기 중에는 그 교육생의 서류를 본다.
    if (eduPreviewOn()) return docOfUser(eduPreviewStudent(), type);
    var list = edu.docs || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].doc_type === type) return list[i];
    }
    return null;
  }

  function docOfUser(student, type) {
    var list = edu.docs || [];
    var uid = student && student.user_id ? String(student.user_id) : "";
    var mail = student && student.email ? String(student.email).toLowerCase() : "";
    for (var i = 0; i < list.length; i++) {
      if (list[i].doc_type !== type) continue;
      if (uid && String(list[i].user_id) === uid) return list[i];
      if (!uid && mail && String(list[i].email || "").toLowerCase() === mail) return list[i];
    }
    return null;
  }

  function docSuggestedName(type) {
    var own = docOwn(type);
    if (own && own.student_name) return own.student_name;
    var otherType = type === "waiver" ? "medical" : "waiver";
    var other = docOwn(otherType);
    if (other && other.student_name) return other.student_name;
    // 미리보기 중에는 그 교육생 이름으로 채운다.
    var pv = eduPreviewCourse();
    if (pv && pv.student_name) return pv.student_name;
    var saved = lsGet("sfd.docName", "");
    if (typeof saved === "string" && saved) return saved;
    if (edu.course && edu.course.student_name) return edu.course.student_name;
    if (prefs && prefs.nickname) return String(prefs.nickname);
    if (account.email) return String(account.email).split("@")[0];
    return "";
  }

  function docSuggestedBirth() {
    var med = docOwn("medical");
    if (med && med.payload && med.payload.birth) return String(med.payload.birth);
    var saved = lsGet("sfd.docBirth", "");
    return typeof saved === "string" ? saved : "";
  }

  function docBlankForm(type) {
    return {
      name: docSuggestedName(type),
      birth: docSuggestedBirth(),
      date: todayKey(),
      agree: false,
      answers: {},
      details: {}
    };
  }

  function docFormFromDoc(d) {
    var src = d || {};
    var p = src.payload || {};
    return {
      name: src.student_name || "",
      birth: p.birth || "",
      date: src.signed_date || todayKey(),
      agree: !!p.agree,
      answers: p.answers && typeof p.answers === "object" ? p.answers : {},
      details: p.details && typeof p.details === "object" ? p.details : {}
    };
  }

  function docYesCount(answers) {
    var n = 0;
    DOC_MED_QS.forEach(function (q) { if (answers && answers[q.n] === "yes") n += 1; });
    return n;
  }

  function docFilled(d) {
    if (!d) return false;
    // 목록은 서명 칼럼을 빼고 받는다. 저장 RPC가 서명을 필수로 받으므로 행이 있으면 제출된 서류다. (v1.7.1)
    if (typeof d.signature_data === "string") return !!d.signature_data;
    return true;
  }

  // ---------- 서류 화면 열기 / 닫기 ----------
  function docScreenEl() { return $("#docScreen"); }

  function docIsOpen() { return !!(edu.doc && edu.doc.open); }

  function docOpen(type, doc, mode) {
    var meta = DOC_META[type] || DOC_META.waiver;
    edu.doc = {
      open: true,
      type: type,
      mode: mode === "view" ? "view" : "edit",
      doc: doc || docOwn(type) || null,
      form: doc ? docFormFromDoc(doc) : docFormFromDoc(docOwn(type) || null),
      dirty: false,
      saving: false,
      error: "",
      guardianOpen: false
    };
    if (edu.doc.mode === "edit" && !doc && !docOwn(type)) {
      edu.doc.form = docBlankForm(type);
    }
    var scr = docScreenEl();
    if (!scr) return;
    scr.hidden = false;
    lockScroll();
    docRender();
    setTimeout(function () { docMountPads(); }, 30);
  }

  // 서류 본문(서명 포함)은 열거나 인쇄할 때만 단건으로 받아 메모리에 둔다 (v1.7.1)
  var docFullCache = {};

  // 목록이 갱신되면서 바뀐(updated_at 이 다른) 서류는 캐시에서 버린다.
  function docPruneCache(list) {
    Object.keys(docFullCache).forEach(function (id) {
      var hit = (list || []).filter(function (d) { return String(d.id) === id; })[0];
      var cachedAt = (docFullCache[id] || {}).updated_at || "";
      if (!hit || String(hit.updated_at || "") !== String(cachedAt)) delete docFullCache[id];
    });
  }

  function docHasFull(d) {
    return !!(d && typeof d.signature_data === "string");
  }

  async function docFetchFull(d) {
    if (!d) return null;
    if (docHasFull(d)) return d;
    var id = d.id ? String(d.id) : "";
    if (!id) return d;
    if (docFullCache[id]) return docFullCache[id];
    if (!eduNeedSb()) return d;
    var res = await sb.from("student_documents").select("*").eq("id", id).single();
    if (res.error) throw res.error;
    var row = res.data || d;
    docFullCache[id] = row;
    // 목록 스냅샷도 채워 둬서 같은 서류를 다시 열 때 또 받지 않게 한다.
    (edu.docs || []).forEach(function (x, i) { if (String(x.id) === id) edu.docs[i] = row; });
    return row;
  }

  // 목록에서 연 서류를 전체 본문으로 받아 연다.
  async function docOpenLoaded(type, doc, mode) {
    var target = doc || null;
    if (target && target.id && !docHasFull(target)) {
      try {
        target = await docFetchFull(target);
      } catch (err) {
        console.warn("[SFD] 서류 본문 불러오기 실패", err);
        toast("서류를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
    }
    docOpen(type, target, mode);
  }

  function docClose() {
    var scr = docScreenEl();
    if (!scr || !edu.doc) return;
    if (edu.doc.mode === "edit" && edu.doc.dirty) {
      if (!window.confirm("저장하지 않은 내용이 있어요. 그냥 닫을까요?")) return;
    }
    scr.hidden = true;
    unlockScroll();
    edu.doc = null;
    var printer = $("#docPrint");
    if (printer) printer.innerHTML = "";
  }

  function docSwitchMode(mode) {
    if (!edu.doc) return;
    edu.doc.mode = mode;
    edu.doc.dirty = false;
    docRender();
    setTimeout(function () { docMountPads(); }, 30);
  }

  function docRender() {
    var st = edu.doc;
    var scr = docScreenEl();
    if (!st || !scr) return;
    var meta = DOC_META[st.type];
    var saved = st.doc;
    $("#docScreenTitle").textContent = meta.label;
    $("#docScreenSub").textContent = meta.full + " · " + meta.ver;
    var stateEl = $("#docScreenState");
    if (st.mode === "view" && saved) {
      stateEl.textContent = "서명 완료 · " + docFmtDate(saved.signed_date);
      stateEl.classList.add("is-done");
    } else {
      stateEl.textContent = saved ? "수정 중" : "작성 중";
      stateEl.classList.remove("is-done");
    }
    var body = $("#docScreenBody");
    body.innerHTML = st.mode === "view" ? docViewHtml(saved) : docEditorHtml();
    body.scrollTop = 0;
    var foot = $("#docScreenFoot");
    var printBtn = '<button type="button" class="btn-ghost btn-small" data-doc-act="print">인쇄 · PDF</button>';
    if (st.mode === "view") {
      foot.innerHTML = printBtn
        + (state.isAdmin ? '' : '<button type="button" class="btn-primary btn-small" data-doc-act="edit">수정하기</button>');
    } else {
      foot.innerHTML = (saved ? printBtn : '')
        + '<button type="button" class="btn-primary btn-small" data-doc-act="save" id="docSaveBtn">'
        + (st.saving ? "저장 중…" : "저장하고 강사에게 제출") + '</button>';
    }
  }

  function docFmtDate(key) {
    if (!key) return "";
    var d = keyToDate(String(key).slice(0, 10));
    if (isNaN(d.getTime())) return String(key);
    return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월 " + d.getDate() + "일";
  }

  // ---------- 작성 화면 ----------
  function docEditorHtml() {
    var st = edu.doc;
    var type = st.type;
    var f = st.form;
    var saved = st.doc;
    var meta = DOC_META[type];
    var head = '<div class="dc-card">'
      + '<div class="dc-head">'
      + '<span class="dc-badge">AIDA ' + esc(meta.ver) + '</span>'
      + '<span class="dc-mini">담당 강사 <b>' + esc(DOC_INSTRUCTOR) + '</b> · <b>' + esc(DOC_SHOP) + '</b></span>'
      + '</div>'
      + '<label class="dc-label" for="docNameInput">참여자 성명</label>'
      + '<input class="field dc-name-input" id="docNameInput" type="text" maxlength="30" autocomplete="name" '
      + 'placeholder="예: 김병선" value="' + esc(f.name) + '" data-doc-input="name">'
      + '<p class="dc-mini">한 서류에 적은 성명은 다른 서류에도 그대로 쓰여요.</p>'
      + (type === "medical"
        ? '<div class="dc-row"><label class="dc-field" for="docBirthInput"><span>생년월일</span>'
          + '<input class="field" id="docBirthInput" type="text" inputmode="numeric" autocomplete="bday" maxlength="10"'
          + ' placeholder="예: 1990-05-12" value="' + esc(f.birth) + '" data-doc-input="birth"></label>'
          + '<label class="dc-field" for="docDateInput"><span>작성 날짜</span>'
          + '<input class="field" id="docDateInput" type="date" value="' + esc(f.date) + '" data-doc-input="date"></label></div>'
        : '<div class="dc-row"><label class="dc-field" for="docDateInput"><span>서명 날짜</span>'
          + '<input class="field" id="docDateInput" type="date" value="' + esc(f.date) + '" data-doc-input="date"></label></div>')
      + '</div>';

    var text = type === "waiver" ? docWaiverTextHtml() : docMedicalTextHtml();

    var sign = docSignBlockHtml(type, saved);

    var agree = '<label class="dc-agree"><input type="checkbox" id="docAgreeInput" data-doc-input="agree"'
      + (f.agree ? ' checked' : '') + '>'
      + '<span>본인은 위 내용을 모두 읽고 이해했으며, 이에 동의하고 서명합니다.</span></label>';

    var err = '<p class="acc-err dc-err" id="docErr"' + (st.error ? '' : ' hidden') + '>' + esc(st.error || '') + '</p>';

    return head + text + sign + agree + err
      + '<p class="dc-mini dc-version">' + esc(meta.foot) + '</p>';
  }

  function docWaiverTextHtml() {
    var paras = docWaiverParas().map(function (t) {
      return '<p class="dc-p">' + docTplHtml(t) + '</p>';
    }).join("");
    return '<div class="dc-card dc-doc">'
      + '<p class="dc-receiver">수신: AIDA 인터내셔널과 AIDA 담당 강사</p>'
      + '<h3 class="dc-doc-title">AIDA 책임면제 및 위험부담 동의서</h3>'
      + paras
      + '</div>';
  }

  function docMedicalTextHtml() {
    var paras = docMedParas().map(function (t) { return '<p class="dc-p">' + esc(t) + '</p>'; }).join("");
    var yes = docYesCount(edu.doc.form.answers);
    var rows = DOC_MED_QS.map(function (q) {
      return docQuestionHtml(q, q.n, edu.doc.form.answers[q.n] || "", edu.doc.form.details[q.n] || "");
    }).join("");
    return '<div class="dc-card dc-doc">'
      + '<p class="dc-receiver">중요 - 반드시 읽어주세요!</p>'
      + '<h3 class="dc-doc-title">AIDA 의료진술서</h3>'
      + paras
      + '<div class="dc-q-guide"><span>예</span><span>아니오</span></div>'
      + '<div class="dc-allno-row"><button type="button" class="btn-ghost btn-tiny" data-doc-act="all-no">모두 ‘아니오’로 체크</button>'
      + '<span class="dc-mini">문항을 눌러도 예/아니오가 바뀌어요</span></div>'
      + '<ol class="dc-q-list">' + rows + '</ol>'
      + '</div>'
      + '<div class="card dc-card dc-yes-notice" id="docYesNotice"' + (yes ? '' : ' hidden') + '>'
      + '<strong>의사 확인이 필요해요</strong>'
      + '<p>‘예’에 답한 문항이 <b id="docYesCount">' + yes + '</b>개 있어요. 수업 전에 의사와 상담하고, 아래 의사 확인란에 의사 선생님의 서명을 받아 강사에게 제출해 주세요.</p>'
      + '</div>'
      + docDoctorBoxHtml(Boolean(yes));
  }

  function docQuestionHtml(q, n, ans, detail) {
    var on = ans === "yes";
    return '<li class="dc-q' + (on ? ' is-yes' : '') + '" data-q="' + n + '">'
      + '<div class="dc-q-head" data-doc-act="toggle-q" data-q="' + n + '">'
      + '<span class="dc-q-no">' + n + '</span>'
      + '<div class="dc-q-text"><strong>' + esc(q.title) + '</strong><p>' + esc(q.body) + '</p></div>'
      + '</div>'
      + '<div class="dc-q-btns">'
      + '<button type="button" class="dc-ans is-yes' + (on ? ' is-on' : '') + '" data-doc-act="answer" data-q="' + n + '" data-v="yes" aria-pressed="' + (on ? 'true' : 'false') + '">예</button>'
      + '<button type="button" class="dc-ans is-no' + (ans === "no" ? ' is-on' : '') + '" data-doc-act="answer" data-q="' + n + '" data-v="no" aria-pressed="' + (ans === "no" ? 'true' : 'false') + '">아니오</button>'
      + '</div>'
      + (q.detail && on
        ? '<div class="dc-detail"><label for="docDetail' + n + '">해당 사항을 적어 주세요</label>'
          + '<textarea class="field" id="docDetail' + n + '" rows="2" maxlength="300" data-doc-detail="' + n + '" '
          + 'placeholder="예: 고혈압 약 복용 중">' + esc(detail || "") + '</textarea></div>'
        : '')
      + '</li>';
  }

  function docDoctorBoxHtml(hasYes) {
    return '<details class="dc-card dc-doctor"' + (hasYes ? ' open' : '') + '>'
      + '<summary>의사 확인란 (1~11번 중 ‘예’가 있을 때 의사가 작성)</summary>'
      + '<div class="dc-doctor-body">'
      + '<p class="dc-p">의사 확인(만약 1페이지에서 ‘예’에 하나라도 체크 한 경우)</p>'
      + '<p class="dc-check-line">☐ 본인은 상기 참여자에 대해 프리다이빙에 부적합한 의학적 상태가 발견되지 않았음을 확인합니다.</p>'
      + '<p class="dc-check-line">☐ 본인은 상기 참여자의 프리다이빙 참여를 추천할 수 없습니다.</p>'
      + '<ul class="dc-doctor-fields">'
      + '<li><span>프리다이버 성명</span><b>' + esc(docFillText("name") || "—") + '</b></li>'
      + '<li><span>의사 성명</span><b>—</b></li>'
      + '<li><span>의사 서명</span><b>—</b></li>'
      + '<li><span>날짜</span><b>—</b></li>'
      + '<li><span>의사 전화번호</span><b>—</b></li>'
      + '<li><span>의사 도장 또는 우편주소</span><b>—</b></li>'
      + '</ul>'
      + '<p class="dc-mini">이 칸은 의사 선생님이 직접 적고 서명합니다. 진료 후 확인서를 받아 강사에게 전달해 주세요.</p>'
      + '<p class="dc-p dc-doctor-foot">상기 본인의 서명은 본인이 해당 지원자의 의료 진술서를 완벽하게 검토하였고 프리다이빙에서 금기시하는 어떠한 항목도 발견하지 못하였음을 증명합니다.</p>'
      + '</div></details>';
  }

  function docFormatBirth(raw) {
    var d = String(raw || "").replace(/\D/g, "").slice(0, 8);
    if (d.length <= 4) return d;
    if (d.length <= 6) return d.slice(0, 4) + "-" + d.slice(4);
    return d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6);
  }

  function docSignBlockHtml(type, saved) {
    var hasGuard = !!(saved && saved.guardian_signature_data);
    return '<div class="dc-card dc-sign">'
      + '<div class="dc-sign-head"><strong>서명</strong>'
      + '<button type="button" class="link-btn" data-doc-act="sig-clear">지우기</button></div>'
      + '<div class="dc-pad"><canvas id="docSigPad" aria-label="손사인 입력"></canvas>'
      + '<span class="dc-pad-hint" id="docSigHint">손가락으로 서명해 주세요</span></div>'
      + (saved && saved.signature_data ? '<p class="dc-mini">지난번 서명을 그대로 불러왔어요. 다시 서명하면 새 서명으로 저장돼요.</p>' : '')
      + '<details class="dc-guardian"' + (hasGuard ? ' open' : '') + ' id="docGuardianBox">'
      + '<summary>미성년자 보호자 서명 (선택)</summary>'
      + '<p class="dc-mini">' + esc("*참여자가 만 18세(대한민국 기준 만 19세) 미만 미성년자인 경우 부모 또는 보호자의 서명이 필요합니다.") + '</p>'
      + '<div class="dc-sign-head"><strong>보호자 서명</strong>'
      + '<button type="button" class="link-btn" data-doc-act="guardian-clear">지우기</button></div>'
      + '<div class="dc-pad"><canvas id="docGuardianPad" aria-label="보호자 손사인 입력"></canvas>'
      + '<span class="dc-pad-hint" id="docGuardianHint">보호자 서명</span></div>'
      + '</details>'
      + '</div>';
  }

  // ---------- 열람(강사) 화면 ----------
  function docViewHtml(d) {
    if (!d) return '<div class="card dc-card"><p class="edu-empty">저장된 서류가 없어요.</p></div>';
    var type = d.doc_type;
    var meta = DOC_META[type];
    var p = d.payload || {};
    var f = docFormFromDoc(d);
    var who = '<div class="dc-card">'
      + '<div class="dc-head"><span class="dc-badge">AIDA ' + esc(meta.ver) + '</span>'
      + '<span class="dc-mini">' + esc(timeAgo(d.updated_at || d.created_at)) + ' 저장</span></div>'
      + '<h3 class="dc-doc-title">' + esc(meta.full) + '</h3>'
      + '<ul class="dc-view-rows">'
      + '<li><span>참여자</span><b>' + esc(eduDocLabel(d)) + '</b></li>'
      + (type === "medical" ? '<li><span>생년월일</span><b>' + esc(f.birth || "—") + '</b></li>' : '')
      + '<li><span>서명 날짜</span><b>' + esc(docFmtDate(d.signed_date)) + '</b></li>'
      + '<li><span>담당 강사 · 센터</span><b>' + esc(DOC_INSTRUCTOR) + ' · ' + esc(DOC_SHOP) + '</b></li>'
      + '<li><span>이메일</span><b>' + esc(d.email || "—") + '</b></li>'
      + '</ul></div>';

    var main = type === "medical" ? docMedicalViewHtml(d) : docWaiverViewHtml(d);

    var sigs = '<div class="dc-card"><div class="dc-sign-head"><strong>서명</strong></div>'
      + '<div class="dc-sig-img">' + (d.signature_data ? '<img src="' + esc(d.signature_data) + '" alt="참여자 서명">' : '<span class="dc-mini">서명 없음</span>') + '</div>'
      + (d.guardian_signature_data
        ? '<p class="dc-mini">보호자 서명</p><div class="dc-sig-img is-guard"><img src="' + esc(d.guardian_signature_data) + '" alt="보호자 서명"></div>'
        : '')
      + '</div>';
    return who + main + sigs;
  }

  function docWaiverViewHtml(d) {
    var f = docFormFromDoc(d);
    var paras = docWaiverParas().map(function (t) { return '<p class="dc-p">' + docTplHtml(t) + '</p>'; }).join("");
    return '<div class="dc-card dc-doc"><h3 class="dc-doc-title">AIDA 책임면제 및 위험부담 동의서</h3>'
      + paras + '</div>';
  }

  function docMedicalViewHtml(d) {
    var f = docFormFromDoc(d);
    var yes = docYesCount(f.answers);
    var rows = DOC_MED_QS.map(function (q) {
      var ans = f.answers[q.n] || "";
      return '<li class="dc-vq' + (ans === "yes" ? ' is-yes' : '') + '">'
        + '<div class="dc-vq-top"><span class="dc-q-no">' + q.n + '</span>'
        + '<div class="dc-q-text"><strong>' + esc(q.title) + '</strong><p>' + esc(q.body) + '</p></div>'
        + '<span class="dc-vq-mark ' + (ans === "yes" ? "is-yes" : (ans === "no" ? "is-no" : "is-none")) + '">'
        + (ans === "yes" ? "예" : (ans === "no" ? "아니오" : "—")) + '</span></div>'
        + (ans === "yes" && f.details[q.n] ? '<p class="dc-vq-detail">' + esc(f.details[q.n]) + '</p>' : '')
        + '</li>';
    }).join("");
    return '<div class="dc-card dc-doc">'
      + '<div class="dc-yes-line ' + (yes ? 'is-yes' : '') + '">'
      + (yes ? '예 ' + yes + '건 · 의사 확인 필요' : '1~11번 모두 ‘아니오’') + '</div>'
      + '<ol class="dc-vq-list">' + rows + '</ol>'
      + '<p class="dc-p dc-assure">본인은 상기 질문에 대하여 정확하고 정직하게 답변하였음을 보증합니다. 본인은 현재 또는 과거의 모든 건강 상태와 관련된 사항을 명확하게 밝히지 않는 부작위에 대해 책임질 것을 동의합니다. 본인은 본 문서가 원본인 AIDA MEDICAL STATEMENT V2.2로부터 번역되었음을 인지하였으며, 원본을 직접 확인하였음을 보증합니다.</p>'
      + '</div>'
      + (yes ? '<div class="card dc-card"><p class="dc-p"><b>의사 확인이 필요한 서류예요.</b> 제출된 의사 확인서를 함께 확인해 주세요.</p></div>' : '');
  }

  // ---------- 서명 패드 ----------
  function docPadCanvas(sel) { return $(sel); }

  function docMountPads() {
    if (!edu.doc || edu.doc.mode !== "edit") return;
    var st = edu.doc;
    var saved = st.doc;
    docPadInit($("#docSigPad"), saved && saved.signature_data ? saved.signature_data : "");
    var gbox = $("#docGuardianBox");
    if (gbox && gbox.open) {
      docPadInit($("#docGuardianPad"), saved && saved.guardian_signature_data ? saved.guardian_signature_data : "");
    }
  }

  function docPadInit(canvas, dataUrl) {
    if (!canvas || canvas.dataset.docPad === "1") return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var rect = canvas.getBoundingClientRect();
    var w = Math.round(rect.width || canvas.parentNode.clientWidth || 300);
    var h = Math.round(rect.height || 150);
    if (w < 40 || h < 40) { setTimeout(function () { docPadInit(canvas, dataUrl); }, 80); return; }
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    canvas.dataset.docPad = "1";
    canvas.dataset.ink = "0";
    canvas._docPad = { ctx: ctx, w: w, h: h };

    var drawing = false;
    var last = null;

    function point(ev) {
      var r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    function dot(p) {
      ctx.beginPath();
      ctx.fillStyle = "#101318";
      ctx.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    function line(a, b) {
      ctx.beginPath();
      ctx.strokeStyle = "#101318";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    function hintOff() {
      var hint = canvas.parentNode ? canvas.parentNode.querySelector(".dc-pad-hint") : null;
      if (hint) hint.hidden = true;
    }

    canvas.addEventListener("pointerdown", function (ev) {
      if (edu.doc && edu.doc.mode !== "edit") return;
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (err) {}
      drawing = true;
      last = point(ev);
      dot(last);
      canvas.dataset.ink = "1";
      hintOff();
      if (edu.doc) edu.doc.dirty = true;
      docClearError();
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!drawing) return;
      ev.preventDefault();
      var p = point(ev);
      line(last, p);
      last = p;
    });
    function stop() { drawing = false; last = null; }
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
    canvas.addEventListener("pointerleave", stop);

    if (dataUrl) docPadDraw(canvas, dataUrl);
  }

  function docPadDraw(canvas, dataUrl) {
    var pad = canvas._docPad;
    if (!pad) return;
    var img = new Image();
    img.onload = function () {
      pad.ctx.fillStyle = "#ffffff";
      pad.ctx.fillRect(0, 0, pad.w, pad.h);
      pad.ctx.drawImage(img, 0, 0, pad.w, pad.h);
      canvas.dataset.ink = "1";
      var hint = canvas.parentNode ? canvas.parentNode.querySelector(".dc-pad-hint") : null;
      if (hint) hint.hidden = true;
    };
    img.src = dataUrl;
  }

  function docPadData(sel) {
    var canvas = $(sel);
    if (!canvas || canvas.dataset.ink !== "1") return "";
    try { return canvas.toDataURL("image/png"); } catch (err) { return ""; }
  }

  function docPadHasInk(sel) {
    var canvas = $(sel);
    return !!(canvas && canvas.dataset.ink === "1");
  }

  function docPadClear(sel, hintText) {
    var canvas = $(sel);
    if (!canvas) return;
    var pad = canvas._docPad;
    if (pad) {
      pad.ctx.fillStyle = "#ffffff";
      pad.ctx.fillRect(0, 0, pad.w, pad.h);
    }
    canvas.dataset.ink = "0";
    var hint = canvas.parentNode ? canvas.parentNode.querySelector(".dc-pad-hint") : null;
    if (hint) { hint.hidden = false; if (hintText) hint.textContent = hintText; }
    if (edu.doc) edu.doc.dirty = true;
  }

  // ---------- 문항 조작 ----------
  function docRefreshFill() {
    var v = docFillText("name");
    $$('[data-doc-fill="name"]').forEach(function (el) {
      el.textContent = v || "참여자 성명";
      el.classList.toggle("is-empty", !v);
    });
    var docName = $(".dc-doctor-fields"); // 의사 확인란의 프리다이버 성명
    if (docName) {
      var first = docName.querySelector("li b");
      if (first) first.textContent = v || "—";
    }
  }

  function docSetAnswer(n, v) {
    if (!edu.doc || edu.doc.mode !== "edit") return;
    var f = edu.doc.form;
    f.answers[n] = v;
    if (v !== "yes") delete f.details[n];
    edudocDirty();
    docClearError();
    var li = document.querySelector('.dc-q[data-q="' + n + '"]');
    var q = docQ(parseInt(n, 10));
    if (li && q) {
      var tmp = document.createElement("div");
      tmp.innerHTML = docQuestionHtml(q, q.n, v, f.details[q.n] || "");
      li.parentNode.replaceChild(tmp.firstChild, li);
    }
    docRefreshYes();
  }

  function docToggleAnswer(n) {
    if (!edu.doc || edu.doc.mode !== "edit") return;
    var f = edu.doc.form;
    var cur = f.answers[n];
    docSetAnswer(n, cur === "yes" ? "no" : "yes");
  }

  function edudocDirty() { if (edu.doc) edu.doc.dirty = true; }

  function docRefreshYes() {
    var f = edu.doc ? edu.doc.form : null;
    if (!f) return;
    var yes = docYesCount(f.answers);
    var box = $("#docYesNotice");
    if (box) box.hidden = yes === 0;
    var cnt = $("#docYesCount");
    if (cnt) cnt.textContent = String(yes);
    var docBox = $(".dc-doctor");
    if (docBox) {
      if (yes > 0) docBox.setAttribute("open", "");
      else docBox.removeAttribute("open");
    }
  }

  function docAllNo() {
    if (!edu.doc || edu.doc.mode !== "edit") return;
    var f = edu.doc.form;
    docClearError();
    DOC_MED_QS.forEach(function (q) {
      f.answers[q.n] = "no";
      delete f.details[q.n];
    });
    edudocDirty();
    var list = $(".dc-q-list");
    if (list) {
      list.innerHTML = DOC_MED_QS.map(function (q) {
        return docQuestionHtml(q, q.n, "no", "");
      }).join("");
    }
    docRefreshYes();
  }

  // ---------- 저장 ----------
  function docValidate() {
    var st = edu.doc;
    var f = st.form;
    if (!String(f.name || "").trim()) return "참여자 성명을 입력해 주세요.";
    if (st.type === "medical") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.birth || ""))) return "생년월일을 입력해 주세요.";
      for (var i = 0; i < DOC_MED_QS.length; i++) {
        var q = DOC_MED_QS[i];
        if (f.answers[q.n] !== "yes" && f.answers[q.n] !== "no") return q.n + "번 문항에 예 또는 아니오로 답해 주세요.";
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.date || ""))) return "날짜를 확인해 주세요.";
    if (!f.agree) return "내용을 읽고 동의에 체크해 주세요.";
    if (!docPadHasInk("#docSigPad")) return "서명란에 손으로 서명해 주세요.";
    return "";
  }

  function docClearError() {
    if (edu.doc) edu.doc.error = "";
    var el = $("#docErr");
    if (el) { el.hidden = true; el.textContent = ""; }
  }

  function docShowError(msg) {
    var el = $("#docErr");
    if (!el) return;
    el.hidden = !msg;
    el.textContent = msg || "";
    if (msg) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  async function docSave() {
    if (!edu.doc || edu.doc.saving) return;
    if (eduPreviewOn()) {
      var pm = "교육생 화면 미리보기 중이라 저장되지 않아요. 실제 저장은 교육생 계정에서 해요.";
      docShowError(pm);
      toast(pm);
      return;
    }
    var st = edu.doc;
    var msg = docValidate();
    if (msg) { docShowError(msg); toast(msg); return; }
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    docShowError("");
    st.saving = true;
    var btn = $("#docSaveBtn");
    if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
    try {
      var f = st.form;
      var payload = {
        name: String(f.name).trim(),
        birth: f.birth || "",
        answers: f.answers,
        details: f.details,
        agree: !!f.agree,
        instructor: DOC_INSTRUCTOR,
        shop: DOC_SHOP,
        version: DOC_META[st.type].ver
      };
      var res = await sb.rpc("save_student_document", {
        p_doc_type: st.type,
        p_student_name: String(f.name).trim(),
        p_payload: payload,
        p_signature_data: docPadData("#docSigPad"),
        p_guardian_signature_data: docPadData("#docGuardianPad"),
        p_signed_date: f.date
      });
      if (res.error) throw res.error;
      var row = Array.isArray(res.data) ? res.data[0] : res.data;
      lsSet("sfd.docName", payload.name);
      if (payload.birth) lsSet("sfd.docBirth", payload.birth);
      st.saving = false;
      st.doc = row || null;
      if (row && row.id) docFullCache[String(row.id)] = row;
      st.form = docFormFromDoc(st.doc || { payload: payload, student_name: payload.name, signed_date: f.date });
      st.mode = "view";
      st.dirty = false;
      // 저장한 서류를 곧바로 목록에 반영해 교육 탭 카드가 바로 '완료'로 바뀌게 한다.
      if (row && row.id) {
        var kept = [];
        (edu.docs || []).forEach(function (d) {
          if (String(d.id) !== String(row.id)) kept.push(d);
        });
        edu.docs = [row].concat(kept);
      }
      // 서류를 다 쓰고 저장하면 교육 탭의 서류 칸은 한 줄로 접어 둔다 (v1.6.8)
      edu.docsFold = false;
      docRender();
      renderEducation();
      setTimeout(function () { docMountPads(); }, 30);
      eduLoad(true).catch(function () {});
      toast("저장했어요. 강사에게 전달됐어요.");
    } catch (err) {
      st.saving = false;
      docShowError(eduErrorText(err));
      toast(eduErrorText(err));
      if (btn) { btn.disabled = false; btn.textContent = "저장하고 강사에게 제출"; }
    }
  }

  // ---------- 인쇄 · PDF ----------
  function docPrint() {
    var st = edu.doc;
    if (!st) return;
    var form = st.form;
    var sig = st.mode === "edit" ? docPadData("#docSigPad") : ((st.doc && st.doc.signature_data) || "");
    var gsig = st.mode === "edit" ? docPadData("#docGuardianPad") : ((st.doc && st.doc.guardian_signature_data) || "");
    var html = st.type === "waiver"
      ? docWaiverPrintHtml(form, sig, gsig)
      : docMedicalPrintHtml(form, sig, gsig);
    var host = $("#docPrint");
    if (!host) return;
    host.innerHTML = html;
    setTimeout(function () { window.print(); }, 120);
  }

  function docPrintSig(src, label) {
    return '<div class="dp-sig"><span>' + esc(label) + '</span>'
      + (src ? '<img src="' + esc(src) + '" alt="서명">' : '<em>서명 없음</em>') + '</div>';
  }

  function docWaiverPrintHtml(f, sig, gsig) {
    var paras = docWaiverParas().map(function (t) {
      var parts = String(t).split(/(\{name\}|\{shop\}|\{instructor\})/);
      return '<p>' + parts.map(function (p) {
        if (p === "{name}") return '<b class="dp-fill">' + esc(String(f.name || "").trim()) + '</b>';
        if (p === "{shop}") return '<b class="dp-fill">' + esc(DOC_SHOP) + '</b>';
        if (p === "{instructor}") return '<b class="dp-fill">' + esc(DOC_INSTRUCTOR) + '</b>';
        return esc(p);
      }).join("") + '</p>';
    }).join("");
    return '<div class="dp">'
      + '<div class="dp-brand">A I D A</div>'
      + '<h1>AIDA 책임면제 및 위험부담 동의서</h1>'
      + '<p class="dp-recv">수신: AIDA 인터내셔널과 AIDA 담당 강사</p>'
      + paras
      + '<div class="dp-signs">'
      + docPrintSig(sig, "참여자 서명")
      + '<div class="dp-line"><span>서명 날짜</span><b>' + esc(docFmtDate(f.date)) + '</b></div>'
      + (gsig ? docPrintSig(gsig, "참여자의 부모 또는 보호자 서명") : '')
      + '</div>'
      + '<p class="dp-foot">' + esc(DOC_META.waiver.foot) + '</p>'
      + '</div>';
  }

  function docMedicalPrintHtml(f, sig, gsig) {
    var yes = docYesCount(f.answers);
    var rows = DOC_MED_QS.map(function (q) {
      var ans = f.answers[q.n] || "";
      return '<tr class="' + (ans === "yes" ? 'dp-yes' : '') + '">'
        + '<td class="dp-num">' + q.n + '</td>'
        + '<td class="dp-q"><b>' + esc(q.title) + '</b> : ' + esc(q.body)
        + (ans === "yes" && q.detail && f.details[q.n] ? '<div class="dp-detail">→ ' + esc(f.details[q.n]) + '</div>' : '')
        + '</td>'
        + '<td class="dp-mark">' + (ans === "yes" ? "○" : "") + '</td>'
        + '<td class="dp-mark">' + (ans === "no" ? "○" : "") + '</td>'
        + '</tr>';
    }).join("");
    var doctor = '<div class="dp-doctor">'
      + '<p class="dp-doctor-title">의사 확인(만약 1페이지에서 “예”에 하나라도 체크 한 경우)</p>'
      + '<p>☐ 본인은 상기 참여자에 대해 프리다이빙에 부적합한 의학적 상태가 발견되지 않았음을 확인합니다.</p>'
      + '<p>☐ 본인은 상기 참여자의 프리다이빙 참여를 추천할 수 없습니다.</p>'
      + '<div class="dp-line"><span>프리다이버 성명</span><b>' + esc(String(f.name || "").trim()) + '</b></div>'
      + '<div class="dp-line"><span>의사 성명</span><b></b></div>'
      + '<div class="dp-line"><span>의사 서명</span><b></b></div>'
      + '<div class="dp-line"><span>날짜</span><b></b></div>'
      + '<div class="dp-line"><span>의사 전화번호</span><b></b></div>'
      + '<div class="dp-line"><span>의사 도장 또는 우편주소</span><b></b></div>'
      + '<p class="dp-doctor-foot">상기 본인의 서명은 본인이 해당 지원자의 의료 진술서를 완벽하게 검토하였고 프리다이빙에서 금기시하는 어떠한 항목도 발견하지 못하였음을 증명합니다.</p>'
      + '</div>';
    return '<div class="dp">'
      + '<div class="dp-brand">A I D A</div>'
      + '<h1>AIDA 의료진술서</h1>'
      + '<p class="dp-recv">중요 - 반드시 읽어주세요!</p>'
      + docMedParas().map(function (t) { return '<p>' + esc(t) + '</p>'; }).join("")
      + '<p class="dp-name">프리다이버 성명 : <b class="dp-fill">' + esc(String(f.name || "").trim()) + '</b></p>'
      + '<table class="dp-table"><thead><tr><th></th><th></th><th class="dp-mark">예</th><th class="dp-mark">아니오</th></tr></thead>'
      + '<tbody>' + rows + '</tbody></table>'
      + '<p>' + esc("본인은 상기 질문에 대하여 정확하고 정직하게 답변하였음을 보증합니다. 본인은 현재 또는 과거의 모든 건강 상태와 관련된 사항을 명확하게 밝히지 않는 부작위에 대해 책임질 것을 동의합니다. 본인은 본 문서가 원본인 AIDA MEDICAL STATEMENT V2.2로부터 번역되었음을 인지하였으며, 원본을 직접 확인하였음을 보증합니다.") + '</p>'
      + '<div class="dp-signs">'
      + docPrintSig(sig, "참여자 서명")
      + '<div class="dp-line"><span>생년월일</span><b>' + esc(f.birth || "") + '</b></div>'
      + '<div class="dp-line"><span>날짜</span><b>' + esc(docFmtDate(f.date)) + '</b></div>'
      + (gsig ? docPrintSig(gsig, "부모 또는 보호자 서명") : '')
      + '</div>'
      + (yes > 0 ? doctor : '')
      + '<p class="dp-foot">' + esc(DOC_META.medical.foot) + '</p>'
      + '</div>';
  }

  // ---------- 교육 탭 안의 서류 카드 ----------
  function docStatusChip(d) {
    if (docFilled(d)) return '<span class="edu-chip is-ok">완료</span>';
    return '<span class="edu-chip is-wait">미제출</span>';
  }

  // 서류는 기본으로 한 줄만 보여주고, 펼치기를 누르면 자세히 보인다 (v1.6.8)
  // edu.docsFold = true 이면 펼친 상태 — 다시 그려도 그 상태를 유지한다.
  function eduDocsOpen() {
    return edu.docsFold === true;
  }

  function eduDocsCardHtml() {
    if (!account.userId) return "";
    var allDone = DOC_ORDERS.every(function (t) { return docFilled(docOwn(t)); });
    var open = eduDocsOpen();
    var short = { waiver: "면책", medical: "의료" };

    // 한 줄 바 — 서류 이름·상태를 눌러 바로 보기/작성할 수 있다.
    var pills = DOC_ORDERS.map(function (t) {
      var d = docOwn(t);
      var done = docFilled(d);
      var yesCount = t === "medical" && d ? docYesCount((d.payload || {}).answers) : 0;
      return '<button type="button" class="edu-doc-pill' + (done ? ' is-on' : ' is-wait') + '"'
        + ' data-edu-act="open-doc" data-type="' + t + '"'
        + ' title="' + esc(DOC_META[t].full + ' ' + DOC_META[t].ver + (done ? ' · ' + docFmtDate(d.signed_date) + ' 서명' : '')) + '">'
        + '<span class="edu-doc-pill-dot" aria-hidden="true"></span>'
        + esc(short[t] || DOC_META[t].label)
        + (done ? ' 완료' : ' 작성')
        + (yesCount ? '<em class="edu-doc-yes">예 ' + yesCount + '</em>' : '')
        + '</button>';
    }).join("");

    var rows = DOC_ORDERS.map(function (t) {
      var meta = DOC_META[t];
      var d = docOwn(t);
      var done = docFilled(d);
      var yesCount = t === "medical" && d ? docYesCount((d.payload || {}).answers) : 0;
      return '<li class="edu-doc-row">'
        + '<div class="edu-doc-what">'
        + '<strong>' + esc(meta.label) + (done && yesCount ? ' <em class="edu-doc-yes">예 ' + yesCount + '</em>' : '') + '</strong>'
        + '<span class="edu-mini">' + esc(meta.full) + ' ' + esc(meta.ver)
        + (done ? ' · ' + esc(docFmtDate(d.signed_date)) + ' 서명' : '') + '</span>'
        + '</div>'
        + '<div class="edu-doc-act">'
        + docStatusChip(d)
        + '<button type="button" class="btn-ghost btn-tiny" data-edu-act="open-doc" data-type="' + t + '">'
        + (done ? '보기' : '작성') + '</button>'
        + '</div></li>';
    }).join("");

    return '<div class="card edu-card edu-docs-mini" id="eduDocsCard">'
      + '<div class="edu-docs-bar">'
      + '<span class="edu-docs-title"><svg class="edu-head-icon"><use href="#i-doc"/></svg>수업 전 서류</span>'
      + '<span class="edu-docs-pills">' + pills + '</span>'
      + '<button type="button" class="edu-docs-fold" data-edu-act="toggle-docs" aria-expanded="' + (open ? 'true' : 'false') + '">'
      + (open ? '접기' : '펼치기') + '<i class="edu-docs-caret" aria-hidden="true"></i></button>'
      + '</div>'
      + (open
        ? '<ul class="edu-doc-list">' + rows + '</ul>'
          + '<p class="edu-note">' + (allDone
            ? '서명한 서류는 담당 강사에게 전달됐어요. 고칠 내용이 있으면 보기에서 수정할 수 있어요.'
            : 'AIDA 수업 전에 면책동의서와 의료진술서를 쓰고 서명해 주세요. 저장하면 담당 강사에게 전달됩니다.') + '</p>'
        : '')
      + '</div>';
  }

  // 강사 — 제출 현황 (접어 두기)
  function eduDocsOverviewHtml() {
    var students = edu.students || [];
    if (!students.length) return "";
    var doneCount = students.filter(function (s) {
      return docFilled(docOfUser(s, "waiver")) || docFilled(docOfUser(s, "medical"));
    }).length;
    var rows = students.map(function (s) {
      var w = docOfUser(s, "waiver");
      var m = docOfUser(s, "medical");
      var yes = m ? docYesCount((m.payload || {}).answers) : 0;
      var on = s.id === edu.studentId;
      return '<li class="edu-doc-stat' + (on ? ' is-active' : '') + '">'
        + '<button type="button" class="edu-doc-stat-main" data-edu-act="pick-student" data-id="' + esc(s.id) + '">'
        + '<span class="edu-doc-stat-name">' + esc(eduStudentLabel(s) || s.email) + '</span>'
        + '<span class="edu-mini">' + esc(s.level || "AIDA2") + '</span>'
        + '</button>'
        + '<span class="edu-doc-stat-chips">'
        + '<span class="edu-tiny-chip' + (docFilled(w) ? ' is-on' : '') + '">면책 ' + (docFilled(w) ? '완료' : '미제출') + '</span>'
        + '<span class="edu-tiny-chip' + (docFilled(m) ? ' is-on' : '') + '">의료 ' + (docFilled(m) ? '완료' : '미제출') + '</span>'
        + (yes ? '<span class="edu-tiny-chip is-alert">예 ' + yes + '</span>' : '')
        + '</span>'
        + '</li>';
    }).join("");
    return '<div class="card edu-card" id="eduDocStats">'
      + '<div class="card-head edu-card-head"><h2><svg class="edu-head-icon"><use href="#i-doc"/></svg>서류 제출 현황</h2>'
      + '<span class="edu-mini">' + doneCount + '/' + students.length + '명 제출</span></div>'
      + '<details class="edu-doc-stats" data-edu-key="doc-stats"><summary>교육생별 서류 보기</summary>'
      + '<ul class="edu-doc-stat-list">' + rows + '</ul>'
      + '</details></div>';
  }

  // 강사 — 교육생 카드 안의 제출 서류
  function eduStudentDocsHtml(s) {
    var rows = DOC_ORDERS.map(function (t) {
      var d = docOfUser(s, t);
      var done = docFilled(d);
      var yes = t === "medical" && d ? docYesCount((d.payload || {}).answers) : 0;
      return '<div class="edu-doc-line">'
        + '<div class="edu-doc-what"><strong>' + esc(DOC_META[t].label) + '</strong>'
        + '<span class="edu-mini">' + (done ? esc(docFmtDate(d.signed_date)) + ' 서명' + (yes ? ' · 예 ' + yes : '') : '아직 제출하지 않았어요') + '</span></div>'
        + (done
          ? '<button type="button" class="btn-ghost btn-tiny" data-edu-act="admin-open-doc" data-doc-id="' + esc(d.id) + '">보기</button>'
          : '<span class="edu-chip is-wait">미제출</span>')
        + '</div>';
    }).join("");
    return '<div class="edu-doc-block">'
      + '<div class="edu-pool-head"><span class="edu-pool-title">수업 전 서류</span>'
      + '<span class="edu-mini">' + (DOC_ORDERS.every(function (t) { return docFilled(docOfUser(s, t)); }) ? '모두 제출' : '작성 필요') + '</span></div>'
      + rows
      + '</div>';
  }

  function docFindById(id) {
    var list = edu.docs || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }

  // ---------- 교육생 화면 ----------
  function eduStudentHtml() {
    var course = eduPreviewCourse() || edu.course;
    if (!course) return eduOnboardingHtml() + eduDocsCardHtml();
    var level = course.level || "AIDA2";
    // v1.6.9 — 내 과정(한 줄) → 수업 전 서류 → 수영장 회차(이론·스텝·신청 현황) → 과정성취표 → 수업 신청 (v1.7.3)
    return eduMyCourseHtml(course) + eduDocsCardHtml() + eduPoolCardHtml(course)
      + eduMyChecklistHtml(course) + eduRequestFormHtml(course);
  }

  function eduOnboardingHtml() {
    return '<div class="card edu-card edu-onboard">'
      + '<h2 class="edu-onboard-title">내 과정 등록</h2>'
      + '<p class="edu-card-sub">AIDA에 등록한 이름과 목표 과정을 골라 주세요. 강사가 확인하면 성취표가 함께 채워집니다.</p>'
      + '<div class="edu-form-row"><label class="edu-field-label" for="eduOnboardName">이름</label>'
      + '<input class="field" id="eduOnboardName" type="text" maxlength="30" placeholder="예: 김병선" value="'
      + esc((prefs.nickname || "").trim()) + '"></div>'
      + '<p class="edu-field-label">목표 과정</p>'
      + '<div class="edu-level-picker">'
      + EDU_LEVELS.map(function (l) {
        return '<label class="edu-level-opt"><input type="radio" name="eduOnboardLevel" value="' + l + '"'
          + (l === "AIDA2" ? ' checked' : '') + '><span><strong>' + l + '</strong><em>' + esc(eduPlan(l).summary) + '</em></span></label>';
      }).join("")
      + '</div>'
      + '<button type="button" class="btn-primary edu-gate-btn" data-edu-act="create-course">내 과정 시작하기</button>'
      + '<p class="edu-note">등록한 계정 이메일(' + esc(account.email || "") + ')로 과정이 만들어집니다.</p>'
      + '</div>';
  }

  // ---------- 레벨별 교재·공식 매뉴얼 보기 (v1.7.6 → v1.7.7) ----------
  // kind: "course" = 교육자료(수정본) · "manual" = AIDA 공식 매뉴얼
  function eduBookSet(kind) { return String(kind) === "manual" ? EDU_MANUAL_OFFICIAL : EDU_MANUALS; }
  function eduBookLabel(kind) { return String(kind) === "manual" ? "매뉴얼" : "교재"; }
  function eduBookIcon(kind) { return String(kind) === "manual" ? "i-doc" : "i-book"; }
  // 버튼 안에서는 연도를 빼고 판 번호만 보인다(v1.03.00KR). 연도는 title·다른 안내에 남긴다.
  function eduShortVer(ver) { return String(ver || "").replace(/\s+\d{4}$/, ""); }

  function eduManualInfo(level, kind) {
    return eduBookSet(kind)[String(level || "").toUpperCase()] || null;
  }

  // Signed URL은 1시간짜리라 50분 동안은 다시 받지 않고 그대로 쓴다.
  function eduManualUrl(level, kind) {
    var info = eduManualInfo(level, kind);
    if (!info) return Promise.reject(new Error("no-manual"));
    var key = info.file;
    var cached = eduManualLinks[key];
    if (cached && cached.exp > Date.now() + 60000) return Promise.resolve(cached.url);
    if (eduManualPending[key]) return eduManualPending[key];
    if (!eduNeedSb()) return Promise.reject(new Error("no-cloud"));
    var task = sb.storage.from(EDU_MANUAL_BUCKET).createSignedUrl(info.file, 3600).then(function (res) {
      eduManualPending[key] = null;
      if (res.error) throw res.error;
      var url = (res.data && (res.data.signedUrl || res.data.signedURL)) || "";
      if (!url) throw new Error("no-url");
      eduManualLinks[key] = { url: url, exp: Date.now() + 3600 * 1000 };
      return url;
    }, function (err) {
      eduManualPending[key] = null;
      throw err;
    });
    eduManualPending[key] = task;
    return task;
  }

  // 누른 그 순간에 빈 창을 먼저 열고, 주소를 받은 뒤 그 창으로 PDF를 띄운다.
  // (iOS 홈 화면 앱에서는 주소를 받은 뒤에 window.open하면 팝업이 막힘 — v1.7.6)
  function eduOpenManual(level, kind) {
    var info = eduManualInfo(level, kind);
    var label = eduBookLabel(kind);
    var obj = label + (String(kind) === "manual" ? "을" : "를");
    if (!info) { toast(obj + " 찾지 못했어요."); return; }
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    var win = null;
    try { win = window.open("", "_blank"); } catch (e) { win = null; }
    if (win && win.document) {
      try {
        win.document.title = obj + " 불러오는 중…";
        win.document.body.style.margin = "0";
        win.document.body.innerHTML = '<p style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;'
          + 'padding:28px 20px;font-size:15px;color:#555">' + obj + ' 불러오는 중…</p>';
      } catch (e) { /* 다른 창의 문서는 건드릴 수 없다 — 그대로 둔다 */ }
    }
    eduManualUrl(level, kind).then(function (url) {
      if (win && !win.closed) win.location.replace(url);
      else window.location.href = url;   // 새 창이 막혔으면 이 창에서 바로 연다(뒤로 가면 앱으로 돌아옴)
    }).catch(function (err) {
      if (win && !win.closed) win.close();
      if (window.console) console.warn("manual open failed", kind, err);
      toast(obj + " 열지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    });
  }

  // 교육생 — 내 과정 카드 아래 교재·매뉴얼 두 버튼을 한 줄로 (v1.7.7)
  function eduBookRowHtml(level) {
    var lv = String(level || "").toUpperCase();
    function btn(kind) {
      var info = eduManualInfo(lv, kind);
      if (!info) return "";
      var label = eduBookLabel(kind);
      return '<button type="button" class="edu-book-btn is-' + kind + '"'
        + ' data-edu-act="open-manual" data-level="' + esc(lv) + '" data-kind="' + kind + '"'
        + ' title="' + esc(lv + " " + label + " " + info.ver + (info.same ? " · 교육자료와 같은 책" : "")) + '">'
        + '<svg class="edu-book-ico" aria-hidden="true"><use href="#' + eduBookIcon(kind) + '"/></svg>'
        + '<span class="edu-book-txt"><span class="edu-book-lv">' + esc(lv) + ' </span>' + esc(label) + '</span>'
        + '<span class="edu-book-ver">' + esc(eduShortVer(info.ver)) + '</span>'
        + '</button>';
    }
    var row = btn("course") + btn("manual");
    return row ? '<div class="edu-book-row">' + row + '</div>' : "";
  }

  // 강사 — 선택한 교육생 과정 옆의 작은 교재·매뉴얼 버튼
  // 강사 화면 위쪽의 레벨별 AIDA1~4 교재·매뉴얼 두 줄은 v1.7.9에서 뺐다 —
  // 교육생을 고르면 그 이름·과정 옆 버튼으로 바로 열 수 있어 중복이었다.
  function eduManualMiniHtml(level) {
    var lv = String(level || "").toUpperCase();
    function btn(kind) {
      var info = eduManualInfo(lv, kind);
      if (!info) return "";
      var label = eduBookLabel(kind);
      return '<button type="button" class="edu-manual-mini is-' + kind + '"'
        + ' data-edu-act="open-manual" data-level="' + esc(lv) + '" data-kind="' + kind + '"'
        + ' title="' + esc(lv + " " + label + " " + info.ver + (info.same ? " · 교육자료와 같은 책" : "")) + '">'
        + '<svg class="edu-manual-ico" aria-hidden="true"><use href="#' + eduBookIcon(kind) + '"/></svg>' + esc(label) + '</button>';
    }
    return btn("course") + btn("manual");
  }

  // 내 과정 — 이름 · 과정명 · 시작일 한 줄로 끝낸다 (v1.6.9)
  function eduMyCourseHtml(course) {
    var level = course.level || "AIDA2";
    var start = eduCourseStartKey(course);
    var name = course.student_name || "내 과정";
    return '<div class="card edu-card">'
      + '<div class="edu-course-head">'
      + '<h2 class="edu-course-title" title="' + esc(name + ' · ' + level + (start ? ' · 시작 ' + eduDotDate(start) : '')) + '">'
      + '<span class="edu-course-name">' + esc(name) + '</span>'
      + '<span class="edu-course-sep" aria-hidden="true">·</span>'
      + '<span class="edu-level-badge">' + esc(level) + '</span>'
      + (start
        ? '<span class="edu-course-sep" aria-hidden="true">·</span>'
          + '<span class="edu-course-date">' + esc(eduDotDate(start)) + '</span>'
        : '')
      + '</h2>'
      + '<button type="button" class="link-btn" data-edu-act="change-level">과정 변경</button>'
      + '</div>'
      + eduBookRowHtml(level)
      + '</div>';
  }

  function eduMyChecklistHtml(course) {
    var level = course.level || "AIDA2";
    var plan = eduPlan(level);
    var checklist = course.checklist || {};
    var total = 0, done = 0;
    plan.groups.forEach(function (g) {
      g.items.forEach(function (it) { total += 1; if (checklist[it.id]) done += 1; });
    });
    var pct = total ? Math.round((done / total) * 100) : 0;

    var groups = plan.groups.map(function (g, idx) {
      var gdone = g.items.filter(function (it) { return !!checklist[it.id]; }).length;
      var rows = g.items.map(function (it) {
        return '<div class="edu-item is-readonly' + (checklist[it.id] ? ' is-checked' : '') + '">'
          + '<span class="edu-tick">' + (checklist[it.id] ? '<svg><use href="#i-check"/></svg>' : '') + '</span>'
          + '<span class="edu-item-name">' + esc(it.name)
          + (it.hint ? '<em>' + esc(it.hint) + '</em>' : '') + '</span>'
          + eduItemBadgesHtml(checklist, it.id)
          + '</div>';
      }).join("");
      return '<details class="edu-group" data-edu-key="group-' + idx + '"' + (idx === 0 ? ' open' : '') + '>'
        + '<summary class="edu-group-head"><span>' + esc(g.name) + '</span>'
        + '<span class="edu-group-count">' + gdone + '/' + g.items.length + '</span></summary>'
        + '<div class="edu-group-body">' + rows + '</div></details>';
    }).join("");

    return '<div class="card edu-card">'
      + '<div class="card-head edu-card-head"><h2>과정성취표</h2>'
      + '<span class="edu-mini">' + pct + '% · ' + done + '/' + total + '</span></div>'
      + '<div class="edu-progress"><i style="width:' + pct + '%"></i></div>'
      + groups
      + '</div>';
  }

  function eduRequestFormHtml(course) {
    var level = (course && course.level) || "AIDA2";
    var plan = eduPlan(level);
    var next = eduNextRound(course);
    var theoryPending = !(course && course.theory_done);
    var lessonPools = plan.quota.filter(function (q) {
      if (q.pool === "이론" && course && course.theory_done) return false;   // 이론을 마쳤으면 이론 신청은 숨김
      return eduPoolQuotaLeft(level, course, q.pool) > 0;
    }).map(function (q) { return q.pool; });
    // 회차를 다 마쳤어도 수업 신청창은 계속 연다 — 추가 수업도 같은 창에서 신청 (v1.7.3)
    if (!lessonPools.length && next.complete) {
      plan.quota.forEach(function (q) {
        if (q.pool === "이론") return;
        if (lessonPools.indexOf(q.pool) < 0) lessonPools.push(q.pool);
      });
    }
    var lessonOpen = lessonPools.length > 0;

    // 수업 / 자율연습 — 회차를 다 마쳤어도 수업창을 막지 않는다 (v1.7.3)
    if (edu.form.kind !== EDU_KIND_PRACTICE) edu.form.kind = EDU_KIND_LESSON;
    if (!lessonOpen) edu.form.kind = EDU_KIND_PRACTICE;
    var isPractice = edu.form.kind === EDU_KIND_PRACTICE;
    var pools = isPractice ? EDU_PRACTICE_POOLS.slice() : lessonPools;

    // 정규 회차가 막혔을 때 그 이유를 위에 한 줄로 남긴다 (신청란은 자율연습으로 계속 연다)
    var notice = "";
    if (next.complete) {
      notice = '<div class="edu-next is-done"><span class="edu-next-tag">완료</span>'
        + '<strong>' + esc(level) + ' 수영장 ' + eduPoolTotal(level) + '회차를 모두 마쳤어요</strong>'
        + '<span class="edu-next-sub">추가 수업도 신청할 수 있어요</span></div>';
    } else if (!lessonPools.length) {
      notice = '<p class="edu-note">과정 회차를 모두 신청했어요. 강사 확정을 기다려 주세요.</p>';
    }

    // 이론을 마치면 회차 순서에 맞는 다음 수업을 미리 골라 둔다 (v1.6.9)
    var suggested = isPractice
      ? ""
      : ((theoryPending && pools.indexOf("이론") >= 0)
        ? "이론"
        : (next.pool && pools.indexOf(next.pool) >= 0 ? next.pool : ""));
    if (edu.form.poolAuto === undefined) edu.form.poolAuto = true;
    if (edu.form.poolAuto && suggested) edu.form.pool = suggested;
    if (isPractice && edu.form.poolAuto) edu.form.pool = pools[0];
    if (pools.indexOf(edu.form.pool) < 0) edu.form.pool = suggested || pools[0];
    if (!eduValidDate(edu.form.date)) edu.form.date = todayKey();
    var pool = edu.form.pool;

    var hint = "";
    if (isPractice) {
      hint = '<div class="edu-next is-practice"><span class="edu-next-tag">자율연습</span>'
        + '<strong>회차와 상관없이 신청할 수 있어요</strong>'
        + '<span class="edu-next-sub">강사 확인 뒤 확정됩니다</span></div>';
    } else if (suggested === "이론") {
      hint = '<div class="edu-next"><span class="edu-next-tag">먼저</span>'
        + '<strong>이론교육</strong><span class="edu-next-sub">수영장 수업 전에 이론부터 신청해요</span></div>';
    } else if (next.pool) {
      hint = '<div class="edu-next"><span class="edu-next-tag">다음 수업</span>'
        + '<strong>' + next.n + '회차 · ' + esc(next.pool) + '</strong></div>';
    }

    var kindSeg = '<div class="segmented edu-kind-seg" role="tablist" aria-label="신청 종류">'
      + '<button type="button" class="seg-btn' + (!isPractice ? ' is-active' : '') + '" data-edu-act="pick-kind" data-kind="' + esc(EDU_KIND_LESSON) + '" role="tab" aria-selected="' + (!isPractice) + '"'
      + (lessonOpen ? '' : ' disabled') + '>' + esc(EDU_KIND_LESSON) + '</button>'
      + '<button type="button" class="seg-btn' + (isPractice ? ' is-active' : '') + '" data-edu-act="pick-kind" data-kind="' + esc(EDU_KIND_PRACTICE) + '" role="tab" aria-selected="' + isPractice + '">'
      + esc(EDU_KIND_PRACTICE) + '</button>'
      + '</div>';

    var seg = pools.map(function (p) {
      return '<button type="button" class="seg-btn' + (p === pool ? ' is-active' : '') + '" data-edu-act="pick-pool" data-pool="' + esc(p) + '" role="tab" aria-selected="' + (p === pool) + '">'
        + esc(p === "딥스테이션" ? "딥스" : p)
        + (isPractice ? '' : '<em class="edu-seg-left">' + eduPoolQuotaLeft(level, course, p) + '</em>')
        + '</button>';
    }).join("");

    var isTheory = pool === "이론";
    var fee = eduFeeInfo(pool, edu.form.date);

    var bodyHtml = isTheory
      ? '<div class="edu-theory-req">'
        + '<div class="edu-form-row">'
        + '<label class="edu-field-label" for="eduTheoryReqDate">시작일</label>'
        + '<input class="field" id="eduTheoryReqDate" type="date" min="' + esc(todayKey()) + '" value="' + esc(edu.form.theoryDate || "") + '">'
        + '<span class="edu-mini">비워도 신청 가능</span>'
        + '</div>'
        + '</div>'
        + '<button type="button" class="btn-primary edu-apply-btn" data-edu-act="apply" id="eduApplyBtn">이론교육 신청하기</button>'
      : '<div class="edu-form-row">'
        + '<label class="edu-field-label" for="eduReqDate">날짜</label>'
        + '<input class="field" id="eduReqDate" type="date" min="' + esc(todayKey()) + '" value="' + esc(edu.form.date) + '">'
        + '<span class="edu-date-day" id="eduDateDay">' + esc(eduDayName(edu.form.date)) + '요일' + (EDU_HOLIDAYS[edu.form.date] ? ' · ' + esc(EDU_HOLIDAYS[edu.form.date]) : '') + '</span>'
        + '</div>'
        + '<div class="edu-slots" id="eduSlots">' + eduSlotsHtml(pool, edu.form.date) + '</div>'
        + '<p class="edu-fee-line" id="eduFeeLine">입장료 · ' + esc(fee.text) + '</p>'
        + eduOptionsHtml(pool)
        + '<button type="button" class="btn-primary edu-apply-btn" data-edu-act="apply" id="eduApplyBtn"' + (edu.form.slot ? '' : ' disabled') + '>'
        + (edu.form.slot ? esc(edu.form.slot) + ' 신청하기' : '회차를 골라 주세요') + '</button>';

    return '<div class="card edu-card" id="eduRequestCard">'
      + '<div class="card-head edu-card-head"><h2>수업 신청</h2>'
      + '<span class="edu-mini">' + (isPractice ? esc(EDU_KIND_PRACTICE) : '정규 회차') + '</span></div>'
      + notice
      + kindSeg
      + hint
      + (pools.length > 1
        ? '<div class="segmented edu-pool-seg" role="tablist" aria-label="수영장 선택">' + seg + '</div>'
        : '')
      + bodyHtml
      + '</div>';
  }

  // 장비 렌탈 단가표 (풀별)
  function eduRentalList(pool) {
    return (POOL_INFO[pool] && POOL_INFO[pool].rental) || [];
  }

  function eduRentalSelected(pool) {
    return eduRentalList(pool).filter(function (it) {
      return !!edu.form.rentalItems[it.key];
    });
  }

  function eduRentalSum(pool) {
    return eduRentalSelected(pool).reduce(function (sum, it) { return sum + (it.price || 0); }, 0);
  }

  // 입장료 + 장비대여 + 카풀 = 총 예상 금액
  function eduTotals(pool, dateKeyValue) {
    var fee = eduFeeInfo(pool, dateKeyValue);
    var rental = eduRentalSum(pool);
    var carpool = edu.form.carpool ? 10000 : 0;
    return {
      entry: fee.amount || 0,
      entryText: fee.text,
      rental: rental,
      carpool: carpool,
      total: (fee.amount || 0) + rental + carpool
    };
  }

  function eduPriceText(price) {
    return price > 0 ? Number(price).toLocaleString("ko-KR") + "원" : "무료";
  }

  function eduTotalsHtml(pool, dateKeyValue) {
    if (pool === "이론") return "";
    var t = eduTotals(pool, dateKeyValue);
    var count = eduRentalSelected(pool).length;
    return '<ul class="edu-total-list">'
      + '<li><span>입장료</span><strong>' + eduMoney(t.entry) + '<em>' + esc(t.entryText.replace(/^[0-9,]+원\s*/, "")) + '</em></strong></li>'
      + '<li><span>장비 대여</span><strong>' + eduMoney(t.rental) + (count ? '<em>' + count + '개</em>' : '') + '</strong></li>'
      + '<li><span>카풀' + (edu.form.carpool ? ' (왕복)' : '') + '</span><strong>' + eduMoney(t.carpool) + '</strong></li>'
      + '<li class="is-total"><span>총 예상 금액</span><strong>' + eduMoney(t.total) + '</strong></li>'
      + '</ul>';
  }

  // 장비대여 · 카풀 신청란 (신청 폼)
  function eduOptionsHtml(pool) {
    if (pool === "이론") {
      return '<p class="edu-note">이론 교육은 장비대여·카풀이 없어요.</p>';
    }
    var chips = eduRentalList(pool).map(function (it) {
      var on = !!edu.form.rentalItems[it.key];
      return '<label class="edu-rental-chip' + (on ? ' is-on' : '') + '">'
        + '<input type="checkbox" data-edu-rental-item="' + esc(it.key) + '" data-price="' + (it.price || 0) + '"'
        + (on ? ' checked' : '') + '>'
        + '<span class="edu-rental-name">' + esc(it.label) + '</span>'
        + '<em class="edu-rental-price' + (it.price ? '' : ' is-free') + '">' + eduPriceText(it.price) + '</em>'
        + '</label>';
    }).join("");

    var anyRental = eduRentalSelected(pool).length > 0;

    return '<div class="edu-opt-block">'
      + '<div class="edu-opt-head"><strong>장비대여</strong><span class="edu-mini">' + esc(pool) + ' 요금</span></div>'
      + '<div class="edu-rental-grid">' + chips + '</div>'
      + '<div class="edu-rental-note-row" id="eduRentalNoteRow"' + (anyRental ? '' : ' hidden') + '>'
      + '<textarea class="field" id="eduRentalNote" rows="2" maxlength="200" placeholder="사이즈·요청 사항 (예: 수트 M, 오리발 260)">' + esc(edu.form.rentalNote || '') + '</textarea>'
      + '</div>'
      + '<details class="edu-caution-toggle">'
      + '<summary>파손 · 반납 주의사항</summary>'
      + '<ul class="edu-rental-caution">'
      + '<li>※ 장비 이용 중 부주의 또는 과실로 인해 장비가 파손될 경우, 해당 장비의 수리비 또는 교체 비용 전액을 부담하셔야 하는 점 양해 부탁드립니다.</li>'
      + '<li>※ 장비 반납 시에는 반드시 담당 강사에게 직접 전달해 주시고, 장비의 파손 및 이상 유무를 함께 확인해 주시기 바랍니다.</li>'
      + '</ul></details>'
      + '</div>'
      + '<div class="edu-opt-block">'
      + '<label class="edu-item edu-theory-row">'
      + '<input type="checkbox" data-edu-carpool' + (edu.form.carpool ? ' checked' : '') + '>'
      + '<span class="edu-item-name">카풀 신청<em>왕복 10,000원 · 탑승 위치는 운전자 안내(단체채팅)</em></span>'
      + '</label>'
      + '</div>'
      + '<div class="edu-total-box" id="eduTotalBox">' + eduTotalsHtml(pool, edu.form.date) + '</div>'
      + '<p class="edu-note">입장료·대여비·카풀비는 <b>토스뱅크 1000-1505-7159 (선데이프리다이빙)</b>로 입금해 주세요.</p>';
  }

  function eduSlotsHtml(pool, dateKeyValue) {
    var states = eduSlotStates(pool, dateKeyValue);
    return states.map(function (s) {
      var on = edu.form.slot === s.label && !s.disabled;
      return '<button type="button" class="edu-slot' + (on ? ' is-active' : '') + (s.disabled ? ' is-off' : '') + '"'
        + (s.disabled ? ' disabled' : ' data-edu-act="pick-slot" data-slot="' + esc(s.label) + '"')
        + '>'
        + '<span class="edu-slot-label">' + esc(s.label) + '</span>'
        + (s.disabled ? '<span class="edu-slot-reason">' + esc(s.reason) + '</span>' : '')
        + '</button>';
    }).join("");
  }

  function eduReqItemsText(r) {
    if (!r || !Array.isArray(r.rental_items) || !r.rental_items.length) return "";
    return "장비 " + r.rental_items.map(function (it) {
      return it.label + (it.price ? " " + Number(it.price).toLocaleString("ko-KR") + "원" : " 무료");
    }).join(" · ");
  }

  // ---------- 동작 ----------
  function eduRefreshTotalsOnly() {
    var box = $("#eduTotalBox");
    if (box) box.innerHTML = eduTotalsHtml(edu.form.pool, edu.form.date);
  }

  function eduRefreshSlotsOnly() {
    var pool = edu.form.pool;
    var slots = $("#eduSlots");
    if (slots) slots.innerHTML = eduSlotsHtml(pool, edu.form.date);
    var fee = $("#eduFeeLine");
    if (fee) fee.textContent = "입장료 · " + eduFeeInfo(pool, edu.form.date).text;
    var day = $("#eduDateDay");
    if (day) day.textContent = (eduDayName(edu.form.date) || "") + "요일" + (EDU_HOLIDAYS[edu.form.date] ? " · " + EDU_HOLIDAYS[edu.form.date] : "");
    var apply = $("#eduApplyBtn");
    if (apply) {
      apply.disabled = !edu.form.slot;
      apply.textContent = edu.form.slot ? edu.form.slot + " 신청하기" : "회차를 골라 주세요";
    }
    eduRefreshTotalsOnly();
  }

  function eduPickKind(kind) {
    var next = kind === EDU_KIND_PRACTICE ? EDU_KIND_PRACTICE : EDU_KIND_LESSON;
    if (edu.form.kind === next) return;
    edu.form.kind = next;
    edu.form.slot = "";
    edu.form.pool = "";
    edu.form.poolAuto = true;
    renderEducation();
  }

  function eduPickPool(pool) {
    edu.form.pool = pool;
    edu.form.slot = "";
    edu.form.poolAuto = false;
    renderEducation();
  }

  function eduPickSlot(label) {
    edu.form.slot = (edu.form.slot === label) ? "" : label;
    eduRefreshSlotsOnly();
  }

  function eduOpenApplySheet() {
    var pool = edu.form.pool;
    var isTheory = pool === "이론";
    var kind = eduKind();
    var isPractice = kind === EDU_KIND_PRACTICE;
    var dateKeyValue = isTheory ? (edu.form.theoryDate || todayKey()) : edu.form.date;
    var slot = isTheory ? (edu.form.theoryDate ? "이론 시작" : "날짜 미지정") : edu.form.slot;

    if (!pool || (!isTheory && (!eduValidDate(dateKeyValue) || !slot))) {
      toast("수영장 · 날짜 · 회차를 골라 주세요.");
      return;
    }
    var fee = eduFeeInfo(pool, dateKeyValue);
    if (!isTheory) {
      var states = eduSlotStates(pool, dateKeyValue);
      var chosen = states.filter(function (s) { return s.label === slot; })[0];
      if (!chosen || chosen.disabled) {
        toast("지금은 신청할 수 없는 회차예요. 날짜를 다시 확인해 주세요.");
        return;
      }
    }

    var info = POOL_INFO[pool];
    var totals = eduTotals(pool, dateKeyValue);
    var selectedItems = eduRentalSelected(pool);
    var feeRows = info.fee
      ? '<li><span>입장료</span><strong>' + esc(fee.text) + '</strong></li>'
        + '<li class="edu-fee-rule"><span>평일</span><strong>' + eduMoney(info.fee.weekday) + '</strong></li>'
        + '<li class="edu-fee-rule"><span>주말·공휴일</span><strong>' + eduMoney(info.fee.weekend) + '</strong></li>'
      : '<li><span>입장료</span><strong>이론 교육 · 별도 없음</strong></li>';

    var depositBox = info.fee
      ? '<div class="edu-deposit-box"><strong>교육 확정 안내</strong>'
        + '<p>총 <b class="edu-deposit-total" id="eduDepositTotal">' + eduMoney(totals.total) + '</b>을 <b>토스뱅크 1000-1505-7159</b>로 입금해 주세요.</p></div>'
      : '';

    var itemRows = selectedItems.map(function (it) {
      return '<li><span>' + esc(it.label) + '</span><strong>' + eduPriceText(it.price) + '</strong></li>';
    }).join("");

    var optionsBox = info.fee
      ? (selectedItems.length
          ? '<div class="edu-sheet-block"><div class="edu-opt-head"><strong>장비대여</strong>'
            + '<span class="edu-mini">' + selectedItems.length + '개 · ' + eduMoney(totals.rental) + '</span></div>'
            + '<ul class="edu-sheet-mini">' + itemRows + '</ul>'
            + (edu.form.rentalNote ? '<p class="edu-note">요청: ' + esc(edu.form.rentalNote) + '</p>' : '')
            + '</div>'
          : '')
        + '<div class="edu-sheet-block"><label class="edu-agree"><input type="checkbox" id="eduSheetCarpool"'
        + (edu.form.carpool ? ' checked' : '') + '>'
        + '<span>카풀 신청 <b>왕복 10,000원</b> · 탑승 위치는 운전자 안내(단체채팅)</span></label></div>'
        + '<div class="edu-total-box">'
        + '<ul class="edu-total-list">'
        + '<li><span>입장료</span><strong>' + eduMoney(totals.entry) + '</strong></li>'
        + '<li><span>장비 대여</span><strong>' + eduMoney(totals.rental) + '</strong></li>'
        + '<li><span>카풀</span><strong>' + eduMoney(totals.carpool) + '</strong></li>'
        + '<li class="is-total"><span>총 예상 금액</span><strong>' + eduMoney(totals.total) + '</strong></li>'
        + '</ul></div>'
      : '';

    var warnBox = info.fee
      ? (isPractice
        ? '<div class="edu-warn-box"><strong>입장료는 3일 전부터 환불이 불가합니다.</strong>'
          + '<p>3일 전부터는 입장료를 돌려받을 수 없습니다. 자율연습은 정규 회차와 별개로 신청됩니다.</p></div>'
        : '<div class="edu-warn-box"><strong>입장료는 수업 3일 전부터 환불이 불가합니다.</strong>'
          + '<p>3일 전부터는 입장료를 돌려받을 수 없고, 취소하면 수업 1회가 차감됩니다.</p></div>')
      : '';

    var lessonDisplay = isTheory
      ? (edu.form.theoryDate ? '이론 · ' + longDate(edu.form.theoryDate) + ' 시작' : '이론 · 날짜 미지정')
      : (pool + ' · ' + longDate(dateKeyValue) + ' ' + slot);

    var html = '<div class="edu-sheet">'
      + '<ul class="edu-sheet-rows">'
      + '<li><span>' + (isPractice ? '자율연습' : '수업') + '</span><strong>' + esc(lessonDisplay) + '</strong></li>'
      + '<li><span>과정</span><strong>' + esc((eduPreviewCourse() || edu.course || {}).level || "") + '</strong></li>'
      + feeRows
      + '</ul>'
      + optionsBox
      + warnBox
      + depositBox
      + '<label class="edu-agree"><input type="checkbox" id="eduAgreeRefund" checked>'
      + '<span>위 내용을 확인했고 신청에 동의합니다.</span></label>'
      + '<p class="acc-err" id="eduApplyErr" hidden></p>'
      + '<div class="edu-sheet-actions">'
      + '<button type="button" class="btn-ghost" id="eduApplyCancel">취소</button>'
      + '<button type="button" class="btn-primary" id="eduApplyConfirm">신청 접수</button>'
      + '</div></div>';

    openSheet(isPractice ? "자율연습 신청 확인" : "수업 신청 확인", html);
    var errEl = $("#eduApplyErr");
    function showErr(m) { if (errEl) { errEl.hidden = !m; errEl.textContent = m || ""; } }

    var cancelBtn = $("#eduApplyCancel");
    if (cancelBtn) cancelBtn.addEventListener("click", closeSheet);

    var sheetCarpool = $("#eduSheetCarpool");
    if (sheetCarpool) {
      sheetCarpool.addEventListener("change", function () {
        edu.form.carpool = sheetCarpool.checked;
        var box = $(".edu-sheet .edu-total-box");
        if (box) box.innerHTML = eduTotalsHtml(pool, dateKeyValue);
        var depTotal = $("#eduDepositTotal");
        if (depTotal) depTotal.textContent = eduMoney(eduTotals(pool, dateKeyValue).total);
      });
    }

    var okBtn = $("#eduApplyConfirm");
    if (okBtn) {
      okBtn.addEventListener("click", async function () {
        var agreed = $("#eduAgreeRefund");
        if (agreed && !agreed.checked) { showErr("환불 규정을 확인하고 동의해 주세요."); return; }
        if (eduPreviewOn()) { showErr("교육생 화면 미리보기 중이라 실제로 신청되지는 않아요."); return; }
        if (!eduNeedSb()) { showErr("클라우드에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."); return; }
        showErr("");
        okBtn.disabled = true;
        okBtn.textContent = "접수 중…";
        try {
          var carpoolOn = sheetCarpool ? sheetCarpool.checked : !!edu.form.carpool;
          edu.form.carpool = carpoolOn;
          var items = eduRentalSelected(pool).map(function (it) {
            return { key: it.key, label: it.label, price: it.price || 0 };
          });
          var rentalSum = items.reduce(function (sum, it) { return sum + it.price; }, 0);
          var entryFee = eduFeeInfo(pool, dateKeyValue).amount || 0;
          var carpoolFee = carpoolOn ? 10000 : 0;
          var totalFee = entryFee + rentalSum + carpoolFee;
          var res = await sb.rpc("submit_course_request", {
            p_pool: pool,
            p_date: dateKeyValue,
            p_slot: slot,
            p_fee_text: info.fee ? fee.text : "이론 교육 (입장료 없음)",
            p_rental_items: items,
            p_rental_note: items.length ? (edu.form.rentalNote || "") : "",
            p_carpool_needed: carpoolOn,
            p_entry_fee: entryFee,
            p_rental_fee: rentalSum,
            p_carpool_fee: carpoolFee,
            p_total_fee: totalFee,
            p_request_kind: kind
          });
          if (res.error) throw res.error;
          closeSheet();
          edu.form.slot = "";
          edu.form.rentalItems = {};
          edu.form.carpool = false;
          edu.form.rentalNote = "";
          edu.form.poolAuto = true;
          await eduLoad(true);
          toast(isPractice ? "자율연습 신청을 접수했어요. 강사 확인 뒤 확정됩니다."
            : "수업 신청을 접수했어요. 강사 확인 뒤 확정됩니다.");
        } catch (err) {
          showErr(eduErrorText(err));
          okBtn.disabled = false;
          okBtn.textContent = "신청 접수";
        }
      });
    }
  }

  function eduErrorText(err) {
    var msg = errText(err);
    var low = msg.toLowerCase();
    if (low.indexOf("duplicate key") >= 0) return "이미 등록된 이메일이에요.";
    if (low.indexOf("row-level security") >= 0) return "권한이 없어요. 로그인 상태를 확인해 주세요.";
    if (low.indexOf("failed to fetch") >= 0 || low.indexOf("network") >= 0) return "인터넷 연결을 확인해 주세요.";
    return msg || "처리하지 못했어요.";
  }

  async function eduCreateCourse() {
    if (eduPreviewBlock()) return;
    var nameEl = $("#eduOnboardName");
    var name = nameEl ? nameEl.value.trim() : "";
    var picked = document.querySelector('input[name="eduOnboardLevel"]:checked');
    var level = picked ? picked.value : "AIDA2";
    if (!name) { toast("이름을 입력해 주세요."); return; }
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    try {
      var res = await sb.rpc("set_my_course", { p_name: name, p_level: level, p_force_level: false });
      if (res.error) throw res.error;
      await eduLoad(true);
      toast(level + " 과정을 시작했어요.");
    } catch (err) {
      toast(eduErrorText(err));
    }
  }

  function eduChangeLevel() {
    if (eduPreviewBlock()) return;
    if (!edu.course) return;
    var current = edu.course.level || "AIDA2";
    var next = current === "AIDA2" ? "AIDA3" : current === "AIDA3" ? "AIDA4" : "AIDA2";
    if (!window.confirm("과정을 " + next + "(으)로 바꿀까요?\n\n성취표 항목이 " + next + " 기준으로 바뀝니다. 강사에게도 함께 보입니다.")) return;
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    sb.rpc("set_my_course", {
      p_name: edu.course.student_name || "",
      p_level: next,
      p_force_level: true
    }).then(function (res) {
      if (res.error) throw res.error;
      return eduLoad(true);
    }).then(function () {
      toast("과정을 " + next + "(으)로 바꿨어요.");
    }).catch(function (err) {
      toast(eduErrorText(err));
    });
  }

  // 강사 — 교육생 추가
  async function eduAddStudent() {
    var emailEl = $("#eduAddEmail");
    var nameEl = $("#eduAddName");
    var levelEl = $("#eduAddLevel");
    var email = emailEl ? emailEl.value.trim() : "";
    var name = nameEl ? nameEl.value.trim() : "";
    var level = levelEl ? levelEl.value : "AIDA2";
    if (!email) { toast("이메일을 입력해 주세요."); return; }
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    try {
      var res = await sb.rpc("admin_upsert_student_course", {
        p_id: null, p_email: email, p_name: name, p_level: level, p_notes: ""
      });
      if (res.error) throw res.error;
      edu.addOpen = false;
      if (res.data) edu.studentId = res.data;
      await eduLoad(true);
      toast("교육생을 추가했어요.");
    } catch (err) {
      toast(eduErrorText(err));
    }
  }

  // 강사 — 성취표 저장
  // 체크된 항목은 true 로, 그 항목의 날짜는 `_check_dates` 전용 키에 담는다 (v1.7.3)
  function eduGatherProgress() {
    var s = eduSelectedStudent();
    var prevDates = eduCheckDates(s && s.checklist);
    var prevChecked = (s && s.checklist) || {};
    var pickDate = eduCheckDateValue();
    var checklist = {};
    var dates = {};
    $$('#eduChecklist input[type="checkbox"]').forEach(function (cb) {
      if (!cb.checked) return;
      var id = cb.getAttribute("data-edu-check");
      checklist[id] = true;
      // 이번에 직접 누른 항목이거나, 예전에 날짜와 함께 저장된 날짜가 있으면 그 날짜를 쓴다.
      // 예전에 체크만 돼 있던 항목은 날짜를 모르므로 비워 둔다(오늘을 소급해 넣지 않음).
      var wasChecked = !!prevChecked[id] && !Object.prototype.hasOwnProperty.call(edu.touched, id);
      var d = prevDates[id] || (wasChecked ? "" : pickDate);
      if (d) dates[id] = d;
    });
    if (Object.keys(dates).length) checklist[EDU_DATES_KEY] = dates;
    // 수영장 수업 회차는 checklist 전용 키에 따로 보관해 함께 저장한다.
    var poolView = eduPoolView(s);
    var sessions = poolView.sessions.slice();
    if (sessions.length) checklist[EDU_POOL_KEY] = sessions;
    // 회차별 완료 날짜 — 화면에 열려 있는 날짜칸 값을 먼저 쓰고, 없으면 저장된 값을 쓴다 (v1.7.5)
    var poolDates = {};
    $$('#eduPoolBar [data-edu-pooldate]').forEach(function (inp) {
      var n = parseInt(inp.getAttribute("data-edu-pooldate"), 10);
      if (!(n >= 1) || sessions.indexOf(n) < 0) return;
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(inp.value || ""))) poolDates[n] = inp.value;
    });
    sessions.forEach(function (n) { if (!poolDates[n] && poolView.dates[n]) poolDates[n] = poolView.dates[n]; });
    if (Object.keys(poolDates).length) checklist[EDU_POOL_DATES_KEY] = poolDates;
    // 회차별 완료 날짜 — 화면에 열려 있는 날짜칸 값을 먼저 쓰고, 없으면 저장된 값을 쓴다 (v1.7.5)
    var savedPoolDates = eduPoolDates(s && s.checklist);
    var poolDates = {};
    $$('#eduPoolBar [data-edu-pooldate]').forEach(function (inp) {
      var n = parseInt(inp.getAttribute("data-edu-pooldate"), 10);
      if (!(n >= 1) || sessions.indexOf(n) < 0) return;
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(inp.value || ""))) poolDates[n] = inp.value;
    });
    sessions.forEach(function (n) { if (!poolDates[n] && savedPoolDates[n]) poolDates[n] = savedPoolDates[n]; });
    if (Object.keys(poolDates).length) checklist[EDU_POOL_DATES_KEY] = poolDates;
    // 기록 수치(STA·DYN·수심·점수) — 화면에 열린 칸의 값을 모으고, 닫힌 항목은 저장된 값을 유지한다
    var values = eduGatherItemValues(eduItemValues(prevChecked));
    if (Object.keys(values).length) checklist[EDU_VALUES_KEY] = values;
    var theory = $("#eduTheoryDone");
    var theoryAt = $("#eduTheoryAt");
    var iso = null;
    var raw = theoryAt && theoryAt.value ? theoryAt.value : "";
    if (raw) {
      var d = new Date(raw + "T00:00:00");
      if (!isNaN(d.getTime())) iso = d.toISOString();
    }
    return {
      checklist: checklist,
      theoryDone: !!(theory && theory.checked),
      theoryAt: iso
    };
  }

  function eduUpdateProgressBar() {
    var s = eduSelectedStudent();
    if (!s) return;
    var plan = eduPlan(s.level || "AIDA2");
    var state = eduGatherProgress();
    var total = 0, done = 0;
    plan.groups.forEach(function (g) {
      g.items.forEach(function (it) { total += 1; if (state.checklist[it.id]) done += 1; });
    });
    var pct = total ? Math.round((done / total) * 100) : 0;
    var bar = $(".edu-editor .edu-progress i");
    var txt = $("#eduProgressText");
    if (bar) bar.style.width = pct + "%";
    if (txt) txt.textContent = pct + "% · " + done + "/" + total;
    $$(".edu-editor .edu-group").forEach(function (group) {
      var boxes = $$('input[type="checkbox"]', group);
      var checked = boxes.filter(function (b) { return b.checked; }).length;
      var count = $(".edu-group-count", group);
      if (count) count.textContent = checked + "/" + boxes.length;
    });
    eduPaintCertBar();
  }

  // 자동 저장은 하지 않는다 — 저장 버튼을 눌렀을 때만 DB에 쓴다 (v1.7.4, 사용자 지시)
  // 체크·수치·이론을 바꾸면 '미저장 변경' 표시만 해 둔다.
  function eduMarkDirty() {
    if (eduPreviewOn()) return;
    edu.dirty = true;
    eduPaintSaveState();
    eduPaintCertBar();
  }

  function eduSaveStateText() {
    if (edu.saving) return "저장 중…";
    if (edu.dirty) return "미저장 변경 · 저장 버튼을 눌러 주세요";
    var base = edu.saveState || "";
    if (edu.eosState) return (base ? base + " · " : "") + edu.eosState;
    return base;
  }

  function eduPaintSaveState() {
    var stateEl = $("#eduSaveState");
    if (stateEl) {
      stateEl.textContent = eduSaveStateText();
      stateEl.title = edu.eosDetail || "";
      stateEl.classList.toggle("is-dirty", !!edu.dirty && !edu.saving);
    }
    eduSaveBtnState(edu.saving ? "saving" : "idle");
  }

  // 저장 버튼 표시 — 저장 중… / ✓ 저장됨 / 저장 (v1.7.3)
  function eduSaveBtnState(mode) {
    $$('[data-edu-act="save-progress"]').forEach(function (btn) {
      btn.classList.toggle("is-saving", mode === "saving");
      btn.classList.toggle("is-saved", mode === "saved");
      btn.disabled = mode === "saving";
      btn.setAttribute("aria-busy", mode === "saving" ? "true" : "false");
      btn.textContent = mode === "saving" ? "저장 중…" : (mode === "saved" ? "✓ 저장됨" : (edu.dirty ? "저장하기" : "저장"));
      btn.classList.toggle("is-dirty", mode === "idle" && !!edu.dirty);
    });
  }

  // 저장 후 화면의 날짜 배지를 제자리에서 다시 그린다 (목록을 다시 그리지 않음)
  function eduPaintCheckDates(checklist) {
    var host = $("#eduChecklist");
    if (!host) return;
    var dates = eduCheckDates(checklist);
    $$('input[data-edu-check]', host).forEach(function (cb) {
      var row = cb.closest(".edu-item");
      if (!row) return;
      var id = cb.getAttribute("data-edu-check");
      var badge = $(".edu-date-badge", row);
      var text = cb.checked ? eduCheckDateShort(dates[id]) : "";
      if (!text) { if (badge) badge.parentNode.removeChild(badge); return; }
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "edu-date-badge";
        row.appendChild(badge);
      }
      badge.textContent = text;
      badge.title = dates[id];
    });
  }

  // 저장 후 화면의 기록 수치 입력칸을 저장된 형식으로 다시 맞춘다 ("2:5" → "2:05")
  function eduPaintItemValues(checklist) {
    var values = eduItemValues(checklist);
    $$('#eduChecklist [data-edu-valrow]').forEach(function (row) {
      var id = row.getAttribute("data-edu-valrow");
      var type = eduItemValueType(id);
      if (!type) return;
      var raw = values[id] || "";
      if (type === "time") {
        var t = eduValueTime(raw);
        var mEl = row.querySelector('[data-part="m"]');
        var sEl = row.querySelector('[data-part="s"]');
        if (mEl) mEl.value = t ? String(t.m) : "";
        if (sEl) sEl.value = t ? pad2(t.s) : "";
        return;
      }
      var el = row.querySelector('[data-part="n"]');
      if (!el) return;
      if (type === "score") {
        var n = parseInt(String(raw).split("/")[0].replace(/[^\d]/g, ""), 10);
        el.value = isNaN(n) ? "" : String(n);
        return;
      }
      var d = parseFloat(String(raw).replace(/[^\d.]/g, ""));
      el.value = isNaN(d) ? "" : eduNumText(d);
    });
  }

  // 방금 날짜가 기록된 항목을 잠깐 반짝여 "제대로 저장됐다"를 한눈에 보이게 한다
  function eduFlashDates(ids) {
    var host = $("#eduChecklist");
    if (!host) return;
    var list = (ids || []).filter(function (id) { return !!id; });
    if (!list.length) {
      var card = host.closest(".edu-card");
      if (!card) return;
      card.classList.remove("is-saved-flash");
      void card.offsetWidth;
      card.classList.add("is-saved-flash");
      setTimeout(function () { card.classList.remove("is-saved-flash"); }, 1500);
      return;
    }
    list.forEach(function (id) {
      var cb = host.querySelector('input[data-edu-check="' + String(id).replace(/"/g, "") + '"]');
      var row = cb && cb.closest(".edu-item");
      if (!row) return;
      row.classList.remove("is-saved-flash");
      void row.offsetWidth;
      row.classList.add("is-saved-flash");
      setTimeout(function () { row.classList.remove("is-saved-flash"); }, 1600);
    });
  }

  async function eduSaveProgress(opts) {
    var manual = !!(opts && opts.manual);
    clearTimeout(edu.saveTimer);
    edu.saveTimer = null;
    // 저장 중에 들어온 요청은 한 번만 이어서 처리한다
    if (edu.saving) {
      edu.saveQueued = true;
      edu.saveQueuedManual = edu.saveQueuedManual || manual;
      return;
    }
    var s = eduSelectedStudent();
    if (!s || !eduNeedSb()) {
      if (manual) { eduSaveBtnState("idle"); toast("클라우드에 연결하지 못했어요."); }
      return;
    }
    var beforeDates = eduCheckDates(s.checklist);
    var state = eduGatherProgress();
    var afterDates = eduCheckDates(state.checklist);
    // 이번 저장으로 처음 날짜가 기록된(또는 날짜가 바뀐) 항목
    var fresh = Object.keys(afterDates).filter(function (id) { return afterDates[id] !== beforeDates[id]; });
    fresh.forEach(function (id) { edu.pendingFlash[id] = true; });
    edu.saving = true;
    var stateEl = $("#eduSaveState");
    if (manual) {
      eduSaveBtnState("saving");
      if (stateEl) stateEl.textContent = "저장 중…";
    }
    try {
      var res = await sb.rpc("admin_save_student_progress", {
        p_id: s.id,
        p_theory_done: state.theoryDone,
        p_theory_at: state.theoryAt,
        p_checklist: state.checklist
      });
      if (res.error) throw res.error;
      s.checklist = state.checklist;
      s.theory_done = state.theoryDone;
      s.theory_at = state.theoryAt;
      edu.poolDraft = null;
      edu.touched = {};
      edu.dirty = false;
      edu.saveState = "저장됨 · " + eduNowClock();
      edu.eosState = "";
      edu.eosDetail = "";
      if (stateEl) stateEl.textContent = edu.saveState;
      if (stateEl) stateEl.classList.remove("is-dirty");
      eduPaintCheckDates(state.checklist);
      eduPaintItemValues(state.checklist);
      eduPaintPoolBar(s, true);
      eduPaintStudentChip(s);
      eduPaintCertBar();
      // 방금 저장한 상태를 그린 상태로 기억해 두어, 폴링이 같은 데이터로 다시 그리지 않게 한다
      edu.lastRenderSig = eduDataSig();
      // AIDA EOS 에도 같은 내용을 반영한다 (강사 모드 · 관리자 계정)
      //   ⚠ 여기서 `state` 는 eduGatherProgress() 결과라 state.isAdmin 이 없다 — 강사 모드는 isAdminView() 로 본다
      if (isAdminView()) eduSyncEos(s);
      if (manual) {
        eduSaveBtnState("saved");
        clearTimeout(edu.savedTimer);
        edu.savedTimer = setTimeout(function () { eduSaveBtnState("idle"); }, 1800);
        toast("성취표를 저장했어요.");
        eduFlashDates(Object.keys(edu.pendingFlash));
        edu.pendingFlash = {};
      }
    } catch (err) {
      if (stateEl) stateEl.textContent = "저장 실패 · " + eduErrorText(err);
      eduSaveBtnState("idle");
      toast("성취표를 저장하지 못했어요: " + eduErrorText(err));
    } finally {
      edu.saving = false;
      if (edu.saveQueued) {
        var again = edu.saveQueuedManual;
        edu.saveQueued = false;
        edu.saveQueuedManual = false;
        if (again) eduSaveProgress({ manual: true });
        else eduMarkDirty();
      }
    }
  }

  function eduNowClock() {
    var d = new Date();
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  // ---------- 자격증 발급 · PayPal 결제창 (v1.8.2) ----------
  //   강사가 과정성취표를 모두 채운 교육생의 버튼을 누르면, 서버(eos-sync · action:"certify")가
  //   AIDA EOS 에 자격증 발급을 신청하고 **로그인 없이 열리는 EOS 공식 PayPal 결제창 주소**를 돌려준다.
  //   결제는 절대 앱이 하지 않는다 — 열린 PayPal 창에서 강사가 직접 결제한다.
  var EDU_CERT_FEE = { AIDA1: 10, AIDA2: 20, AIDA3: 20, AIDA4: 20 };

  function eduCertFee(level) {
    return EDU_CERT_FEE[String(level || "AIDA2").toUpperCase()] || 20;
  }

  // 성취표의 '선택 사항' 항목(랜야드 빠른 제거·VW)은 발급 조건에서 빼고 센다.
  function eduCertOptional(it) {
    return /선택\s*사항/.test(String((it && it.name) || ""));
  }

  // 발급 조건에서 남은 항목 — 화면에 열려 있는 체크 상태를 먼저 보고, 없으면 저장값을 본다.
  //   화면 HTML 을 만드는 중(eduCertBarHtml)에는 아직 앞 교육생의 체크박스가 남아 있으므로 savedOnly 로 저장값만 본다.
  function eduCertMissing(s, savedOnly) {
    if (!s) return [];
    var plan = eduPlan(s.level || "AIDA2");
    var checklist = s.checklist || {};
    var host = $("#eduChecklist");
    var editor = $(".edu-editor");
    var sameStudent = !!(editor && String(editor.getAttribute("data-student-id") || "") === String(s.id));
    var live = !savedOnly && sameStudent && !!(host && host.querySelector('input[data-edu-check]'));
    var boxes = {};
    if (live) {
      $$('input[data-edu-check]', host).forEach(function (cb) {
        boxes[cb.getAttribute("data-edu-check")] = !!cb.checked;
      });
    }
    var missing = [];
    plan.groups.forEach(function (g) {
      g.items.forEach(function (it) {
        if (eduCertOptional(it)) return;
        var on = live ? !!boxes[it.id] : !!checklist[it.id];
        if (!on) missing.push(it.name);
      });
    });
    var th = live ? $("#eduTheoryDone") : null;
    var theory = th ? !!th.checked : !!s.theory_done;
    if (!theory) missing.push("이론교육");
    return missing;
  }

  function eduCertNoteText(missing) {
    if (!missing.length) return "성취표가 모두 완료됐어요. EOS에 발급을 신청하고 PayPal 결제창을 열 수 있어요.";
    return "남은 항목 " + missing.length + "개 — " + missing.slice(0, 3).join(", ") + (missing.length > 3 ? " 외" : "");
  }

  function eduCertBarHtml(s) {
    var level = s.level || "AIDA2";
    var missing = eduCertMissing(s, true);
    return '<div class="edu-cert-bar' + (missing.length ? '' : ' is-ready') + '" id="eduCertBar">'
      + '<div class="edu-cert-head"><span class="edu-cert-tag">자격증 발급</span>'
      + '<em>' + esc(level) + ' · ' + eduCertFee(level) + ' €</em></div>'
      + '<p class="edu-cert-note" id="eduCertNote">' + esc(eduCertNoteText(missing)) + '</p>'
      + '<button type="button" class="btn-primary btn-small edu-cert-btn" data-edu-act="certify"'
      + (missing.length || edu.certBusy ? ' disabled' : '') + '>'
      + (edu.certBusy ? 'EOS에 신청 중…' : '자격증 발급 · PayPal 결제') + '</button>'
      + '<div class="edu-cert-panel" id="eduCertPanel" hidden></div>'
      + '</div>';
  }

  function eduPaintCertBar() {
    var bar = $("#eduCertBar");
    var s = eduSelectedStudent();
    if (!bar || !s) return;
    var missing = eduCertMissing(s);
    bar.classList.toggle("is-ready", !missing.length);
    var note = $("#eduCertNote");
    if (note) note.textContent = eduCertNoteText(missing);
    var btn = bar.querySelector('[data-edu-act="certify"]');
    if (btn) {
      btn.disabled = !!missing.length || !!edu.certBusy;
      btn.textContent = edu.certBusy ? "EOS에 신청 중…" : "자격증 발급 · PayPal 결제";
    }
  }

  function eduCertPanelEl() { return $("#eduCertPanel"); }

  function eduCertPanelMessage(msg) {
    var el = eduCertPanelEl();
    if (!el) return;
    el.hidden = false;
    el.className = "edu-cert-panel is-busy";
    el.removeAttribute("data-pay-url");
    el.innerHTML = '<p class="edu-cert-msg">' + esc(msg) + '</p>';
  }

  function eduCertPanelError(data) {
    var el = eduCertPanelEl();
    if (!el) return;
    el.hidden = false;
    el.className = "edu-cert-panel is-error";
    el.removeAttribute("data-pay-url");
    var msg = (data && data.message) || "자격증 발급 신청에 실패했어요.";
    var extra = "";
    if (data && data.unmet && data.unmet.length) extra = "EOS 요구항목: " + data.unmet.join(", ");
    el.innerHTML = '<p class="edu-cert-msg"><b>' + esc(msg) + '</b></p>'
      + (extra ? '<p class="edu-cert-warn">' + esc(extra) + '</p>' : '');
  }

  function eduCertPanelResult(data, opened) {
    var el = eduCertPanelEl();
    if (!el) return;
    el.hidden = false;
    el.className = "edu-cert-panel is-ok";
    var amount = data.amount_text || (eduCertFee((eduSelectedStudent() || {}).level) + " €");
    var head = data.already_pending ? "이미 결제 대기 중인 발급 건이 있어요" : "EOS에 자격증 발급을 신청했어요";
    var html = '<p class="edu-cert-msg"><b>' + esc(head) + '</b></p>'
      + '<div class="edu-cert-sum"><span>금액</span><b>' + esc(amount) + '</b>'
      + (data.invoice_id ? '<span>인보이스</span><b>' + esc(String(data.invoice_id)) + '</b>' : '')
      + '</div>';
    if (data.payment_url) {
      el.setAttribute("data-pay-url", data.payment_url);
      html += '<div class="edu-cert-acts">'
        + '<a class="btn-primary btn-small edu-cert-open" href="' + esc(data.payment_url) + '" target="_blank" rel="noopener">PayPal 결제창 열기</a>'
        + '<button type="button" class="btn-ghost btn-small" data-edu-act="cert-copy">링크 복사</button>'
        + '</div>'
        + '<p class="edu-cert-warn">' + (opened ? "결제창이 새 창으로 열렸어요. " : "") + '결제는 열린 PayPal 창에서 직접 해 주세요. 앱은 결제하지 않아요.</p>';
    } else {
      el.removeAttribute("data-pay-url");
      html += '<p class="edu-cert-warn">결제창 주소를 받지 못했어요. AIDA EOS 결제 페이지에서 이 인보이스를 확인해 주세요.</p>';
    }
    el.innerHTML = html;
  }

  function eduCertCopyFallback(url) {
    try {
      var ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      toast(ok ? "결제 링크를 복사했어요." : "복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.");
    } catch (e) {
      toast("복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.");
    }
  }

  function eduCertCopyLink() {
    var el = eduCertPanelEl();
    var url = el ? el.getAttribute("data-pay-url") || "" : "";
    if (!url) { toast("복사할 결제 링크가 없어요."); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        toast("결제 링크를 복사했어요.");
      }, function () { eduCertCopyFallback(url); });
    } else {
      eduCertCopyFallback(url);
    }
  }

  async function eduCertify() {
    var s = eduSelectedStudent();
    if (!s || eduPreviewOn() || edu.certBusy) return;
    var missing = eduCertMissing(s);
    if (missing.length) {
      toast("아직 남은 항목이 있어요: " + missing.slice(0, 3).join(", ") + (missing.length > 3 ? " 외" : ""));
      return;
    }
    if (!isAdminView()) { toast("강사 계정으로 로그인해야 발급할 수 있어요."); return; }
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    var who = eduStudentLabel(s) || s.email;
    var ok = window.confirm(
      "이 교육생(" + who + ")의 " + (s.level || "AIDA2") + " 자격증 발급을 EOS에 신청하고 PayPal 결제창을 열까요?\n\n"
      + "결제 금액 " + eduCertFee(s.level) + " € · 결제는 열린 PayPal 창에서 직접 진행합니다. 앱은 결제하지 않아요."
    );
    if (!ok) return;

    // 아직 저장하지 않은 변경이 있으면 먼저 저장한다 (EOS 성취표 동기화까지)
    if (edu.dirty) {
      await eduSaveProgress({ manual: true });
      if (edu.dirty) { toast("저장이 끝나지 않아 발급 신청을 멈췄어요."); return; }
    }

    edu.certBusy = true;
    eduPaintCertBar();
    eduCertPanelMessage("EOS에 자격증 발급을 신청하는 중…");
    // iOS Safari·PWA 는 비동기 처리 뒤 window.open 을 막는다 — 누른 순간 빈 창을 먼저 열어 둔다
    var win = null;
    try { win = window.open("", "_blank"); } catch (e) { win = null; }

    // 저장이 만든 EOS 동기화가 아직 돌고 있으면 끝날 때까지 (최대 20초) 기다린다
    var waitFrom = Date.now();
    while (edu.eosBusy && Date.now() - waitFrom < 20000) {
      await new Promise(function (r) { setTimeout(r, 300); });
    }

    var data = null;
    try {
      var sess = await sb.auth.getSession();
      var token = sess && sess.data && sess.data.session ? sess.data.session.access_token : "";
      if (!token) throw new Error("세션이 없어요");
      var res = await fetch(eosSyncUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: CFG.SUPABASE_ANON_KEY,
          Authorization: "Bearer " + token
        },
        body: JSON.stringify({
          action: "certify",
          student_id: s.id,
          student_name: s.student_name || "",
          email: s.email || "",
          level: s.level || "AIDA2"
        })
      });
      try { data = await res.json(); } catch (e2) { data = null; }
      if (!data) data = { ok: false, code: "error", message: "EOS 서버가 응답하지 않았어요." };
    } catch (err) {
      data = { ok: false, code: "error", message: eduErrorText(err) };
    } finally {
      edu.certBusy = false;
      eduPaintCertBar();
    }

    if (!data || !data.ok) {
      if (win) { try { win.close(); } catch (e) {} }
      eduCertPanelError(data);
      toast((data && data.message) || "자격증 발급 신청에 실패했어요.");
      return;
    }
    if (win && data.payment_url) {
      try { win.location.href = data.payment_url; } catch (e) { /* 막히면 아래 버튼으로 */ }
    } else if (win) {
      try { win.close(); } catch (e) { /* ignore */ }
    }
    eduCertPanelResult(data, !!(win && data.payment_url));
  }

  // ---------- AIDA EOS 실시간 반영 (v1.8.0) ----------
  //   강사가 성취표를 저장하면 서버(Edge Function `eos-sync`)가 같은 내용을
  //   AIDA EOS Classbook 에도 반영한다. 체크박스를 연달아 눌러 저장이 여러 번
  //   일어나도 EOS 로그인 요청이 겹치지 않도록 한 번에 하나씩(직렬) 보낸다.
  function eosSyncUrl() {
    return String(CFG.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1/eos-sync";
  }

  function eduEosShort(r) {
    if (!r) return "EOS 확인 실패";
    var code = String(r.code || "");
    if (code === "synced") return "EOS 반영";
    if (code === "already") return "EOS 그대로";
    if (code === "no_course") return "EOS 코스 없음";
    if (code === "eos_locked") return "EOS 로그인 잠김";
    if (code === "eos_login_failed") return "EOS 로그인 실패";
    if (code === "forbidden" || code === "unauthorized") return "EOS 권한 없음";
    if (code === "save_failed") return "EOS 저장 실패";
    return "EOS 실패";
  }

  function eduEosDetail(r) {
    if (!r) return "";
    var out = [];
    if (r.course_title) out.push("EOS 코스: " + r.course_title);
    if (r.synced && r.synced.length) {
      out.push("반영한 항목: " + r.synced.map(function (x) { return x.requirement; }).join(", "));
    }
    if (r.subreqs_saved) out.push("세부항목 " + r.subreqs_saved + "개 체크");
    if (r.values_saved && r.values_saved.length) out.push("수치: " + r.values_saved.join(", "));
    if (r.message) out.push(String(r.message));
    if (r.missing && r.missing.length) out.push("반영 못 함: " + r.missing.slice(0, 3).join(" / "));
    if (r.skipped && r.skipped.length) {
      out.push("넘어간 항목: " + r.skipped.slice(0, 3).map(function (x) { return x.requirement + "(" + x.reason + ")"; }).join(" / "));
    }
    return out.join("\n");
  }

  function eduEosPaint(r, fallback) {
    edu.eosState = r ? eduEosShort(r) : (fallback || "");
    edu.eosDetail = r ? eduEosDetail(r) : "";
    var el = $("#eduSaveState");
    if (el) {
      el.textContent = eduSaveStateText();
      el.title = edu.eosDetail || "";
    }
  }

  async function eduSyncEos(s) {
    if (!s || !sb || !isAdminView()) return null;
    if (!CFG.SUPABASE_URL) return null;
    // 한 번에 하나만 — 진행 중에 들어오면 마지막 한 번만 이어서 처리
    if (edu.eosBusy) { edu.eosQueued = true; return null; }
    edu.eosBusy = true;
    eduEosPaint(null, "EOS 반영 중…");
    var result = null;
    try {
      var sess = await sb.auth.getSession();
      var token = sess && sess.data && sess.data.session ? sess.data.session.access_token : "";
      if (!token) throw new Error("세션이 없어요");
      var res = await fetch(eosSyncUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: CFG.SUPABASE_ANON_KEY,
          Authorization: "Bearer " + token
        },
        body: JSON.stringify({
          student_id: s.id,
          student_name: s.student_name || "",
          email: s.email || "",
          level: s.level || "AIDA2",
          checklist: s.checklist || {},
          theory_done: !!s.theory_done
        })
      });
      var data = null;
      try { data = await res.json(); } catch (err) { data = null; }
      if (!data) data = { ok: false, code: "error", message: "EOS 서버가 응답하지 않았어요." };
      if (!data.ok && !data.code) data.code = "error";
      result = data;
      // 오래된 학생 화면에 결과를 덮지 않는다
      if (eduSelectedStudent() && eduSelectedStudent().id === s.id) eduEosPaint(data);
    } catch (err) {
      result = { ok: false, code: "error", message: eduErrorText(err) };
      if (eduSelectedStudent() && eduSelectedStudent().id === s.id) eduEosPaint(result);
    } finally {
      edu.eosBusy = false;
      if (edu.eosQueued) {
        edu.eosQueued = false;
        var again = eduSelectedStudent();
        if (again) setTimeout(function () { eduSyncEos(again); }, 800);
      }
    }
    return result;
  }

  // ---------- EOS → 앱 불러오기 (v1.8.3) ----------
  //   EOS Classbook 에 이미 체크된 이론시험·요구항목·수치를 앱 성취표로 가져온다.
  //   EOS 는 읽기만 하고, 앱에만 체크돼 있던 항목은 지우지 않는다.
  function eduPullBtnHtml() {
    var busy = !!edu.pullBusy;
    return '<button type="button" class="link-btn edu-eos-pull' + (busy ? ' is-busy' : '') + '"'
      + ' data-edu-act="pull-eos"' + (busy ? ' disabled' : '') + '>'
      + esc(busy ? (edu.pullState || "EOS에서 불러오는 중…") : "EOS에서 불러오기") + '</button>';
  }

  function eduPaintPullBtn() {
    $$('[data-edu-act="pull-eos"]').forEach(function (btn) {
      btn.textContent = edu.pullBusy ? (edu.pullState || "EOS에서 불러오는 중…") : "EOS에서 불러오기";
      btn.disabled = !!edu.pullBusy;
      btn.classList.toggle("is-busy", !!edu.pullBusy);
    });
  }

  function eduPullMessage(result) {
    var updated = (result && result.updated) || 0;
    var changes = (result && result.changes) || [];
    var failed = (result && result.failed) || 0;
    if (!updated) return failed ? "EOS 불러오기 — 저장 실패 " + failed + "명" : "EOS에 앱보다 새로 통과한 항목이 없어요.";
    var first = changes[0];
    var tail = first && first.summary ? " · " + first.name + " " + first.summary : "";
    return "EOS에서 " + updated + "명 갱신" + tail + (changes.length > 1 ? " 외 " + (changes.length - 1) + "명" : "");
  }

  // 코스가 많으면 함수가 시간 예산에 맞춰 나눠 돌려준다 — done 이 될 때까지 이어서 부른다.
  async function eduPullEosAll(opts) {
    var auto = !!(opts && opts.auto);
    if (!sb || !isAdminView() || !CFG.SUPABASE_URL) return null;
    if (edu.pullBusy) return null;
    // 저장하지 않은 편집이 있으면 먼저 저장한다 (자동 실행은 편집 중이면 건너뛴다)
    if (edu.dirty) {
      if (auto) return null;
      await eduSaveProgress({ manual: true });
      if (edu.dirty) { toast("저장이 끝나지 않아 EOS 불러오기를 멈췄어요."); return null; }
    }
    edu.pullBusy = true;
    edu.pullSessionDone = true;
    edu.pullState = "EOS에서 불러오는 중…";
    eduPaintPullBtn();

    var updated = 0, failed = 0, changes = [], cursor = 0, total = 0, rounds = 0;
    try {
      var sess = await sb.auth.getSession();
      var token = sess && sess.data && sess.data.session ? sess.data.session.access_token : "";
      if (!token) throw new Error("세션이 없어요");
      while (rounds < 15) {
        rounds += 1;
        var res = await fetch(eosSyncUrl(), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: CFG.SUPABASE_ANON_KEY,
            Authorization: "Bearer " + token
          },
          body: JSON.stringify({ action: "pull_all", cursor: cursor, budget_ms: 80000 })
        });
        var data = null;
        try { data = await res.json(); } catch (e2) { data = null; }
        if (!data || !data.ok) throw new Error((data && data.message) || "EOS 불러오기에 실패했어요.");
        updated += Number(data.updated || 0);
        failed += Number(data.failed || 0);
        if (data.changes && data.changes.length) changes = changes.concat(data.changes);
        total = Number(data.total_courses || total);
        cursor = Number(data.cursor || cursor);
        if (data.done) break;
        edu.pullState = "EOS에서 불러오는 중… " + cursor + "/" + total;
        eduPaintPullBtn();
      }
      var result = { ok: true, updated: updated, failed: failed, changes: changes };
      await eduLoad(true);
      toast(eduPullMessage(result));
      return result;
    } catch (err) {
      toast("EOS 불러오기 실패: " + eduErrorText(err));
      return { ok: false, updated: updated, failed: failed, changes: changes, message: eduErrorText(err) };
    } finally {
      edu.pullBusy = false;
      edu.pullState = "";
      eduPaintPullBtn();
    }
  }

  // 강사 — 수영장 수업 회차 토글 (v1.7.5)
  //   · 사용자 지시(2026-12-07 02:29) "내가 저장 누를 때까지 맘대로 저장하지 마"에 맞춰
  //     회차 체크·날짜 수정도 화면에만 담아 두고, 성취표와 함께 `저장` 버튼으로 한 번에 저장한다.
  //   · 새로 체크하면 그 회차 날짜를 오늘(KST)로 넣고, 완료한 회차는 날짜를 직접 고칠 수 있다.
  function eduTogglePoolSession(n) {
    var s = eduSelectedStudent();
    if (!s) return;
    var total = eduPoolTotal(s.level || "AIDA2");
    if (!(n >= 1 && n <= total)) return;
    if (eduPreviewOn()) return;

    var view = eduPoolView(s);
    var next = view.sessions.slice();
    var dates = view.dates;
    var idx = next.indexOf(n);
    if (idx >= 0) {
      next.splice(idx, 1);
      delete dates[n];
    } else {
      next.push(n);
      if (!dates[n]) dates[n] = todayKey();
    }
    next.sort(function (a, b) { return a - b; });

    eduPoolDraftSet(s, next, dates);
    eduPaintPoolBar(s, true);
    eduPaintStudentChip(s);
    eduMarkDirty();
    var d = dates[n] || "";
    toast(idx >= 0
      ? n + "회차 체크를 풀었어요 · 저장을 눌러 반영"
      : n + "회차" + (d ? " " + eduCheckDateShort(d) : "") + " 표시 · 저장을 눌러 반영");
  }

  // 아직 저장하지 않은 회차·회차 날짜를 화면 상태(draft)에만 담아 둔다 — DB 저장은 저장 버튼에서
  function eduPoolDraftSet(s, sessions, dates) {
    if (!s) return;
    var list = (sessions || []).slice();
    list.sort(function (a, b) { return a - b; });
    var keep = {};
    list.forEach(function (n) {
      var v = dates && dates[n];
      if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) keep[n] = v;
    });
    edu.poolDraft = { student: s.id, sessions: list, dates: keep };
  }

  // 회차 날짜 입력 변경 — 저장 전까지는 메모리에만 담는다
  function eduSetPoolSessionDate(n, value) {
    var s = eduSelectedStudent();
    if (!s) return;
    var view = eduPoolView(s);
    if (view.sessions.indexOf(n) < 0) return;
    var v = String(value || "");
    // 날짜칸을 지우면 날짜도 지운다. 다만 입력 중간값(연도만 친 상태 등)은 건드리지 않는다 (v1.7.5)
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    var dates = view.dates;
    if (v) dates[n] = v;
    else delete dates[n];
    eduPoolDraftSet(s, view.sessions, dates);
    // 입력 중인 칸은 건드리지 않고, 칩의 날짜 배지만 다시 그린다
    var bar = $("#eduPoolBar");
    if (bar) {
      $$('.edu-pool-chip[data-n]', bar).forEach(function (btn) {
        if (parseInt(btn.getAttribute("data-n"), 10) !== n) return;
        var old = btn.querySelector('.edu-pool-date');
        if (old) old.parentNode.removeChild(old);
        var d = dates[n];
        if (!d) return;
        var em = document.createElement('em');
        em.className = 'edu-pool-date';
        em.textContent = eduCheckDateShort(d);
        btn.appendChild(em);
      });
    }
    eduMarkDirty();
  }

  async function eduSaveStudentMeta(fields) {
    var s = eduSelectedStudent();
    if (!s || !eduNeedSb()) return;
    try {
      var res = await sb.rpc("admin_upsert_student_course", {
        p_id: s.id,
        p_email: s.email,
        p_name: s.student_name || "",
        p_level: fields.level || s.level || "AIDA2",
        p_notes: fields.notes !== undefined ? fields.notes : (s.notes || "")
      });
      if (res.error) throw res.error;
      if (fields.level) s.level = fields.level;
      if (fields.notes !== undefined) s.notes = fields.notes;
    } catch (err) {
      toast(eduErrorText(err));
    }
  }

  // 강사 — 알림 처리
  async function eduNotiAction(act, id) {
    var n = (edu.notifications || []).filter(function (x) { return x.id === id; })[0];
    if (!n) return;
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    try {
      if (act === "noti-confirm" || act === "noti-reject") {
        if (!n.request_id) { toast("연결된 신청을 찾지 못했어요."); return; }
        var res = await sb.rpc("admin_set_request_status", {
          p_id: n.request_id,
          p_status: act === "noti-confirm" ? "confirmed" : "rejected"
        });
        if (res.error) throw res.error;
        await eduLoad(true);
        toast(act === "noti-confirm" ? "수업을 확정했어요." : "신청을 반려했어요.");
      } else if (act === "noti-read") {
        var res2 = await sb.rpc("admin_mark_notification_read", { p_id: id });
        if (res2.error) throw res2.error;
        n.is_read = true;
        await eduLoad(true);
      } else if (act === "noti-delete") {
        if (!window.confirm("이 알림을 알림함에서 지울까요?\n\n신청 내역과 제출 서류는 그대로 남습니다.")) return;
        var res3 = await sb.rpc("admin_delete_notification", { p_id: id });
        if (res3.error) throw res3.error;
        await eduLoad(true);
        toast("알림을 지웠어요.");
      }
    } catch (err) {
      toast(eduErrorText(err));
    }
  }

  // 강사 — 휴무일
  async function eduAddClosure() {
    var poolEl = $("#eduClosurePool");
    var dateEl = $("#eduClosureDate");
    var slotEl = $("#eduClosureSlot");
    var reasonEl = $("#eduClosureReason");
    var pool = poolEl ? poolEl.value : "잠실";
    var date = dateEl ? dateEl.value : "";
    var slot = slotEl ? slotEl.value : "";
    var reason = reasonEl ? reasonEl.value.trim() : "";
    if (!date) { toast("날짜를 골라 주세요."); return; }
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    try {
      var res = await sb.rpc("admin_add_pool_closure", {
        p_pool: pool, p_date: date, p_slot: slot || null, p_reason: reason
      });
      if (res.error) throw res.error;
      await eduLoad(true);
      toast(pool + " " + shortDate(date) + (slot ? " " + slot : " 종일") + "을 신청 불가로 등록했어요.");
    } catch (err) {
      toast(eduErrorText(err));
    }
  }

  async function eduDeleteClosure(id) {
    if (!window.confirm("이 휴무일을 해제할까요? 다시 신청할 수 있게 됩니다.")) return;
    if (!eduNeedSb()) { toast("클라우드에 연결하지 못했어요."); return; }
    try {
      var res = await sb.rpc("admin_delete_pool_closure", { p_id: id });
      if (res.error) throw res.error;
      await eduLoad(true);
      toast("휴무일을 해제했어요.");
    } catch (err) {
      toast(eduErrorText(err));
    }
  }

  // ---------- 이벤트 (위임) ----------
  function onEduBodyClick(ev) {
    var el = ev.target.closest("[data-edu-act]");
    if (!el || !$("#eduBody") || !$("#eduBody").contains(el)) return;
    var act = el.getAttribute("data-edu-act");
    if (act === "login") { openAccountSheet("signin"); return; }
    if (act === "reload") { edu.loaded = false; eduLoad(true); return; }
    if (act === "open-manual") { eduOpenManual(el.getAttribute("data-level"), el.getAttribute("data-kind")); return; }
    if (act === "open-doc") {
      var openType = el.getAttribute("data-type");
      var ownDoc = docOwn(openType);
      docOpenLoaded(openType, ownDoc || null, ownDoc ? "view" : "edit");
      return;
    }
    if (act === "admin-open-doc") {
      var adminDoc = docFindById(el.getAttribute("data-doc-id"));
      if (adminDoc) docOpenLoaded(adminDoc.doc_type, adminDoc, "view");
      else toast("서류를 찾지 못했어요. 새로고침해 주세요.");
      return;
    }
    if (act === "open-doc-noti") {
      var notiDoc = docFindById(el.getAttribute("data-id"));
      if (notiDoc) docOpenLoaded(notiDoc.doc_type, notiDoc, "view");
      else toast("서류를 찾지 못했어요. 새로고침해 주세요.");
      return;
    }
    if (act === "pick-student") {
      clearTimeout(edu.saveTimer);
      var pickId = el.getAttribute("data-id");
      if (pickId === edu.studentId) return;
      // 저장하지 않은 변경을 말없이 버리지 않는다
      if (edu.dirty && !window.confirm("저장하지 않은 변경이 있어요. 저장하지 않고 다른 교육생으로 넘어갈까요?")) return;
      edu.dirty = false;
      var wasAddOpen = edu.addOpen;
      edu.studentId = pickId;
      edu.addOpen = false;
      edu.checkDate = "";
      edu.poolDraft = null;
      edu.touched = {};
      edu.pendingFlash = {};
      edu.saveState = "";
      edu.eosState = "";
      edu.eosDetail = "";
      lsSet("sfd.eduStudent", pickId);
      // 목록을 통째로 다시 그리면 목록 스크롤이 맨 위로 튀므로, 선택 표시와 성취표만 바꾼다.
      if (wasAddOpen || !$("#eduEditorHost")) { renderEducation(); return; }
      eduPaintStudentSelection();
      eduPaintEditor();
      eduRevealActiveChip();
      return;
    }
    if (act === "toggle-add") {
      edu.addOpen = !edu.addOpen;
      renderEducation();
      return;
    }
    if (act === "toggle-docs") {
      edu.docsFold = !eduDocsOpen();
      renderEducation();
      return;
    }
    if (act === "add-student") { eduAddStudent(); return; }
    if (act === "pull-eos") { eduPullEosAll(); return; }
    if (act === "save-progress") { eduSaveProgress({ manual: true }); return; }
    if (act === "certify") { eduCertify(); return; }
    if (act === "cert-copy") { eduCertCopyLink(); return; }
    if (act === "pool-toggle") {
      eduTogglePoolSession(parseInt(el.getAttribute("data-n"), 10));
      return;
    }
    if (act === "noti-confirm" || act === "noti-reject" || act === "noti-read" || act === "noti-delete") {
      eduNotiAction(act, el.getAttribute("data-id"));
      return;
    }
    if (act === "add-closure") { eduAddClosure(); return; }
    if (act === "del-closure") { eduDeleteClosure(el.getAttribute("data-id")); return; }
    if (act === "create-course") { eduCreateCourse(); return; }
    if (act === "change-level") { eduChangeLevel(); return; }
    if (act === "pick-kind") { eduPickKind(el.getAttribute("data-kind")); return; }
    if (act === "pick-pool") { eduPickPool(el.getAttribute("data-pool")); return; }
    if (act === "pick-slot") { eduPickSlot(el.getAttribute("data-slot")); return; }
    if (act === "apply") { eduOpenApplySheet(); return; }
  }

  function onEduBodyChange(ev) {
    var t = ev.target;
    if (!t || !t.closest || !$("#eduBody") || !$("#eduBody").contains(t)) return;

    if (t.id === "eduTheoryReqDate") {
      edu.form.theoryDate = t.value || "";
      return;
    }
    if (t.id === "eduReqDate") {
      if (!eduValidDate(t.value)) {
        toast("날짜를 다시 골라 주세요.");
        t.value = eduValidDate(edu.form.date) ? edu.form.date : todayKey();
        return;
      }
      edu.form.date = t.value;
      edu.form.slot = "";
      eduRefreshSlotsOnly();
      return;
    }
    if (t.hasAttribute && t.hasAttribute("data-edu-rental-item")) {
      var key = t.getAttribute("data-edu-rental-item");
      if (t.checked) edu.form.rentalItems[key] = true;
      else delete edu.form.rentalItems[key];
      var chip = t.closest(".edu-rental-chip");
      if (chip) chip.classList.toggle("is-on", !!t.checked);
      var noteRow = $("#eduRentalNoteRow");
      if (noteRow) noteRow.hidden = !eduRentalSelected(edu.form.pool).length;
      eduRefreshTotalsOnly();
      return;
    }
    if (t.id === "eduRentalNote") {
      edu.form.rentalNote = t.value;
      return;
    }
    if (t.hasAttribute && t.hasAttribute("data-edu-carpool")) {
      edu.form.carpool = !!t.checked;
      eduRefreshTotalsOnly();
      return;
    }
    if (t.hasAttribute && t.hasAttribute("data-edu-check")) {
      edu.touched[t.getAttribute("data-edu-check")] = !!t.checked;
      // 기록 항목은 체크했을 때만 입력칸을 연다 (값은 DB에 그대로 남아 있다)
      var valWrap = t.closest(".edu-item-wrap");
      var valRow = valWrap ? valWrap.querySelector(".edu-val-row") : null;
      if (valRow) valRow.hidden = !t.checked;
      eduUpdateProgressBar();
      eduMarkDirty();
      return;
    }
    if (t.hasAttribute && t.hasAttribute("data-edu-pooldate")) {
      eduSetPoolSessionDate(parseInt(t.getAttribute("data-edu-pooldate"), 10), t.value);
      return;
    }
    if (t.id === "eduCheckDate") {
      edu.checkDate = /^\d{4}-\d{2}-\d{2}$/.test(String(t.value || "")) ? t.value : "";
      return;
    }
    if (t.id === "eduTheoryDone") {
      eduMarkDirty();
      return;
    }
    if (t.id === "eduTheoryAt") {
      eduMarkDirty();
      return;
    }
    if (t.hasAttribute && t.hasAttribute("data-edu-level")) {
      var level = t.value;
      var s = eduSelectedStudent();
      if (s) {
        s.level = level;
        eduSaveStudentMeta({ level: level });
        renderEducation();
        toast(level + " 성취표로 바꿨어요.");
      }
      return;
    }
    if (t.id === "eduNotes") {
      eduSaveStudentMeta({ notes: t.value });
      return;
    }
  }

  // 기록 수치 입력칸 — 타이핑만으로는 저장하지 않고 '미저장 변경'만 표시한다 (v1.7.4)
  function onEduBodyInput(ev) {
    var t = ev.target;
    if (!t || !t.hasAttribute) return;
    if (t.hasAttribute("data-edu-pooldate")) {
      // 날짜를 직접 타이핑하는 중에도 미저장 변경으로 표시한다 (값은 change에서 확정)
      eduMarkDirty();
      return;
    }
    if (!t.hasAttribute("data-edu-val")) return;
    eduMarkDirty();
  }

  function bindEducationEvents() {
    var previewBtn = $("#eduPreviewBtn");
    if (previewBtn && !previewBtn.dataset.eduBound) {
      previewBtn.dataset.eduBound = "1";
      previewBtn.addEventListener("click", eduEnterPreview);
    }
    var body = $("#eduBody");
    if (!body || body.dataset.eduBound) return;
    body.dataset.eduBound = "1";
    body.addEventListener("click", onEduBodyClick);
    body.addEventListener("change", onEduBodyChange);
    body.addEventListener("input", onEduBodyInput);
    bindDocScreenEvents();
  }

  // ---------- 서류 화면 이벤트 ----------
  function bindDocScreenEvents() {
    var scr = $("#docScreen");
    if (!scr || scr.dataset.docBound) return;
    scr.dataset.docBound = "1";
    scr.addEventListener("click", onDocScreenClick);
    scr.addEventListener("input", onDocScreenInput);
    scr.addEventListener("change", onDocScreenInput);
    scr.addEventListener("toggle", onDocScreenToggle, true);
    var closeBtn = $("#docCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", docClose);
  }

  function onDocScreenClick(ev) {
    var scr = docScreenEl();
    var el = ev.target.closest ? ev.target.closest("[data-doc-act]") : null;
    if (!el || !scr || !scr.contains(el)) return;
    var act = el.getAttribute("data-doc-act");
    if (act === "save") { docSave(); return; }
    if (act === "print") { docPrint(); return; }
    if (act === "edit") { docSwitchMode("edit"); return; }
    if (act === "answer") { docSetAnswer(el.getAttribute("data-q"), el.getAttribute("data-v")); return; }
    if (act === "toggle-q") { docToggleAnswer(el.getAttribute("data-q")); return; }
    if (act === "all-no") { docAllNo(); return; }
    if (act === "sig-clear") { docPadClear("#docSigPad", "손가락으로 서명해 주세요"); return; }
    if (act === "guardian-clear") { docPadClear("#docGuardianPad", "보호자 서명"); return; }
  }

  function onDocScreenInput(ev) {
    var st = edu.doc;
    if (!st || st.mode !== "edit") return;
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var key = t.getAttribute("data-doc-input");
    if (key) docClearError();
    if (key === "name") {
      st.form.name = t.value;
      st.dirty = true;
      docRefreshFill();
      return;
    }
    if (key === "birth") {
      var shaped = docFormatBirth(t.value);
      if (t.value !== shaped) t.value = shaped;
      st.form.birth = shaped;
      st.dirty = true;
      return;
    }
    if (key === "date") { st.form.date = t.value; st.dirty = true; return; }
    if (key === "agree") { st.form.agree = !!t.checked; st.dirty = true; return; }
    var qn = t.getAttribute("data-doc-detail");
    if (qn) { st.form.details[qn] = t.value; st.dirty = true; }
  }

  function onDocScreenToggle(ev) {
    var t = ev.target;
    if (!t || t.id !== "docGuardianBox" || !t.open || !edu.doc) return;
    var canvas = $("#docGuardianPad");
    if (!canvas || canvas.dataset.docPad === "1") return;
    var saved = edu.doc.doc;
    docPadInit(canvas, saved && saved.guardian_signature_data ? saved.guardian_signature_data : "");
  }

  // =========================================================
  //  딥스테이션 이용규정서약서 (v1.8.8)
  //   · 강사가 딥스 일정에 예약번호(R...)를 연결해 두면
  //   · 그 수업 교육생(신청자이거나 일정 제목에 본인 이름)에게 서약서가 자동으로 뜨고
  //   · 작성·서명하면 딥스테이션으로 **바로 제출**됩니다 (Edge Function `deepstation-pledge`).
  //   · 이용일·이용시간은 딥스테이션 서약서 페이지가 알려 주는 값을 그대로 씁니다.
  // =========================================================
  var DS_REZ_RE = /^R[0-9]{8,20}$/;
  var DS_PROFILE_KEY = "sfd.pledgeProfile";

  var ds = {
    reservations: [],
    all: [],
    mine: [],
    loading: false,
    loaded: false,
    opened: {},      // 이번 실행에서 이미 띄운 예약번호
    target: null,    // 지금 작성 중인 대상 { res, schedule }
    preview: false,  // 강사 미리보기 모드 — 화면만 보여 주고 제출하지 않는다 (v1.8.8)
    busy: false,
    pad: null,
    lastLoadAt: 0
  };

  var DS_RULES_BASIC = [
    "이용 시간: 키 지급부터 반납까지 3시간 / 딥탱크 부이 1세션당 90분 (초과 시 이용제재·경고, 초과요금 발생)",
    "운영시간은 1부 08:00 ~ 5부 23:00. 예약 30분 전부터 입장할 수 있고, 30분 이후 입장해도 퇴실 시간은 예약 시와 같습니다.",
    "개인 물품 분실은 본인 책임이며 딥스테이션은 보관·책임 의무를 지지 않습니다. (유실물은 5부 마감 후 수거해 6개월 보관 뒤 폐기)",
    "젖은 슈트(수영복)로 이동할 때는 비치된 에어 컴프레서를 이용한 뒤 이동하고, 가급적 계단을 이용합니다.",
    "모든 다이버는 딥스테이션의 안전 수칙을 알고 존중하고 준수해야 하며, 위반 시 출입이 금지될 수 있습니다.",
    "모든 다이버의 자격증 확인은 필수입니다. (교육생은 강사 인솔 하에만 가능)",
    "음주 상태의 다이버는 입장 및 시설 이용이 불가합니다.",
    "전염성 질환이 있거나 안전에 영향을 줄 수 있는 건강 내력은 반드시 알려야 합니다. 임산부를 포함해 다이빙 협회 표준상 입수가 금지된 고위험군은 서류 제출 여부와 무관하게 입수·다이빙이 엄격히 금지됩니다.",
    "각 레벨의 인식표를 이용 시간이 끝날 때까지 유지하고 키와 함께 반납해야 합니다.",
    "건물 안에서는 지정된 슬리퍼를 이용하고 기타 신발 착용은 금지합니다. 미착용·맨발 이동으로 생긴 사고의 책임은 본인에게 있습니다.",
    "유·무상으로 지급된 장비의 파손·도난, 다이버 간 장비로 인한 부상·파손·도난에 대해 시설은 책임지지 않습니다.",
    "개인 특수 장비(DPV·CCR 등) 사용 시 반드시 시설에 고지해야 합니다. (CCR 은 베일아웃 탱크 필수)",
    "모노핀은 형태·재질·길이와 무관하게 사용할 수 있으나 사용 전 시설에 고지해야 하고, 사양으로 인한 문제·안전사고의 책임은 사용자와 인솔 강사에게 있습니다.",
    "프리/스쿠버 다이버 부력 조절용 웨이트 외 개방형 넥 웨이트와 부이 고정용 웨이트 사용은 금지합니다.",
    "딥스테이션이 제공하는 공기통 외 개인 공기통 반입은 금지합니다.",
    "풀장 안에서는 수모를 반드시 착용하고, 생수 외 음식물 반입·섭취는 불가합니다.",
    "시설 이용은 예약자 본인 이용이 원칙입니다. 대리 예약·대리 이용은 이용 2일 전까지 공식 이메일로 사유서를 제출해야 합니다."
  ];

  var DS_RULES_DIVE = [
    "스쿠버 다이빙과 프리다이빙 병행은 금지됩니다.",
    "모든 다이버는 각 단체와 딥스테이션의 규칙을 존중해야 하며, 규칙이 다를 때는 가장 보수적인 규칙을 따릅니다. 수심 등 규칙 위반 시 출입이 금지될 수 있습니다.",
    "스쿠버·프리다이빙에는 잠재적 위험이 있고 심각한 상해·사망을 초래할 수 있음을 인지하며, 다이버의 책임 하에 진행됩니다.",
    "교육은 반드시 승인된 강사의 직접적인 감독과 책임 하에만 수행됩니다.",
    "버디의 안전 책임과 상태 확인 의무가 있으며, 건강·안전 규정 위반 시 상호 공동 책임이 있습니다. 프리다이빙은 한 사람이 하강하는 동안 다른 사람이 표면에서 감독하고 필요 시 도울 준비를 해야 합니다.",
    "수중 스태틱은 버디와 강사의 감독 하에 1.2~2.3m 구간에서만 제한적으로 허용되고, 수중 행잉은 금지됩니다.",
    "모든 수심에서 다이빙할 때는 반드시 세이프티와 함께 진행합니다.",
    "노핀(CNF) 연습은 강사 인솔 하에 레벨 3 이상, 노핀 서약서 작성 후 인솔 강사의 감독 아래 별도 인식표를 착용하고 제한적으로 이용할 수 있습니다.",
    "36m 구간에서 다이빙하는 프리다이버는 반드시 랜야드를 착용합니다.",
    "위험에 처한 다이버를 발견하면 즉각 구조에 동참해야 합니다."
  ];

  var DS_CNF_NOTE = "노핀(CNF) 서약서 · 책임면제 및 위험가정 동의서에 동의하는 경우, 본인은 노핀 트레이닝이 잠재적 위험을 가지며 심각한 상해·사망을 초래할 수 있음을 인지하고, 반드시 강사의 감독하에 진행할 것과 트레이닝 중 발생한 부상·사망 등에 대해 딥스테이션과 그 고용인·직원·대리인·계약자·위탁자에게 민·형사상 책임을 묻지 않을 것을 서약합니다.";

  function dsEndpoint() {
    return String(CFG.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1/deepstation-pledge";
  }

  // v1.8.19 — 응답 대기 시간(95초)과 네트워크 예외를 구분해 원인을 알 수 있는 문구를 돌려준다.
  //   · Edge Function 이 딥스테이션에 GET(약 15초)·POST(약 20초)·재확인(약 15초)을 하므로 넉넉히 기다린다.
  //   · 응답이 JSON 이 아니면(게이트웨이 502·504 HTML 등) 상태 코드를 함께 알려 준다.
  async function dsCall(payload) {
    if (!sb) throw new Error("연결이 준비되지 않았어요.");
    var sess = await sb.auth.getSession();
    var token = sess && sess.data && sess.data.session ? sess.data.session.access_token : "";
    if (!token) throw new Error("로그인이 필요해요. 다시 로그인해 주세요.");
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) { /* ignore */ } }, 95000) : null;
    try {
      var res;
      try {
        res = await fetch(dsEndpoint(), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: CFG.SUPABASE_ANON_KEY,
            Authorization: "Bearer " + token
          },
          body: JSON.stringify(payload),
          signal: ctl ? ctl.signal : undefined
        });
      } catch (e) {
        if (e && (e.name === "AbortError" || e.name === "TimeoutError")) throw new Error("응답이 오래 걸려요. 잠시 후 다시 시도해 주세요.");
        throw new Error("인터넷 연결을 확인해 주세요.");
      }
      var raw = "";
      try { raw = await res.text(); } catch (e2) { raw = ""; }
      var data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch (e3) { data = null; }
      if (!data || typeof data !== "object") {
        return { ok: false, code: "http_" + res.status, http_status: res.status, message: "서버가 응답하지 않았어요. (HTTP " + res.status + ")" };
      }
      if (data.http_status === undefined) data.http_status = res.status;
      return data;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // ---------- 불러오기 ----------
  async function dsLoad(force) {
    if (!sb || !account.userId || !CFG.SUPABASE_URL) return;
    if (ds.loading) return;
    if (!force && ds.loaded && Date.now() - ds.lastLoadAt < 15000) return;
    ds.loading = true;
    try {
      var both = await Promise.all([
        sb.from("deepstation_reservations").select("id,schedule_id,rez_id,class_date,time_text,memo"),
        sb.from("deepstation_pledges")
          .select("id,rez_id,schedule_id,user_id,student_name,status,target_date,time_text,submitted_at,response_note")
          .order("submitted_at", { ascending: false })
          .limit(500)
      ]);
      if (!both[0].error) ds.reservations = both[0].data || [];
      if (!both[1].error) {
        ds.all = both[1].data || [];
        ds.mine = ds.all.filter(function (r) { return r.user_id === account.userId; });
      }
      ds.loaded = true;
      ds.lastLoadAt = Date.now();
    } catch (e) {
      console.warn("[SFD] 딥스 서약 정보를 불러오지 못했어요", e);
    } finally {
      ds.loading = false;
    }
  }

  function dsReset() {
    ds.reservations = [];
    ds.all = [];
    ds.mine = [];
    ds.loaded = false;
    ds.target = null;
    ds.preview = false;
    ds.opened = {};
  }

  // v1.8.17 — 같은 rez_id 를 여러 일정에 각각 연결할 수 있다(일정마다 행이 하나).
  //   이 일정의 연결 행 하나를 돌려준다. 제출 기록(deepstation_pledges)은 rez_id 기준 그대로다.
  function dsReservationBySchedule(scheduleId) {
    for (var i = 0; i < ds.reservations.length; i++) {
      if (ds.reservations[i].schedule_id === scheduleId) return ds.reservations[i];
    }
    return null;
  }

  function dsScheduleOf(res) {
    if (!res) return null;
    var hit = state.schedules.filter(function (x) { return x.id === res.schedule_id; })[0];
    if (hit) return hit;
    var start = String(res.time_text || "").slice(0, 5);
    return state.schedules.filter(function (x) {
      return x.class_date === res.class_date && String(x.start_time || "").slice(0, 5) === start;
    })[0] || null;
  }

  function dsMyNameKeys() {
    var out = [];
    function add(n) { var k = nameKey(n || ""); if (k && out.indexOf(k) < 0) out.push(k); }
    if (edu.course && edu.course.student_name) add(edu.course.student_name);
    add(prefs.nickname);
    return out;
  }

  function dsIAmIn(schedule) {
    if (!schedule) return false;
    if (myRegistration(schedule.id)) return true;
    var mine = dsMyNameKeys();
    if (!mine.length) return false;
    var names = peopleInTitle(schedule.title).names;
    for (var i = 0; i < names.length; i++) {
      if (mine.indexOf(nameKey(names[i])) >= 0) return true;
    }
    return false;
  }

  function dsMyPledgeOf(rezId) {
    var uid = myUserId();
    if (!uid) return null;
    for (var i = 0; i < ds.mine.length; i++) {
      if (ds.mine[i].rez_id === rezId && ds.mine[i].user_id === uid) return ds.mine[i];
    }
    return null;
  }

  function dsIsDone(row) {
    return !!row && (row.status === "submitted" || row.status === "unverified");
  }

  function dsSubmittedCount(rezId) {
    return ds.all.filter(function (r) {
      return r.rez_id === rezId && (r.status === "submitted" || r.status === "unverified");
    }).length;
  }

  function dsPendingTargets() {
    var today = todayKey();
    var out = [];
    ds.reservations.forEach(function (r) {
      if (!r.class_date || r.class_date < today) return;
      var s = dsScheduleOf(r);
      if (!s || !dsIAmIn(s)) return;
      if (dsIsDone(dsMyPledgeOf(r.rez_id))) return;
      out.push({ res: r, schedule: s });
    });
    out.sort(function (a, b) {
      return (a.res.class_date + " " + String(a.res.time_text || "")).localeCompare(b.res.class_date + " " + String(b.res.time_text || ""));
    });
    return out;
  }

  // 교육생 화면에서 자동으로 팝업을 띄운다 (한 번 실행에 한 번, 같은 예약은 다시 띄우지 않음)
  function dsMaybePopup(force) {
    if (!account.userId || !ds.loaded) return;
    if (isAdminView()) return;   // 강사 화면에서는 띄우지 않는다 (미리보기에서는 띄운다)
    if (ds.target) return;
    // 다른 화면을 쓰는 중이면 가로막지 않는다 — 시트·AIDA 서류·다른 전체 화면
    if (sheetEl && !sheetEl.hidden) return;
    if ($("#docScreen") && !$("#docScreen").hidden) return;
    if (pledgeScreenEl && !pledgeScreenEl.hidden) return;
    var list = dsPendingTargets();
    if (!list.length) return;
    var t = list[0];
    if (!force && ds.opened[t.res.rez_id]) return;
    ds.opened[t.res.rez_id] = 1;
    dsOpenPledge(t);
  }

  // ---------- 일정 카드에 붙는 줄 ----------
  function dsCardHtml(s) {
    var res = dsReservationBySchedule(s.id);
    if (!res) {
      if (!state.isAdmin) return "";
      if (String(s.location || "").indexOf("딥스") < 0) return "";
      return '<div class="pl-line">'
        + '<span class="pl-line-label">딥스 서약</span>'
        + '<button type="button" class="pl-link-btn" data-act="ds-link" data-id="' + esc(s.id) + '">예약번호 연결</button>'
        + '</div>';
    }
    if (state.isAdmin) {
      var n = dsSubmittedCount(res.rez_id);
      return '<div class="pl-line is-admin">'
        + '<span class="pl-line-label">딥스 서약</span>'
        + '<b class="pl-rez">' + esc(res.rez_id) + '</b>'
        + '<span class="pl-cnt">제출 ' + n + '명</span>'
        + '<button type="button" class="pl-link-btn pl-eye" data-act="ds-preview" data-id="' + esc(s.id) + '" aria-label="교육생 서약서 화면 미리보기" title="교육생 서약서 화면 미리보기">👁️ 미리보기</button>'
        + '<button type="button" class="pl-link-btn" data-act="ds-status" data-id="' + esc(s.id) + '">현황</button>'
        + '</div>';
    }
    if (!dsIAmIn(s)) return "";
    var mine = dsMyPledgeOf(res.rez_id);
    if (dsIsDone(mine)) {
      return '<div class="pl-line is-done">'
        + '<span class="pl-line-label">딥스 서약</span>'
        + '<span class="pl-done">서약서 제출 완료</span>'
        + '</div>';
    }
    return '<div class="pl-line is-todo">'
      + '<span class="pl-line-label">딥스 서약</span>'
      + '<span class="pl-todo">이용 전 서약서를 작성해 주세요</span>'
      + '<button type="button" class="pl-link-btn" data-act="ds-write" data-id="' + esc(s.id) + '">작성하기</button>'
      + '</div>';
  }

  // ---------- 작성 화면 ----------
  var pledgeScreenEl = $("#pledgeScreen");
  var pledgeBodyEl = $("#pledgeBody");
  var pledgeFootEl = $("#pledgeFoot");
  var pledgeSubEl = $("#pledgeSub");
  var pledgeStateEl = $("#pledgeState");

  function dsRuleList(items) {
    return '<ul class="pl-rules">' + items.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
  }

  function dsPledgePageUrl(rezId) {
    return "https://deepstation.kr/p/" + String(rezId || "").replace(/^R/, "") + "/u";
  }

  function dsStoredProfile() {
    var raw = lsGet(DS_PROFILE_KEY, null);
    return raw && typeof raw === "object" ? raw : {};
  }

  // 라이선스 레벨 자동 매핑 (v1.8.12)
  //   · 서약서에는 본인 보유 자격이 아니라 **수강 중인 교육과정에서 한 단계 아래(−1)** 등급을 적는다.
  //       AIDA1 · 체험 · AIDA2 과정 → 미자격자 / AIDA3 → AIDA2 / AIDA4 → AIDA3
  //   · 자율연습·트레이닝처럼 과정이 아니거나 매핑할 코스가 없으면 기존 보유 라이센스,
  //     그것도 없으면 기본값 '미자격자'로 안전하게 채운다.
  var DS_LICENSE_DEFAULT = "미자격자";
  var DS_COURSE_LICENSE_MAP = {
    "AIDA1": "미자격자",
    "체험": "미자격자",
    "AIDA2": "미자격자",
    "AIDA3": "AIDA2",
    "AIDA4": "AIDA3"
  };

  // 코스 레벨 문자열을 표준 키로 정리한다 (예: "aida3", "AIDA3 어드밴스드" → "AIDA3", "체험" → "체험")
  function dsCourseKey(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (s.indexOf("체험") >= 0) return "체험";
    var m = s.toUpperCase().match(/AIDA\s*[-_]?\s*([1-4])/);
    return m ? "AIDA" + m[1] : "";
  }

  // 수강 중인 코스 기준 1단계 아래 라이선스. 매핑 대상 코스가 아니면 "".
  function dsCourseLicense(raw) {
    var key = dsCourseKey(raw);
    return key && Object.prototype.hasOwnProperty.call(DS_COURSE_LICENSE_MAP, key) ? DS_COURSE_LICENSE_MAP[key] : "";
  }

  // 서약서에 채울 라이선스 레벨 — 매핑 실패·정보 누락 시 DS_LICENSE_DEFAULT 로 안전하게 떨어진다.
  function dsPledgeLicense(courseLevel, heldLicense) {
    var mapped = dsCourseLicense(courseLevel);
    if (mapped) return mapped;
    var held = String(heldLicense || "").trim();
    return held || DS_LICENSE_DEFAULT;
  }

  function dsPrefill(schedule) {
    var stored = dsStoredProfile();
    var name = "";
    if (edu.course && edu.course.student_name) name = String(edu.course.student_name);
    if (!name) name = String(prefs.nickname || "");
    var birth = String(stored.birth || "");
    if (!birth) {
      var med = (edu.docs || []).filter(function (d) { return d && d.doc_type === "medical"; })[0];
      if (med && med.payload && med.payload.birth) birth = String(med.payload.birth);
    }
    if (!birth) birth = String(lsGet("sfd.docBirth", "") || "");
    var level = dsPledgeLicense(schedule && schedule.level, stored.license_level);
    return {
      name: name,
      hp: String(stored.hp || ""),
      birth: birth,
      sex: String(stored.sex || ""),
      license_level: String(level || ""),
      buddy_name: "김병선",
      protector: ""
    };
  }

  function dsSexOptions(sel) {
    return ["남", "여", "기타"].map(function (v) {
      return '<option value="' + v + '"' + (v === sel ? " selected" : "") + ">" + v + "</option>";
    }).join("");
  }

  // 강사 미리보기 — 해당 일정 교육생 이름으로 채워 교육생 화면에 가깝게 보여 준다 (v1.8.8)
  function dsPreviewPrefill(schedule) {
    var f = dsPrefill(schedule);
    var who = "";
    if (schedule) {
      var people = headcountOf(schedule).list;
      if (people.length) who = String(people[0].name || "");
    }
    if (!who) return f;
    var stored = dsStoredProfile();
    var same = nameKey(stored.name || "") === nameKey(who);
    f.name = who;
    // 다른 사람의 번호·생년월일이 남아 보이지 않게, 저장된 프로필이 같은 사람일 때만 그대로 둔다.
    if (!same) { f.hp = ""; f.birth = ""; f.sex = ""; }
    // 과정 일정이면 과정 기준 −1 등급, 아니면 본인 프로필이 같은 사람일 때만 저장된 라이센스를 쓴다.
    f.license_level = String(dsPledgeLicense(schedule && schedule.level, same ? stored.license_level : "") || "");
    return f;
  }

  function dsOpenPledge(target, opts) {
    if (!target || !target.res || !pledgeScreenEl) return;
    var preview = !!(opts && opts.preview);
    if (preview && !isAdminView()) return;   // 미리보기는 강사 계정에서만
    ds.target = target;
    ds.preview = preview;
    var res = target.res;
    var f = preview ? dsPreviewPrefill(target.schedule) : dsPrefill(target.schedule);
    var when = (res.class_date ? longDate(res.class_date) : "") + (res.time_text ? " · " + res.time_text : "");

    pledgeSubEl.textContent = when || "이용 일정";
    pledgeStateEl.textContent = preview ? "미리보기" : "작성 전";
    pledgeStateEl.className = "doc-top-state";

    pledgeBodyEl.innerHTML =
      '<div class="pl-hero">'
      + (preview ? '<div class="pl-preview">👁️ 미리보기 모드<span>실제 딥스테이션으로 전송되지 않아요</span></div>' : '')
      + '<b>딥스테이션 이용규정서약서</b>'
      + '<p>이용 전에 아래 규정을 확인하고 서명해 주세요. 제출하면 딥스테이션에 바로 접수됩니다.</p>'
      + '<span class="pl-chip">예약번호 ' + esc(res.rez_id) + '</span>'
      + '</div>'

      + '<div class="pl-error" id="dsError" role="alert" hidden>'
      + '<b>제출하지 못했어요</b>'
      + '<p id="dsErrorMsg"></p>'
      + '<p class="pl-error-detail" id="dsErrorDetail" hidden></p>'
      + '<p class="pl-error-help">계속 실패하면 이 화면을 캡처해 강사에게 보내 주세요. ‘딥스테이션 원문 서약서 보기’에서 직접 작성할 수도 있어요.</p>'
      + '</div>'

      + '<details class="pl-sec" open>'
      + '<summary>기본 이용규정 <span class="pl-hint">눌러서 접기·펼치기</span></summary>'
      + dsRuleList(DS_RULES_BASIC)
      + '</details>'

      + '<details class="pl-sec">'
      + '<summary>다이빙 규정 <span class="pl-hint">눌러서 보기</span></summary>'
      + dsRuleList(DS_RULES_DIVE)
      + '</details>'

      + '<details class="pl-sec">'
      + '<summary>노핀(CNF) 서약서 · 책임면제 동의서 <span class="pl-hint">눌러서 보기</span></summary>'
      + '<p class="pl-cnf">' + esc(DS_CNF_NOTE) + '</p>'
      + '</details>'

      + '<a class="pl-origin" href="' + esc(dsPledgePageUrl(res.rez_id)) + '" target="_blank" rel="noopener">딥스테이션 원문 서약서 보기</a>'

      + '<div class="pl-form">'
      + '<div class="pl-row"><span class="pl-label">건강 내력</span>'
      + '<div class="pl-choices">'
      + '<label class="pl-radio"><input type="radio" name="dsHealth" value="no" checked> 없음</label>'
      + '<label class="pl-radio"><input type="radio" name="dsHealth" value="etc"> 기타 병력</label>'
      + '</div></div>'
      + '<div class="pl-row pl-etc" id="dsHealthEtcRow" hidden><span class="pl-label">기타 병력 내용</span>'
      + '<input id="dsHealthEtc" type="text" maxlength="200" placeholder="예: 천식, 고혈압 등"></div>'

      + '<div class="pl-row"><span class="pl-label">노핀(CNF) 서약</span>'
      + '<div class="pl-choices">'
      + '<label class="pl-radio"><input type="radio" name="dsCnf" value="no" checked> 동의 안함</label>'
      + '<label class="pl-radio"><input type="radio" name="dsCnf" value="yes"> 동의함</label>'
      + '</div></div>'

      + '<div class="pl-row"><span class="pl-label">담당강사 · 버디</span>'
      + '<input id="dsBuddy" type="text" maxlength="20" value="' + esc(f.buddy_name) + '"></div>'

      + '<div class="pl-row"><span class="pl-label">이용일</span>'
      + '<input id="dsDate" type="text" value="' + esc(res.class_date || "") + '" readonly></div>'
      + '<div class="pl-row"><span class="pl-label">이용시간</span>'
      + '<input id="dsTime" type="text" value="' + esc(res.time_text || "") + '" readonly></div>'

      + '<div class="pl-row"><span class="pl-label">이름</span>'
      + '<input id="dsName" type="text" maxlength="30" autocomplete="name" value="' + esc(f.name) + '"></div>'
      + '<div class="pl-row"><span class="pl-label">휴대폰번호</span>'
      + '<input id="dsHp" type="tel" maxlength="24" inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" value="' + esc(f.hp) + '"></div>'
      + '<div class="pl-row"><span class="pl-label">생년월일</span>'
      + '<input id="dsBirth" type="text" maxlength="20" inputmode="numeric" placeholder="YYYY-MM-DD" value="' + esc(f.birth) + '"></div>'
      + '<div class="pl-row"><span class="pl-label">성별</span>'
      + '<select id="dsSex"><option value="">선택</option>' + dsSexOptions(f.sex) + '</select></div>'
      + '<div class="pl-row"><span class="pl-label">라이선스 레벨</span>'
      + '<input id="dsLevel" type="text" maxlength="20" placeholder="예: AIDA3" value="' + esc(f.license_level) + '"></div>'
      + '<div class="pl-row"><span class="pl-label">보호자 <span class="pl-sub">(만18세 미만)</span></span>'
      + '<input id="dsProtector" type="text" maxlength="60" placeholder="이름/생년월일 (성인이면 비워 두세요)" value="' + esc(f.protector) + '"></div>'

      + '<div class="pl-sign">'
      + '<div class="pl-sign-head"><span>서명</span><button type="button" class="pl-clear" id="dsPadClear">다시 쓰기</button></div>'
      + '<div class="pl-pad-wrap"><canvas id="dsPad" aria-label="손으로 서명하는 칸"></canvas>'
      + '<span class="pl-pad-hint" id="dsPadHint">손가락으로 서명해 주세요</span></div>'
      + '</div>'
      + '</div>';

    pledgeFootEl.innerHTML =
      '<button type="button" class="btn-ghost" id="dsLater">나중에</button>'
      + '<button type="button" class="btn-primary" id="dsSubmit">딥스테이션에 바로 제출</button>';

    pledgeScreenEl.hidden = false;
    pledgeScreenEl.scrollTop = 0;
    pledgeBodyEl.scrollTop = 0;

    var padCanvas = $("#dsPad");
    dsPadInit(padCanvas);

    $$('input[name="dsHealth"]').forEach(function (el) {
      el.addEventListener("change", function () {
        var row = $("#dsHealthEtcRow");
        if (row) row.hidden = ($$('input[name="dsHealth"]').filter(function (x) { return x.checked; })[0] || {}).value !== "etc";
        if (row && !row.hidden) { var etc = $("#dsHealthEtc"); if (etc) etc.focus(); }
      });
    });
    var laterBtn = $("#dsLater");
    if (laterBtn) laterBtn.addEventListener("click", function () {
      var wasPreview = ds.preview;
      dsClosePledge();
      toast(wasPreview ? "미리보기를 닫았어요." : "나중에 수업일정에서 다시 작성할 수 있어요.");
    });
    var clearBtn = $("#dsPadClear");
    if (clearBtn) clearBtn.addEventListener("click", function () { dsPadClear(padCanvas); });
    var submitBtn = $("#dsSubmit");
    if (submitBtn) submitBtn.addEventListener("click", dsSubmit);

    // 긴 글을 읽는 화면 — 배경 스크롤을 잠근다
    lockScroll();
  }

  function dsClosePledge() {
    if (!pledgeScreenEl) return;
    pledgeScreenEl.hidden = true;
    unlockScroll();
    ds.target = null;
    ds.preview = false;
    if (ds.pad) { ds.pad = null; }
  }

  // ---------- 서명 패드 ----------
  function dsPadInit(canvas) {
    if (!canvas) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var rect = canvas.getBoundingClientRect();
    var w = Math.round(rect.width || 300);
    var h = Math.round(rect.height || 150);
    if (w < 40 || h < 40) { setTimeout(function () { dsPadInit(canvas); }, 90); return; }
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#101318";
    ctx.lineWidth = 2.6;
    canvas.dataset.ink = "0";
    ds.pad = { canvas: canvas, ctx: ctx, w: w, h: h };

    var drawing = false;
    var last = null;
    function point(ev) {
      var r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    canvas.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      drawing = true;
      last = point(ev);
      ctx.beginPath();
      ctx.arc(last.x, last.y, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = "#101318";
      ctx.fill();
      canvas.dataset.ink = "1";
      var hint = $("#dsPadHint");
      if (hint) hint.hidden = true;
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!drawing) return;
      ev.preventDefault();
      var p = point(ev);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    });
    function stop() { drawing = false; last = null; }
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
    canvas.addEventListener("pointerleave", stop);
    // 서명 칸 안에서 화면이 스크롤되지 않도록
    canvas.addEventListener("touchstart", function (ev) { ev.preventDefault(); }, { passive: false });
    canvas.addEventListener("touchmove", function (ev) { ev.preventDefault(); }, { passive: false });
  }

  function dsPadClear(canvas) {
    if (!ds.pad || !ds.pad.ctx) return;
    var pad = ds.pad;
    pad.ctx.fillStyle = "#ffffff";
    pad.ctx.fillRect(0, 0, pad.w, pad.h);
    canvas.dataset.ink = "0";
    var hint = $("#dsPadHint");
    if (hint) hint.hidden = false;
  }

  // v1.8.19 — iPhone Safari(iOS PWA)에서 서명 캔버스가 너무 큰 PNG 로 인코딩되면
  //   전송 한도(400,000자)를 넘겨 '제출 실패'가 되므로, 300,000자를 넘으면 줄여 다시 그린다.
  function dsPadData() {
    if (!ds.pad || !ds.pad.canvas) return "";
    if (ds.pad.canvas.dataset.ink !== "1") return "";
    var url = "";
    try { url = ds.pad.canvas.toDataURL("image/png"); } catch (e) { return ""; }
    if (!/^data:image\/png;base64,/.test(url)) return "";
    if (url.length > 300000) {
      try {
        var src = ds.pad.canvas;
        var scale = 0.5;
        while (url.length > 300000 && scale >= 0.2) {
          var tmp = document.createElement("canvas");
          tmp.width = Math.max(60, Math.round(src.width * scale));
          tmp.height = Math.max(30, Math.round(src.height * scale));
          var tx = tmp.getContext("2d");
          if (!tx) break;
          tx.fillStyle = "#ffffff";
          tx.fillRect(0, 0, tmp.width, tmp.height);
          tx.drawImage(src, 0, 0, tmp.width, tmp.height);
          url = tmp.toDataURL("image/png");
          scale -= 0.15;
        }
      } catch (e2) { /* 줄이지 못하면 그대로 보내고 서버가 판단한다 */ }
    }
    return url;
  }

  // v1.8.19 — 실패 사유를 화면에 남긴다. 토스트는 2초 만에 사라져서, 교육생이 화면을 캡처해 보여 줄 수 있게
  //   화면 안 상자(#dsError)에 서버가 돌려준 문구·코드·HTTP 상태·딥스테이션 응답 메모를 적는다.
  function dsHideError() {
    var box = $("#dsError");
    if (box) box.hidden = true;
  }

  function dsErrorDetailText(out) {
    var bits = [];
    if (out && out.code) bits.push("code " + out.code);
    if (out && out.http_status) bits.push("HTTP " + out.http_status);
    var d = out && out.detail;
    if (d && d.http_status) bits.push("딥스 HTTP " + d.http_status);
    if (d && d.note) bits.push(String(d.note).replace(/\s+/g, " ").slice(0, 220));
    return bits.join(" · ");
  }

  function dsShowError(msg, out) {
    var box = $("#dsError");
    if (!box) return;
    var t = $("#dsErrorMsg");
    var d = $("#dsErrorDetail");
    if (t) t.textContent = msg || "제출하지 못했어요. 잠시 후 다시 시도해 주세요.";
    var detail = dsErrorDetailText(out);
    if (d) { d.textContent = detail; d.hidden = !detail; }
    box.hidden = false;
    try { box.scrollIntoView({ block: "nearest" }); } catch (e) { /* ignore */ }
  }

  // ---------- 제출 ----------
  async function dsSubmit() {
    if (!ds.target || ds.busy) return;
    var res = ds.target.res;
    var btn = $("#dsSubmit");
    function val(id) { var el = $(id); return el ? String(el.value || "").trim() : ""; }

    var name = val("#dsName");
    var hp = val("#dsHp");
    var birth = val("#dsBirth");
    var sex = val("#dsSex");
    var level = val("#dsLevel");
    var buddy = val("#dsBuddy") || "김병선";
    var protector = val("#dsProtector");
    var health = ($$('input[name="dsHealth"]').filter(function (x) { return x.checked; })[0] || {}).value || "no";
    var healthEtc = val("#dsHealthEtc");
    var cnf = ($$('input[name="dsCnf"]').filter(function (x) { return x.checked; })[0] || {}).value || "no";
    var sign = dsPadData();

    if (!name) { toast("이름을 입력해 주세요."); return; }
    if (!/^[0-9+\-\s()]{7,24}$/.test(hp)) { toast("휴대폰 번호를 숫자로 입력해 주세요."); return; }
    if (!birth) { toast("생년월일을 입력해 주세요."); return; }
    if (!sex) { toast("성별을 골라 주세요."); return; }
    if (!level) { toast("라이선스 레벨을 입력해 주세요."); return; }
    if (health === "etc" && !healthEtc) { toast("기타 병력 내용을 적어 주세요."); return; }
    if (!sign) { toast("서명을 해 주세요."); return; }
    if (sign.length > 390000) { toast("서명 이미지가 너무 커요. '다시 쓰기'를 누르고 다시 서명해 주세요."); return; }

    // 강사 미리보기 — 실제 딥스테이션으로 보내지 않고 안내만 띄운다 (v1.8.8)
    if (ds.preview) {
      dsClosePledge();
      toast("미리보기 확인 완료! 실제 교육생 화면에서는 여기서 딥스테이션으로 바로 제출됩니다.");
      return;
    }

    if (!window.confirm("딥스테이션에 이 서약서를 제출할까요?")) return;

    ds.busy = true;
    dsHideError();
    if (btn) { btn.disabled = true; btn.textContent = "딥스테이션에 제출 중…"; }
    if (pledgeStateEl) { pledgeStateEl.textContent = "제출 중"; }

    try {
      var out = await dsCall({
        action: "submit",
        rez_id: res.rez_id,
        name: name,
        hp: hp,
        birth: birth,
        sex: sex,
        license_level: level,
        buddy_name: buddy,
        protector: protector,
        health_history: health,
        health_etc: healthEtc,
        cnf_agree: cnf,
        sign: sign
      });
      if (out && out.ok) {
        lsSet(DS_PROFILE_KEY, { name: name, hp: hp, birth: birth, sex: sex, license_level: level });
        var row = {
          rez_id: res.rez_id,
          schedule_id: res.schedule_id,
          user_id: myUserId(),
          student_name: name,
          status: out.status || "submitted",
          target_date: out.target_date || res.class_date,
          time_text: out.time || res.time_text,
          submitted_at: new Date().toISOString(),
          response_note: out.detail && out.detail.note ? out.detail.note : ""
        };
        ds.mine = ds.mine.filter(function (r) { return r.rez_id !== res.rez_id; }).concat([row]);
        if (pledgeStateEl) { pledgeStateEl.textContent = "제출 완료"; pledgeStateEl.className = "doc-top-state is-done"; }
        dsClosePledge();
        toast(out.message || "딥스테이션에 제출 완료했어요.");
        refreshScheduleViews();
        dsLoad(true).catch(function () {});
      } else {
        var msg = (out && out.message) || "제출하지 못했어요. 잠시 후 다시 시도해 주세요.";
        if (out && out.code === "not_linked") msg = "앱에 연결되지 않은 예약이에요. 강사에게 예약번호 연결을 요청해 주세요.";
        toast(msg);
        if (pledgeStateEl) { pledgeStateEl.textContent = "제출 실패"; pledgeStateEl.className = "doc-top-state"; }
        dsShowError(msg, out);
      }
    } catch (e) {
      var emsg = e && e.message ? e.message : "오류";
      toast("제출하지 못했어요: " + emsg);
      if (pledgeStateEl) { pledgeStateEl.textContent = "제출 실패"; pledgeStateEl.className = "doc-top-state"; }
      dsShowError("제출하지 못했어요: " + emsg, { code: "client_error" });
    } finally {
      ds.busy = false;
      if (btn && !pledgeScreenEl.hidden) { btn.disabled = false; btn.textContent = "딥스테이션에 바로 제출"; }
    }
  }

  // ---------- 강사: 연결 · 현황 ----------
  function dsOpenLinkSheet(schedule) {
    if (!schedule) return;
    var cur = dsReservationBySchedule(schedule.id);
    openSheet("딥스 예약번호 연결",
      '<p class="sheet-text"><b>' + esc(schedule.title) + '</b><br>'
      + esc(shortDate(schedule.class_date)) + ' 일정에 딥스테이션 예약번호를 연결하면, 이 수업 교육생에게 서약서가 자동으로 뜹니다.</p>'
      + '<div class="form-row"><label for="dsRezInput">예약번호</label>'
      + '<input id="dsRezInput" type="text" maxlength="24" placeholder="R2026121716391147" value="' + esc(cur ? cur.rez_id : "") + '" autocomplete="off"></div>'
      + '<p class="sheet-note">딥스테이션 예약확정 문자·마이페이지에 있는 R로 시작하는 번호입니다. 같은 번호를 다른 일정에도 따로 연결할 수 있어요.</p>'
      + '<div class="form-actions"><button type="button" class="btn-primary" id="dsLinkBtn" style="flex:1">연결하기</button></div>'
    );
    var input = $("#dsRezInput");
    var btn = $("#dsLinkBtn");
    async function go() {
      var rez = String(input.value || "").trim().toUpperCase().replace(/\s/g, "");
      if (!DS_REZ_RE.test(rez)) { toast("예약번호는 R로 시작하는 숫자예요. (예: R2026121716391147)"); return; }
      btn.disabled = true;
      btn.textContent = "딥스테이션에서 확인 중…";
      try {
        var out = await dsCall({ action: "link", schedule_id: schedule.id, rez_id: rez });
        if (out && out.ok) {
          closeSheet();
          await dsLoad(true);
          refreshScheduleViews();
          toast(out.message || "예약번호를 연결했어요.");
        } else {
          toast((out && out.message) || "연결하지 못했어요.");
        }
      } catch (e) {
        toast("연결하지 못했어요: " + (e && e.message ? e.message : "오류"));
      } finally {
        btn.disabled = false;
        btn.textContent = "연결하기";
      }
    }
    if (btn) btn.addEventListener("click", go);
    if (input) {
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); go(); }
      });
      setTimeout(function () { input.focus(); }, 420);
    }
  }

  function dsOpenStatusSheet(schedule) {
    if (!schedule) return;
    var res = dsReservationBySchedule(schedule.id);
    if (!res) { dsOpenLinkSheet(schedule); return; }
    var people = headcountOf(schedule).list;
    var rows = ds.all.filter(function (r) { return r.rez_id === res.rez_id; });
    function pledgeOf(name) {
      var k = nameKey(name);
      for (var i = 0; i < rows.length; i++) {
        if (nameKey(rows[i].student_name) === k) return rows[i];
      }
      return null;
    }
    var listHtml = people.length
      ? people.map(function (p) {
        var row = pledgeOf(p.name);
        var done = dsIsDone(row);
        var when = row && row.submitted_at ? shortTimeLabel(row.submitted_at) : "";
        return '<li class="pl-st-item' + (done ? " is-done" : "") + '">'
          + '<span class="pl-st-name">' + esc(p.name) + '</span>'
          + '<span class="pl-st-state">' + (done ? "제출 완료" + (when ? " · " + esc(when) : "") : (row && row.status === "failed" ? "제출 실패" : "미제출")) + '</span>'
          + '</li>';
      }).join("")
      : '<li class="pl-st-item"><span class="pl-st-name">일정에 적힌 교육생이 없어요</span></li>';

    openSheet("딥스 서약 현황",
      '<p class="sheet-text"><b>' + esc(schedule.title) + '</b><br>'
      + esc(shortDate(schedule.class_date)) + (res.time_text ? " · " + esc(res.time_text) : '') + '<br>'
      + '예약번호 <b>' + esc(res.rez_id) + '</b></p>'
      + '<button type="button" class="btn-ghost pl-preview-btn" id="dsPreviewBtn">👁️ 교육생 화면 미리보기</button>'
      + '<ul class="pl-st-list">' + listHtml + '</ul>'
      + '<div class="form-actions">'
      + '<button type="button" class="btn-ghost" id="dsUnlinkBtn" style="flex:1">연결 해제</button>'
      + '<button type="button" class="btn-primary" id="dsRelinkBtn" style="flex:1">번호 다시 입력</button>'
      + '</div>'
    );
    var previewBtn = $("#dsPreviewBtn");
    if (previewBtn) previewBtn.addEventListener("click", function () {
      closeSheet();
      dsOpenPledge({ res: res, schedule: schedule }, { preview: true });
    });
    var unlinkBtn = $("#dsUnlinkBtn");
    if (unlinkBtn) unlinkBtn.addEventListener("click", async function () {
      if (!window.confirm("이 일정에서 딥스 예약번호 연결을 해제할까요?\n제출된 서약서 기록은 그대로 남습니다.")) return;
      unlinkBtn.disabled = true;
      try {
        var out = await dsCall({ action: "unlink", id: res.id });
        if (out && out.ok) {
          closeSheet();
          await dsLoad(true);
          refreshScheduleViews();
          toast("연결을 해제했어요.");
        } else {
          toast((out && out.message) || "해제하지 못했어요.");
        }
      } catch (e) {
        toast("해제하지 못했어요: " + (e && e.message ? e.message : "오류"));
      } finally {
        unlinkBtn.disabled = false;
      }
    });
    var relinkBtn = $("#dsRelinkBtn");
    if (relinkBtn) relinkBtn.addEventListener("click", function () { dsOpenLinkSheet(schedule); });
  }

  function shortTimeLabel(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      return (d.getMonth() + 1) + "/" + d.getDate() + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    } catch (e) { return ""; }
  }

  // ---------- 탭 ----------
  function setTab(name) {
    if (["home", "breath", "schedule", "edu", "buddy"].indexOf(name) < 0) name = "home";
    state.tab = name;
    $$(".view").forEach(function (v) {
      v.classList.toggle("is-active", v.getAttribute("data-view") === name);
    });
    $$(".tabbar .tab").forEach(function (b) {
      var on = b.getAttribute("data-tab") === name;
      b.classList.toggle("is-active", on);
      if (on) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (name === "schedule") {
      if (useCloud() && sb && state.cloudReady) {
        Promise.all([refreshRegistrations(), refreshChatInvites()]).then(function () { refreshScheduleViews(); }).catch(function () {});
      } else {
        refreshScheduleViews();
      }
    }
    if (name === "schedule" || name === "edu") {
      // 딥스 서약서 팝업 — 수업일정·교육 탭에 들어올 때 한 번 확인한다 (v1.8.7)
      dsLoad(false).then(function () { if (state.tab === name) dsMaybePopup(); }).catch(function () {});
    }
    if (name === "buddy") {
      // 채팅 탭 — 단체채팅이 기본 화면, 수업채팅 목록을 다시 그린다 (v1.8.10)
      setChatSeg(chatLobby.seg);
      if (useCloud() && sb && state.cloudReady) {
        Promise.all([refreshRegistrations(), refreshChatInvites()]).then(function () { renderChatLobby(); }).catch(function () {});
      }
    }
    if (name === "edu") {
      renderEducation();
      if (useCloud() && sb && state.cloudReady) {
        eduLoad(false).then(function () {
          // 강사 모드 — 한 세션에 한 번, EOS 에 새로 통과된 이론시험 등을 자동으로 가져온다 (v1.8.3)
          if (isAdminView() && !edu.pullSessionDone && !edu.pullBusy && !edu.dirty) {
            setTimeout(function () { eduPullEosAll({ auto: true }); }, 600);
          }
        }).catch(function () {});
      }
      eduStartPoll();
    } else {
      eduStopPoll();
    }
  }

  // ---------- 홈 · 로그북 & 6각형 그래프 ----------
  function findDisc(code) {
    for (var i = 0; i < DISCIPLINES.length; i++) {
      if (DISCIPLINES[i].code === code) return DISCIPLINES[i];
    }
    return DISCIPLINES[0];
  }

  function formatDiscVal(code, val) {
    var d = findDisc(code);
    if (val === null || val === undefined || isNaN(val)) return "-";
    if (d.unit === "time") return fmt(val);
    return (Math.round(val * 10) / 10) + "m";
  }

  function formatDiscDelta(code, delta) {
    var d = findDisc(code);
    if (delta === 0) return "유지";
    var sign = delta > 0 ? "+" : "-";
    var abs = Math.abs(delta);
    if (d.unit === "time") return sign + fmtLong(abs);
    return sign + (Math.round(abs * 10) / 10) + "m";
  }

  function getDiscEntries(code) {
    return state.logbook.filter(function (e) { return e.disc === code; })
      .sort(function (a, b) {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
  }

  function getDiscStats(code) {
    var list = getDiscEntries(code);
    if (!list.length) return { pb: null, latest: null, prev: null, delta: null, count: 0 };
    var pb = list[0].value;
    for (var i = 1; i < list.length; i++) {
      if (list[i].value > pb) pb = list[i].value;
    }
    var latest = list[0].value;
    var prev = list.length > 1 ? list[1].value : null;
    var delta = prev !== null ? Math.round((latest - prev) * 10) / 10 : null;
    return { pb: pb, latest: latest, prev: prev, delta: delta, count: list.length };
  }

  function saveLogbook() {
    pSet("sfd.logbook", state.logbook);
  }

  function renderRadarChart() {
    var svg = $("#radarSvg");
    if (!svg) return;
    var cx = 160;
    var cy = 143;
    var R = 92;
    var n = HEX_DISCIPLINES.length; // 6
    var html = "";

    // Concentric hexagon grid (25%, 50%, 75%, 100%)
    [0.25, 0.5, 0.75, 1].forEach(function (ratio) {
      var pts = [];
      for (var i = 0; i < n; i++) {
        var ang = (-Math.PI / 2) + (2 * Math.PI * i / n);
        pts.push((cx + R * ratio * Math.cos(ang)).toFixed(1) + "," + (cy + R * ratio * Math.sin(ang)).toFixed(1));
      }
      html += '<polygon points="' + pts.join(" ") + '" fill="none" stroke="var(--line-strong)" stroke-width="1" />';
    });

    // Axes lines
    for (var i = 0; i < n; i++) {
      var ang = (-Math.PI / 2) + (2 * Math.PI * i / n);
      var x2 = (cx + R * Math.cos(ang)).toFixed(1);
      var y2 = (cy + R * Math.sin(ang)).toFixed(1);
      html += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x2 + '" y2="' + y2 + '" stroke="var(--line)" stroke-width="1" />';
    }

    // Data polygon & vertex points
    var dataPts = [];
    var dotsHtml = "";
    var labelsHtml = "";

    HEX_DISCIPLINES.forEach(function (d, idx) {
      var st = getDiscStats(d.code);
      var val = st.pb || 0;
      var maxScale = Math.max(d.bench, val || 0);
      var norm = val > 0 ? clamp(val / maxScale, 0.08, 1) : 0.04;
      var ang = (-Math.PI / 2) + (2 * Math.PI * idx / n);
      var px = cx + R * norm * Math.cos(ang);
      var py = cy + R * norm * Math.sin(ang);
      dataPts.push(px.toFixed(1) + "," + py.toFixed(1));

      if (val > 0) {
        dotsHtml += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.2" fill="#f6b81d" stroke="var(--surface)" stroke-width="1.6" />';
      }

      var lx = cx + (R + 24) * Math.cos(ang);
      var ly = cy + (R + 22) * Math.sin(ang);
      var anchor = "middle";
      if (Math.cos(ang) > 0.25) anchor = "start";
      else if (Math.cos(ang) < -0.25) anchor = "end";
      var dyOffset = Math.sin(ang) < -0.5 ? -3 : (Math.sin(ang) > 0.5 ? 6 : 2);

      labelsHtml += '<text x="' + lx.toFixed(1) + '" y="' + (ly + dyOffset).toFixed(1) + '" text-anchor="' + anchor + '" fill="var(--ink)" font-size="11.5" font-weight="800">' + d.code + '</text>';
      labelsHtml += '<text x="' + lx.toFixed(1) + '" y="' + (ly + dyOffset + 13).toFixed(1) + '" text-anchor="' + anchor + '" fill="' + (val > 0 ? "#f6b81d" : "var(--ink-3)") + '" font-size="10.5" font-weight="700">' + (val > 0 ? formatDiscVal(d.code, val) : "-") + '</text>';
    });

    html += '<polygon points="' + dataPts.join(" ") + '" fill="rgba(246, 184, 29, 0.22)" stroke="#f6b81d" stroke-width="2.2" stroke-linejoin="round" />';
    html += dotsHtml + labelsHtml;
    svg.innerHTML = html;
  }

  function renderDisciplineRows() {
    var wrap = $("#disciplineRows");
    if (!wrap) return;
    wrap.innerHTML = DISCIPLINES.map(function (d) {
      var st = getDiscStats(d.code);
      var pbText = st.pb !== null ? "최고 " + formatDiscVal(d.code, st.pb) : "기록 없음";
      var deltaHtml = "";
      if (st.delta !== null && st.delta !== 0) {
        deltaHtml = '<span class="disc-delta ' + (st.delta > 0 ? "up" : "down") + '">'
          + (st.delta > 0 ? "▲ " : "▼ ") + formatDiscDelta(d.code, st.delta) + '</span>';
      }
      var inputHtml = d.unit === "time"
        ? '<input class="disc-num" type="text" inputmode="numeric" maxlength="5" placeholder="1:15" data-disc-time="' + d.code + '" aria-label="' + d.code + ' 시간 (예: 115 → 1:15)">'
        : '<input class="disc-num" type="text" inputmode="decimal" maxlength="6" placeholder="0" data-disc-num="' + d.code + '" aria-label="' + d.code + ' 기록">'
          + '<span class="disc-unit">m</span>';

      return '<div class="disc-row">'
        + '<div class="disc-left">'
        +   '<span class="disc-badge' + (d.hex ? " is-core" : "") + '">' + d.code + '</span>'
        +   '<div class="disc-info">'
        +     '<span class="disc-name">' + d.name + '</span>'
        +     '<span class="disc-pb">' + pbText + deltaHtml + '</span>'
        +   '</div>'
        + '</div>'
        + '<div class="disc-input-wrap">'
        +   inputHtml
        +   '<button type="button" class="disc-save-btn" data-disc-save="' + d.code + '">저장</button>'
        + '</div>'
        + '</div>';
    }).join("");
    $$("[data-disc-time]", wrap).forEach(attachMinSecMask);
  }

  function renderLogbook() {
    var filterWrap = $("#logFilterRow");
    var listWrap = $("#logbookList");
    var emptyEl = $("#logbookEmpty");
    var countEl = $("#logCount");
    if (!filterWrap || !listWrap) return;

    var filters = [{ code: "ALL", label: "전체" }, { code: "LOG", label: "로그" }].concat(DISCIPLINES.map(function (d) {
      return { code: d.code, label: d.code };
    }));
    filterWrap.innerHTML = filters.map(function (f) {
      var on = state.logFilter === f.code;
      return '<button type="button" class="log-filter-pill' + (on ? " is-active" : "") + '" data-log-filter="' + f.code + '">' + f.label + '</button>';
    }).join("");

    // Compute per-entry delta vs previous record of the same discipline
    var byDisc = {};
    var sortedAsc = state.logbook.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
    var deltaMap = {};
    sortedAsc.forEach(function (entry) {
      if (entry.disc === "LOG" || entry.value === null || entry.value === undefined) return;
      if (byDisc[entry.disc] !== undefined) {
        deltaMap[entry.id] = Math.round((entry.value - byDisc[entry.disc]) * 10) / 10;
      } else {
        deltaMap[entry.id] = null;
      }
      byDisc[entry.disc] = entry.value;
    });

    var shown = state.logbook.filter(function (e) {
      return state.logFilter === "ALL" || e.disc === state.logFilter;
    }).sort(function (a, b) {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    if (countEl) countEl.textContent = shown.length + "건";
    if (emptyEl) emptyEl.hidden = shown.length > 0;

    listWrap.innerHTML = shown.map(function (e) {
      if (e.disc === "LOG") {
        var logTitle = esc(e.memo || "프리다이빙 로그");
        var logSub = e.date + (e.place ? " · " + esc(e.place) : "");
        return '<div class="log-item">'
          + '<div class="log-item-left">'
          +   '<span class="disc-badge">로그</span>'
          +   '<div class="log-item-main">'
          +     '<div class="log-item-top"><span class="log-val log-entry-text" style="font-size:14px;font-weight:650">' + logTitle + '</span></div>'
          +     '<span class="log-item-sub">' + logSub + '</span>'
          +   '</div>'
          + '</div>'
          + '<button type="button" class="log-del-btn" data-log-del="' + esc(e.id) + '" aria-label="기록 삭제">×</button>'
          + '</div>';
      }
      var delta = deltaMap[e.id];
      var deltaBadge = '<span class="log-delta-pill same">첫 기록</span>';
      if (delta !== null) {
        if (delta > 0) deltaBadge = '<span class="log-delta-pill up">▲ ' + formatDiscDelta(e.disc, delta) + '</span>';
        else if (delta < 0) deltaBadge = '<span class="log-delta-pill down">▼ ' + formatDiscDelta(e.disc, delta) + '</span>';
        else deltaBadge = '<span class="log-delta-pill same">유지</span>';
      }
      var sub = e.date + (e.memo ? " · " + esc(e.memo) : "");
      return '<div class="log-item">'
        + '<div class="log-item-left">'
        +   '<span class="disc-badge is-core">' + e.disc + '</span>'
        +   '<div class="log-item-main">'
        +     '<div class="log-item-top"><span class="log-val">' + formatDiscVal(e.disc, e.value) + '</span>' + deltaBadge + '</div>'
        +     '<span class="log-item-sub">' + sub + '</span>'
        +   '</div>'
        + '</div>'
        + '<button type="button" class="log-del-btn" data-log-del="' + esc(e.id) + '" aria-label="기록 삭제">×</button>'
        + '</div>';
    }).join("");
  }

  function renderHome() {
    var totalEl = $("#kpiTotalLogs");
    var staEl = $("#kpiBestSta");
    var depthEl = $("#kpiBestDepth");
    if (totalEl) totalEl.textContent = state.logbook.length + "회";
    var staStats = getDiscStats("STA");
    if (staEl) staEl.textContent = staStats.pb !== null ? formatDiscVal("STA", staStats.pb) : "-";
    var bestDepth = 0;
    DISCIPLINES.forEach(function (d) {
      if (d.depth) {
        var st = getDiscStats(d.code);
        if (st.pb !== null && st.pb > bestDepth) bestDepth = st.pb;
      }
    });
    if (depthEl) depthEl.textContent = bestDepth > 0 ? bestDepth + "m" : "-";

    renderRadarChart();
    renderDisciplineRows();
    renderLogbook();
  }

  // ---------- 이벤트 바인딩 ----------
  function bindUI() {
    var accountBtn = $("#accountOpenBtn");
    if (accountBtn) {
      accountBtn.addEventListener("click", function () { openAccountSheet(account.userId ? "account" : "signin"); });
    }

    $$(".tabbar .tab").forEach(function (b) {
      b.addEventListener("click", function () { setTab(b.getAttribute("data-tab")); });
    });

    // 단톡방 → 채팅 (v1.8.10) — 단체채팅·수업채팅 화면 / 버디찾기 세그먼트
    var globalChatBtn = $("#globalChatBtn");
    if (globalChatBtn) globalChatBtn.addEventListener("click", function () { openGlobalChat(); });
    var schedGlobalChatBtn = $("#schedGlobalChatBtn");
    if (schedGlobalChatBtn) schedGlobalChatBtn.addEventListener("click", function () { openGlobalChat(); });
    if (chatSegEl) {
      chatSegEl.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-chat-seg]");
        if (!btn) return;
        setChatSeg(btn.getAttribute("data-chat-seg"));
      });
    }
    if (classChatListEl) {
      classChatListEl.addEventListener("click", function (e) {
        var row = e.target.closest('[data-act="chat"]');
        if (!row) return;
        var cid = row.getAttribute("data-id");
        var citem = state.schedules.filter(function (s) { return s.id === cid; })[0];
        if (citem) openSessionChat(citem);
      });
    }
    if (classChatEmptyEl) {
      classChatEmptyEl.addEventListener("click", function (e) {
        if (e.target.closest("[data-chat-signin]")) openAccountSheet("signin");
      });
    }
    if (classChatAllBtn) {
      classChatAllBtn.addEventListener("click", function () { setTab("schedule"); });
    }
    setChatSeg(chatLobby.seg);
    if (chatCloseBtn) chatCloseBtn.addEventListener("click", closeChat);
    if (chatInviteBtnEl) chatInviteBtnEl.addEventListener("click", function () { openChatInviteSheet(); });
    if (chatDelRoomBtnEl) chatDelRoomBtnEl.addEventListener("click", chatDeleteRoom);
    // 수업채팅 회원 초대 시트 (v1.8.13) — 시트 본문은 열 때마다 새로 그려지므로 본문에 위임한다
    if (sheetBodyEl) {
      sheetBodyEl.addEventListener("click", function (e) {
        var addBtn = e.target.closest("[data-ci-add]");
        if (addBtn) { chatInviteAdd(addBtn.getAttribute("data-ci-add")); return; }
        var rmBtn = e.target.closest("[data-ci-remove]");
        if (rmBtn) { chatInviteRemove(rmBtn.getAttribute("data-ci-remove")); }
      });
      sheetBodyEl.addEventListener("input", function (e) {
        if (e.target && e.target.id === "ciSearch") {
          chatInvite.query = e.target.value || "";
          chatInviteFilter();
        }
      });
    }
    if (chatFormEl) chatFormEl.addEventListener("submit", function (e) { e.preventDefault(); chatSend(); });
    if (chatInputEl) {
      chatInputEl.addEventListener("input", chatAutoGrow);
      chatInputEl.addEventListener("keydown", function (e) {
        // 데스크톱에서는 Enter 로 빠르게 전송 (모바일에서는 줄바꿈)
        if (e.key === "Enter" && !e.shiftKey && !(window.matchMedia && window.matchMedia("(pointer: coarse)").matches)) {
          e.preventDefault();
          chatSend();
        }
      });
      chatInputEl.addEventListener("focus", function () {
        setTimeout(function () { chatSyncViewport(); chatScrollBottom(); }, 260);
      });
      chatInputEl.addEventListener("blur", function () {
        setTimeout(chatSyncViewport, 260);
      });
    }
    if (chatListEl) {
      chatListEl.addEventListener("click", function (e) {
        var delBtn = e.target.closest("[data-chat-del]");
        if (!delBtn) return;
        chatDeleteMessage(delBtn.getAttribute("data-chat-del"));
      });
    }

    // 홈 · 로그북
    var homeSeg = $("#homeSeg");
    var homePaneLogbook = $("#homePaneLogbook");
    var homePaneRecords = $("#homePaneRecords");
    if (homeSeg && homePaneLogbook && homePaneRecords) {
      homeSeg.addEventListener("click", function (ev) {
        var btn = ev.target.closest("[data-home-pane]");
        if (!btn) return;
        var pane = btn.getAttribute("data-home-pane");
        $$("[data-home-pane]", homeSeg).forEach(function (b) {
          var on = b === btn;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        });
        homePaneLogbook.hidden = (pane !== "logbook");
        homePaneRecords.hidden = (pane !== "records");
      });
    }

    var freeLogSaveBtn = $("#freeLogSaveBtn");

    // 카톡 쓰듯이: 내용이 길어지면 입력창도 같이 늘어납니다.
    function autoGrowArea(el, min, max) {
      if (!el) return;
      var floor = min || 36;
      var ceiling = max || 420;
      el.style.height = "auto";
      el.style.height = Math.max(floor, Math.min(el.scrollHeight + 2, ceiling)) + "px";
    }

    var freeLogTextEl = $("#freeLogText");
    if (freeLogTextEl) {
      freeLogTextEl.addEventListener("input", function () { autoGrowArea(freeLogTextEl, 148, 420); });
    }

    var logMemoEl = $("#logMemoInput");
    if (logMemoEl) {
      logMemoEl.addEventListener("input", function () { autoGrowArea(logMemoEl, 36, 180); });
    }

    if (freeLogSaveBtn) {
      freeLogSaveBtn.addEventListener("click", function () {
        var fDate = $("#freeLogDate");
        var fPlace = $("#freeLogPlace");
        var fText = $("#freeLogText");
        var text = fText ? fText.value.trim() : "";
        var place = fPlace ? fPlace.value.trim() : "";
        if (!text && !place) {
          toast("장소나 로그 내용을 입력해 주세요.");
          return;
        }
        state.logbook.push({
          id: uid(),
          disc: "LOG",
          value: null,
          date: (fDate && fDate.value) ? fDate.value : todayKey(),
          place: place,
          memo: text || place,
          createdAt: Date.now()
        });
        saveLogbook();
        if (fPlace) fPlace.value = "";
        if (fText) fText.value = "";
        autoGrowArea(fText, 148, 420);
        renderHome();
        toast("로그북에 저장했어요!");
      });
    }

    var discWrap = $("#disciplineRows");
    function readDiscRowValue(code) {
      var d = findDisc(code);
      if (d.unit === "time") {
        var timeEl = discWrap && discWrap.querySelector('[data-disc-time="' + code + '"]');
        var rawT = (timeEl && timeEl.value || "").trim();
        if (!rawT) return { empty: true };
        var parsedT = parseTimeInput(rawT);
        if (parsedT === null || parsedT <= 0) return { invalid: true, msg: code + " 시간을 올바르게 입력해 주세요. (예: 115 → 1:15)" };
        return { value: parsedT, clear: function () { if (timeEl) timeEl.value = ""; } };
      } else {
        var numEl = discWrap && discWrap.querySelector('[data-disc-num="' + code + '"]');
        var raw = (numEl && numEl.value || "").trim().replace(/,/g, ".");
        if (!raw) return { empty: true };
        var num = parseFloat(raw);
        if (isNaN(num) || num <= 0) return { invalid: true, msg: code + " 숫자를 0보다 크게 입력해 주세요." };
        return { value: Math.round(num * 10) / 10, clear: function () { if (numEl) numEl.value = ""; } };
      }
    }

    if (discWrap) {
      discWrap.addEventListener("click", function (ev) {
        var btn = ev.target.closest("[data-disc-save]");
        if (!btn) return;
        var code = btn.getAttribute("data-disc-save");
        var res = readDiscRowValue(code);
        if (res.empty) {
          toast("기록을 입력해 주세요.");
          return;
        }
        if (res.invalid) {
          toast(res.msg);
          return;
        }
        res.clear();
        var dateEl = $("#logDateInput");
        var memoEl = $("#logMemoInput");
        var dateVal = (dateEl && dateEl.value) ? dateEl.value : todayKey();
        var memoVal = memoEl ? memoEl.value.trim() : "";
        state.logbook.push({
          id: uid(),
          disc: code,
          value: res.value,
          date: dateVal,
          memo: memoVal,
          createdAt: Date.now()
        });
        saveLogbook();
        if (memoEl) memoEl.value = "";
        renderHome();
        toast(code + " " + formatDiscVal(code, res.value) + " 기록했어요!");
      });
      discWrap.addEventListener("keydown", function (ev) {
        if (ev.key !== "Enter") return;
        var inp = ev.target.closest(".disc-num");
        if (!inp) return;
        ev.preventDefault();
        var row = inp.closest(".disc-row");
        var saveBtn = row && row.querySelector("[data-disc-save]");
        if (saveBtn) saveBtn.click();
      });
    }

    var saveAllDiscBtn = $("#saveAllDiscBtn");
    if (saveAllDiscBtn && discWrap) {
      saveAllDiscBtn.addEventListener("click", function () {
        var dateEl = $("#logDateInput");
        var memoEl = $("#logMemoInput");
        var dateVal = (dateEl && dateEl.value) ? dateEl.value : todayKey();
        var memoVal = memoEl ? memoEl.value.trim() : "";
        var toSave = [];
        for (var i = 0; i < DISCIPLINES.length; i++) {
          var d = DISCIPLINES[i];
          var res = readDiscRowValue(d.code);
          if (res.empty) continue;
          if (res.invalid) {
            toast(res.msg);
            return;
          }
          toSave.push({ code: d.code, value: res.value, clear: res.clear });
        }
        if (!toSave.length) {
          toast("저장할 기록을 하나 이상 입력해 주세요.");
          return;
        }
        var now = Date.now();
        toSave.forEach(function (item, idx) {
          item.clear();
          state.logbook.push({
            id: uid(),
            disc: item.code,
            value: item.value,
            date: dateVal,
            memo: memoVal,
            createdAt: now + idx
          });
        });
        saveLogbook();
        if (memoEl) memoEl.value = "";
        renderHome();
        toast(toSave.length + "개 종목 기록을 모두 저장했어요!");
      });
    }

    var filterWrap = $("#logFilterRow");
    if (filterWrap) {
      filterWrap.addEventListener("click", function (ev) {
        var btn = ev.target.closest("[data-log-filter]");
        if (!btn) return;
        state.logFilter = btn.getAttribute("data-log-filter");
        renderLogbook();
      });
    }

    var logListWrap = $("#logbookList");
    if (logListWrap) {
      logListWrap.addEventListener("click", function (ev) {
        var btn = ev.target.closest("[data-log-del]");
        if (!btn) return;
        var id = btn.getAttribute("data-log-del");
        state.logbook = state.logbook.filter(function (e) { return e.id !== id; });
        saveLogbook();
        renderHome();
        toast("기록을 삭제했어요.");
      });
    }

    // PB
    $("#pbEditBtn").addEventListener("click", function () {
      var isOpen = pbEditRowEl.classList.contains("is-open");
      if (isOpen) {
        pbEditRowEl.classList.remove("is-open");
        return;
      }
      pbEditRowEl.classList.add("is-open");
      pbInputEl.value = fmt(prefs.pb);
      setTimeout(function () { pbInputEl.focus(); pbInputEl.select(); }, 90);
    });
    $("#pbCancelBtn").addEventListener("click", function () {
      pbEditRowEl.classList.remove("is-open");
      pbInputEl.value = fmt(prefs.pb);
    });
    $("#pbSaveBtn").addEventListener("click", function () {
      var val = parseTimeInput(pbInputEl.value);
      if (val === null || val < 20 || val > 900) {
        toast("PB는 20초 ~ 15분 사이로 입력해 주세요. 예: 2:30");
        return;
      }
      prefs.pb = val;
      savePrefs();
      pbEditRowEl.classList.remove("is-open");
      renderBreath();
      toast("PB를 " + fmt(val) + "로 저장했어요.");
    });
    pbInputEl.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); $("#pbSaveBtn").click(); }
      else if (ev.key === "Escape") { ev.preventDefault(); $("#pbCancelBtn").click(); }
    });
    pbEditRowEl.addEventListener("click", function (ev) {
      var nudgeBtn = ev.target.closest("[data-pb-nudge]");
      if (!nudgeBtn) return;
      var delta = parseInt(nudgeBtn.getAttribute("data-pb-nudge"), 10);
      var cur = parseTimeInput(pbInputEl.value);
      if (cur === null) cur = prefs.pb;
      pbInputEl.value = fmt(clamp(cur + delta, 20, 900));
    });

    // 설정 접기/펼치기
    var settingsToggleBtn = $("#settingsToggleBtn");
    var settingsCollapsible = $("#settingsCollapsible");
    if (settingsToggleBtn && settingsCollapsible) {
      settingsToggleBtn.addEventListener("click", function () {
        var open = !settingsCollapsible.classList.contains("is-open");
        settingsCollapsible.classList.toggle("is-open", open);
        settingsToggleBtn.textContent = open ? "접기" : "설정";
        settingsToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
      });
    }
    attachMinSecMask(pbInputEl);
    pbInputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); $("#pbSaveBtn").click(); }
    });

    // 세그먼트
    $$("#tableSeg .seg-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        state.tableType = b.getAttribute("data-type");
        prefs.tableType = state.tableType;
        savePrefs();
        renderBreath();
      });
    });

    // 스텝퍼
    $$("[data-stepper]").forEach(function (group) {
      group.addEventListener("click", function (e) {
        var btn = e.target.closest(".step-btn");
        if (!btn) return;
        var key = group.getAttribute("data-stepper");
        var delta = parseInt(btn.getAttribute("data-step"), 10);
        var s = currentSettings();
        if (key === "rounds") {
          var nextRounds = clamp((s.customRows ? s.customRows.length : s.rounds) + delta, 3, 15);
          s.rounds = nextRounds;
          if (s.customRows && s.customRows.length) {
            if (nextRounds < s.customRows.length) {
              s.customRows = s.customRows.slice(0, nextRounds);
            } else {
              while (s.customRows.length < nextRounds) {
                var last = s.customRows[s.customRows.length - 1];
                s.customRows.push({ hold: last.hold, rest: last.rest });
              }
            }
          }
        } else {
          s.customRows = null;
          if (key === "holdPct") s.holdPct = clamp(s.holdPct + delta, 30, 90);
          if (key === "restStart") s.restStart = clamp(s.restStart + delta, 30, 300);
          if (key === "stepSec") s.stepSec = clamp(s.stepSec + delta, state.tableType === "co2" ? 0 : 5, 45);
        }
        savePrefs();
        renderBreath();
      });
    });

    // ---------- 공용 숫자 키패드 시트 (테이블 셀 / 설정) ----------
    function renderNumPadHtml(opts) {
      var navHtml = opts.hasNav
        ? '<div class="numpad-nav">'
          + '<button type="button" class="numpad-nav-btn" id="npPrevBtn"' + (opts.canPrev ? "" : " disabled") + '>← 이전 칸</button>'
          + '<span class="numpad-nav-badge">' + esc(opts.badge || "") + '</span>'
          + '<button type="button" class="numpad-nav-btn" id="npNextBtn"' + (opts.canNext ? "" : " disabled") + '>다음 칸 →</button>'
          + '</div>'
        : (opts.badge ? '<div class="numpad-nav is-single"><span class="numpad-nav-badge">' + esc(opts.badge) + '</span></div>' : "");

      var stepsHtml = (opts.steps || []).map(function (d) {
        var label = (d > 0 ? "+" : "") + d + (opts.stepUnit || "");
        return '<button type="button" class="numpad-step-pill" data-np-step="' + d + '">' + label + '</button>';
      }).join("");

      var batchHtml = opts.batchLabel
        ? '<button type="button" class="btn-ghost numpad-batch-btn" id="npBatchBtn">' + esc(opts.batchLabel) + '</button>'
        : "";

      var deleteRoundHtml = opts.canDeleteRound
        ? '<button type="button" class="btn-ghost danger numpad-del-round-btn" id="npDelRoundBtn">이 라운드 삭제</button>'
        : "";

      return '<div class="numpad-sheet">'
        + navHtml
        + '<div class="numpad-display">'
        +   '<div class="numpad-val" id="npDisplay">' + esc(opts.display) + '</div>'
        +   '<div class="numpad-sub" id="npSub">' + esc(opts.sub || "") + '</div>'
        + '</div>'
        + (stepsHtml ? '<div class="numpad-steps">' + stepsHtml + '</div>' : "")
        + '<div class="numpad-grid" id="npGrid">'
        +   '<button type="button" class="numpad-key" data-np-key="1">1</button>'
        +   '<button type="button" class="numpad-key" data-np-key="2">2</button>'
        +   '<button type="button" class="numpad-key" data-np-key="3">3</button>'
        +   '<button type="button" class="numpad-key" data-np-key="4">4</button>'
        +   '<button type="button" class="numpad-key" data-np-key="5">5</button>'
        +   '<button type="button" class="numpad-key" data-np-key="6">6</button>'
        +   '<button type="button" class="numpad-key" data-np-key="7">7</button>'
        +   '<button type="button" class="numpad-key" data-np-key="8">8</button>'
        +   '<button type="button" class="numpad-key" data-np-key="9">9</button>'
        +   '<button type="button" class="numpad-key is-fn" data-np-key="clear">C</button>'
        +   '<button type="button" class="numpad-key" data-np-key="0">0</button>'
        +   '<button type="button" class="numpad-key is-fn" data-np-key="back" aria-label="지우기">⌫</button>'
        + '</div>'
        + (batchHtml || deleteRoundHtml ? '<div class="numpad-extra">' + batchHtml + deleteRoundHtml + '</div>' : "")
        + '<div class="numpad-actions">'
        +   '<button type="button" class="btn-ghost" id="npCancelBtn">취소</button>'
        +   '<button type="button" class="btn-primary" id="npSaveBtn">적용</button>'
        + '</div>'
        + '</div>';
    }

    function openTableCellEditor(idx, field) {
      var table = buildTable();
      if (!table[idx]) return;
      var s = currentSettings();
      var curSec = table[idx][field];
      var digitBuf = ""; // empty means untouched until user types a digit
      var curVal = curSec;
      var fieldLabel = field === "hold" ? "숨참기" : "휴식";
      var typeBadge = (state.tableType === "co2" ? "CO2" : "O2") + " · " + table.length + "라운드";
      var canPrev = !(idx === 0 && field === "hold");
      var canNext = !(idx === table.length - 1 && field === "rest");

      openSheet((idx + 1) + "라운드 · " + fieldLabel, renderNumPadHtml({
        hasNav: true,
        canPrev: canPrev,
        canNext: canNext,
        badge: typeBadge,
        display: fmt(curVal),
        sub: curVal + "초 · 5초 ~ 15분 (예: 1 1 5 → 1:15)",
        steps: [-30, -10, -5, 5, 10, 30],
        stepUnit: "초",
        batchLabel: "모든 라운드 " + fieldLabel + "에 적용",
        canDeleteRound: table.length > 3
      }));

      var dispEl = $("#npDisplay");
      var subEl = $("#npSub");

      function updateDisplay() {
        if (dispEl) dispEl.textContent = fmt(curVal);
        if (subEl) {
          var invalid = curVal < 5 || curVal > 900;
          subEl.textContent = curVal + "초" + (invalid ? " (5초 ~ 15분 사이로 맞춰주세요)" : " · 5초 ~ 15분");
          subEl.classList.toggle("is-warn", invalid);
        }
      }

      function commitCurrent(closeAfter) {
        if (curVal < 5 || curVal > 900) {
          toast("5초 ~ 15분 사이로 입력해 주세요.");
          return false;
        }
        if (!s.customRows || !s.customRows.length) {
          s.customRows = table.map(function (r) { return { hold: r.hold, rest: r.rest }; });
        }
        s.customRows[idx][field] = clamp(curVal, 5, 900);
        s.rounds = s.customRows.length;
        savePrefs();
        renderBreath();
        if (closeAfter) closeSheet();
        return true;
      }

      function handleKey(k) {
        if (k === "clear") {
          digitBuf = "";
          curVal = 0;
          updateDisplay();
          return;
        }
        if (k === "back") {
          if (!digitBuf) {
            // Convert current value into digits first so backspace edits naturally
            var m = Math.floor(curVal / 60);
            var sc = curVal % 60;
            digitBuf = (m > 0 ? String(m) + pad2(sc) : String(sc)).replace(/^0+/, "");
          }
          digitBuf = digitBuf.slice(0, -1);
        } else if (/^\d$/.test(k)) {
          if (digitBuf.length >= 4) digitBuf = digitBuf.slice(1);
          digitBuf += k;
          digitBuf = digitBuf.replace(/^0+(?=\d)/, "");
        }
        if (!digitBuf) {
          curVal = 0;
        } else if (digitBuf.length <= 2) {
          curVal = parseInt(digitBuf, 10);
        } else {
          var mins = parseInt(digitBuf.slice(0, -2), 10);
          var secs = parseInt(digitBuf.slice(-2), 10);
          curVal = mins * 60 + secs;
        }
        updateDisplay();
      }

      sheetBodyEl.addEventListener("click", function (ev) {
        var keyBtn = ev.target.closest("[data-np-key]");
        if (keyBtn) {
          handleKey(keyBtn.getAttribute("data-np-key"));
          return;
        }
        var stepBtn = ev.target.closest("[data-np-step]");
        if (stepBtn) {
          digitBuf = "";
          curVal = clamp(curVal + parseInt(stepBtn.getAttribute("data-np-step"), 10), 5, 900);
          updateDisplay();
          return;
        }
        if (ev.target.closest("#npPrevBtn")) {
          if (!commitCurrent(false)) return;
          var prevIdx = field === "rest" ? idx : idx - 1;
          var prevField = field === "rest" ? "hold" : "rest";
          if (prevIdx >= 0) openTableCellEditor(prevIdx, prevField);
          return;
        }
        if (ev.target.closest("#npNextBtn")) {
          if (!commitCurrent(false)) return;
          var nextIdx = field === "hold" ? idx : idx + 1;
          var nextField = field === "hold" ? "rest" : "hold";
          if (nextIdx < table.length) openTableCellEditor(nextIdx, nextField);
          return;
        }
        if (ev.target.closest("#npBatchBtn")) {
          if (curVal < 5 || curVal > 900) {
            toast("5초 ~ 15분 사이로 입력해 주세요.");
            return;
          }
          if (!s.customRows || !s.customRows.length) {
            s.customRows = table.map(function (r) { return { hold: r.hold, rest: r.rest }; });
          }
          s.customRows.forEach(function (r) { r[field] = clamp(curVal, 5, 900); });
          s.rounds = s.customRows.length;
          savePrefs();
          renderBreath();
          closeSheet();
          toast("모든 라운드 " + fieldLabel + "을 " + fmt(curVal) + "로 맞췄어요.");
          return;
        }
        if (ev.target.closest("#npDelRoundBtn")) {
          if (table.length <= 3) return;
          if (!s.customRows || !s.customRows.length) {
            s.customRows = table.map(function (r) { return { hold: r.hold, rest: r.rest }; });
          }
          s.customRows.splice(idx, 1);
          s.rounds = s.customRows.length;
          savePrefs();
          renderBreath();
          closeSheet();
          toast((idx + 1) + "라운드를 삭제했어요.");
          return;
        }
        if (ev.target.closest("#npSaveBtn")) {
          commitCurrent(true);
          return;
        }
        if (ev.target.closest("#npCancelBtn")) {
          closeSheet();
        }
      });

      function onKeyDown(ev) {
        if (sheetEl.hidden) return;
        if (/^\d$/.test(ev.key)) { ev.preventDefault(); handleKey(ev.key); }
        else if (ev.key === "Backspace") { ev.preventDefault(); handleKey("back"); }
        else if (ev.key === "Enter") { ev.preventDefault(); commitCurrent(true); }
        else if (ev.key === "Escape") { ev.preventDefault(); closeSheet(); }
      }
      document.addEventListener("keydown", onKeyDown);
      sheetCleanupFn = function () { document.removeEventListener("keydown", onKeyDown); };
    }

    function openSettingEditor(key) {
      var s = currentSettings();
      var cfg = {
        rounds: {
          title: "라운드 수",
          badge: (state.tableType === "co2" ? "CO2" : "O2") + " 설정",
          val: s.customRows ? s.customRows.length : s.rounds,
          min: 3, max: 15,
          isTime: false,
          unit: "라운드",
          steps: [-2, -1, 1, 2],
          stepUnit: ""
        },
        holdPct: {
          title: "숨참기 (PB 대비 %)",
          badge: "PB " + fmt(prefs.pb) + " 기준",
          val: s.holdPct,
          min: 30, max: 90,
          isTime: false,
          unit: "%",
          steps: [-10, -5, 5, 10],
          stepUnit: "%"
        },
        restStart: {
          title: "휴식 시작 시간",
          badge: (state.tableType === "co2" ? "CO2" : "O2") + " 설정",
          val: s.restStart,
          min: 30, max: 300,
          isTime: true,
          unit: "초",
          steps: [-30, -15, -5, 5, 15, 30],
          stepUnit: "초"
        },
        stepSec: {
          title: state.tableType === "co2" ? "라운드마다 휴식 감소" : "라운드마다 숨참기 증가",
          badge: (state.tableType === "co2" ? "CO2" : "O2") + " 설정",
          val: s.stepSec,
          min: state.tableType === "co2" ? 0 : 5, max: 45,
          isTime: false,
          unit: "초",
          steps: [-10, -5, -1, 1, 5, 10],
          stepUnit: "초"
        }
      }[key];
      if (!cfg) return;

      var curVal = cfg.val;
      var digitBuf = "";

      function formatDisp(v) {
        if (cfg.isTime) return fmt(v);
        return v + cfg.unit;
      }
      function formatSub(v) {
        var rangeTxt = cfg.isTime
          ? (fmt(cfg.min) + " ~ " + fmt(cfg.max))
          : (cfg.min + cfg.unit + " ~ " + cfg.max + cfg.unit);
        if (key === "holdPct") {
          var sec = Math.max(5, Math.round(prefs.pb * v / 100));
          return "약 " + fmt(sec) + " · 허용 범위 " + rangeTxt;
        }
        return "허용 범위 " + rangeTxt;
      }

      openSheet(cfg.title, renderNumPadHtml({
        hasNav: false,
        badge: cfg.badge,
        display: formatDisp(curVal),
        sub: formatSub(curVal),
        steps: cfg.steps,
        stepUnit: cfg.stepUnit
      }));

      var dispEl = $("#npDisplay");
      var subEl = $("#npSub");

      function updateDisplay() {
        if (dispEl) dispEl.textContent = formatDisp(curVal);
        if (subEl) {
          var invalid = curVal < cfg.min || curVal > cfg.max;
          subEl.textContent = formatSub(curVal);
          subEl.classList.toggle("is-warn", invalid);
        }
      }

      function handleKey(k) {
        if (k === "clear") {
          digitBuf = "";
          curVal = 0;
          updateDisplay();
          return;
        }
        if (k === "back") {
          if (!digitBuf) {
            if (cfg.isTime) {
              var m = Math.floor(curVal / 60);
              var sc = curVal % 60;
              digitBuf = (m > 0 ? String(m) + pad2(sc) : String(sc)).replace(/^0+/, "");
            } else {
              digitBuf = String(curVal);
            }
          }
          digitBuf = digitBuf.slice(0, -1);
        } else if (/^\d$/.test(k)) {
          var maxLen = cfg.isTime ? 4 : 3;
          if (digitBuf.length >= maxLen) digitBuf = digitBuf.slice(1);
          digitBuf += k;
          digitBuf = digitBuf.replace(/^0+(?=\d)/, "");
        }
        if (!digitBuf) {
          curVal = 0;
        } else if (cfg.isTime) {
          if (digitBuf.length <= 2) curVal = parseInt(digitBuf, 10);
          else curVal = parseInt(digitBuf.slice(0, -2), 10) * 60 + parseInt(digitBuf.slice(-2), 10);
        } else {
          curVal = parseInt(digitBuf, 10);
        }
        updateDisplay();
      }

      function commitSetting() {
        var finalVal = clamp(curVal, cfg.min, cfg.max);
        if (key === "rounds") {
          s.rounds = finalVal;
          if (s.customRows && s.customRows.length) {
            if (finalVal < s.customRows.length) s.customRows = s.customRows.slice(0, finalVal);
            else while (s.customRows.length < finalVal) {
              var last = s.customRows[s.customRows.length - 1];
              s.customRows.push({ hold: last.hold, rest: last.rest });
            }
          }
        } else {
          s.customRows = null;
          if (key === "holdPct") s.holdPct = finalVal;
          if (key === "restStart") s.restStart = finalVal;
          if (key === "stepSec") s.stepSec = finalVal;
        }
        savePrefs();
        renderBreath();
        closeSheet();
      }

      sheetBodyEl.addEventListener("click", function (ev) {
        var keyBtn = ev.target.closest("[data-np-key]");
        if (keyBtn) {
          handleKey(keyBtn.getAttribute("data-np-key"));
          return;
        }
        var stepBtn = ev.target.closest("[data-np-step]");
        if (stepBtn) {
          digitBuf = "";
          curVal = clamp(curVal + parseInt(stepBtn.getAttribute("data-np-step"), 10), cfg.min, cfg.max);
          updateDisplay();
          return;
        }
        if (ev.target.closest("#npSaveBtn")) { commitSetting(); return; }
        if (ev.target.closest("#npCancelBtn")) { closeSheet(); }
      });

      function onKeyDown(ev) {
        if (sheetEl.hidden) return;
        if (/^\d$/.test(ev.key)) { ev.preventDefault(); handleKey(ev.key); }
        else if (ev.key === "Backspace") { ev.preventDefault(); handleKey("back"); }
        else if (ev.key === "Enter") { ev.preventDefault(); commitSetting(); }
        else if (ev.key === "Escape") { ev.preventDefault(); closeSheet(); }
      }
      document.addEventListener("keydown", onKeyDown);
      sheetCleanupFn = function () { document.removeEventListener("keydown", onKeyDown); };
    }

    // 테이블 설정 숫자 직접 클릭해서 수정
    var tableSettingsEl = $("#tableSettings");
    if (tableSettingsEl) {
      tableSettingsEl.addEventListener("click", function (e) {
        var outEl = e.target.closest("[data-edit-setting]");
        if (outEl) openSettingEditor(outEl.getAttribute("data-edit-setting"));
      });
    }

    // 테이블 숫자 직접 클릭해서 수정 & 라운드 추가
    tablePreviewEl.addEventListener("click", function (e) {
      var addBtn = e.target.closest("#addTableRoundBtn");
      if (addBtn) {
        var table = buildTable();
        if (table.length >= 15) return;
        var s = currentSettings();
        if (!s.customRows || !s.customRows.length) {
          s.customRows = table.map(function (r) { return { hold: r.hold, rest: r.rest }; });
        }
        var last = s.customRows[s.customRows.length - 1];
        s.customRows.push({ hold: last.hold, rest: last.rest });
        s.rounds = s.customRows.length;
        savePrefs();
        renderBreath();
        return;
      }
      var btn = e.target.closest(".cell-btn");
      if (!btn) return;
      var idx = parseInt(btn.getAttribute("data-idx"), 10);
      var field = btn.getAttribute("data-field");
      openTableCellEditor(idx, field);
    });

    var resetCustomBtn = $("#resetCustomTableBtn");
    if (resetCustomBtn) {
      resetCustomBtn.addEventListener("click", function () {
        var s = currentSettings();
        s.customRows = null;
        s.rounds = clamp(s.rounds, 3, 12);
        savePrefs();
        renderBreath();
        toast("자동 계산 테이블로 초기화했어요.");
      });
    }

    // 타이머
    $("#startBtn").addEventListener("click", function () {
      startTimer();
    });
    $("#timerClose").addEventListener("click", closeTimer);
    $("#timerToggle").addEventListener("click", function () {
      if (timer.finished) { startTimer(); return; }
      if (timer.running) pauseTimer();
      else resumeTimer();
    });
    $("#timerReset").addEventListener("click", resetTimer);

    if (ringWrapEl) {
      var ringDragging = false;
      function scrubRingFromPointer(e) {
        if (timer.finished) return;
        var ph = timer.phases[timer.idx];
        if (!ph || !ph.sec) return;
        var rect = ringWrapEl.getBoundingClientRect();
        var dx = e.clientX - (rect.left + rect.width / 2);
        var dy = e.clientY - (rect.top + rect.height / 2);
        var dist = Math.hypot(dx, dy);
        if (!ringDragging && dist < rect.width * 0.18) return;
        var angle = Math.atan2(dx, -dy);
        if (angle < 0) angle += 2 * Math.PI;
        var elapsedFrac = clamp(angle / (2 * Math.PI), 0, 0.995);
        var newRem = Math.max(0.5, ph.sec * (1 - elapsedFrac));
        timer.remaining = newRem;
        timer.phaseEnd = Date.now() + newRem * 1000;
        timer.lastBeep = -1;
        timer.lastSpoken = -1;
        timer.lastShown = -1;
        updateTimerUI(true);
      }
      ringWrapEl.addEventListener("pointerdown", function (e) {
        if (timer.finished) return;
        var rect = ringWrapEl.getBoundingClientRect();
        var dist = Math.hypot(e.clientX - (rect.left + rect.width / 2), e.clientY - (rect.top + rect.height / 2));
        if (dist < rect.width * 0.18) return;
        ringDragging = true;
        if (ringWrapEl.setPointerCapture) ringWrapEl.setPointerCapture(e.pointerId);
        scrubRingFromPointer(e);
      });
      ringWrapEl.addEventListener("pointermove", function (e) {
        if (!ringDragging) return;
        scrubRingFromPointer(e);
      });
      function stopRingDrag() { ringDragging = false; }
      ringWrapEl.addEventListener("pointerup", stopRingDrag);
      ringWrapEl.addEventListener("pointercancel", stopRingDrag);
    }
    $("#timerSkip").addEventListener("click", function () {
      if (timer.finished) return;
      if (!timer.running && !timer.paused) { toast("먼저 재생해 주세요."); return; }
      cancelAnimationFrame(timer.raf);
      timer.remaining = Math.max(0, timer.remaining);
      timer.phaseEnd = Date.now();
      advancePhase(Date.now(), true);
    });
    $("#timerMute").addEventListener("click", toggleMute);
    timer.muted = !!prefs.muted;
    setUse(timerMuteEl, timer.muted ? "i-mute" : "i-volume");

    // 기록
    $("#historyList").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-hid]");
      if (!btn) return;
      var id = btn.getAttribute("data-hid");
      if (!window.confirm("이 기록을 삭제할까요?")) return;
      var list = lsGet("sfd.history", []);
      list = Array.isArray(list) ? list.filter(function (h) { return h.id !== id; }) : [];
      pSet("sfd.history", list);
      renderHistory();
    });
    $("#clearHistoryBtn").addEventListener("click", function () {
      if (!state.history.length) { toast("삭제할 기록이 없어요."); return; }
      if (!window.confirm("훈련 기록을 모두 삭제할까요?")) return;
      pSet("sfd.history", []);
      renderHistory();
      toast("기록을 모두 지웠어요.");
    });

    // 캘린더
    $("#prevMonth").addEventListener("click", function () { shiftMonth(-1); });
    $("#nextMonth").addEventListener("click", function () { shiftMonth(1); });
    $("#todayBtn").addEventListener("click", function () {
      var t = new Date();
      state.viewMonth = new Date(t.getFullYear(), t.getMonth(), 1);
      state.selected = todayKey();
      refreshScheduleViews();
    });
    calGridEl.addEventListener("click", function (e) {
      var cell = e.target.closest("[data-key]");
      if (!cell) return;
      var key = cell.getAttribute("data-key");
      var wasSelected = state.selected === key;
      state.selected = key;
      refreshScheduleViews();
      if (state.isAdmin && wasSelected) {
        var list = eventsOn(key);
        if (list.length === 1) openScheduleForm(list[0]);
        else if (list.length === 0) openScheduleForm(null);
      }
    });
    addScheduleBtn.addEventListener("click", function () { openScheduleForm(null); });
    if (mtListEl) {
      mtListEl.addEventListener("click", function (e) {
        var row = e.target.closest("[data-mt-id]");
        if (!row) return;
        var key = row.getAttribute("data-key");
        if (!key) return;
        var d = keyToDate(key);
        state.viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
        state.selected = key;
        refreshScheduleViews();
        if (dayLabelEl) dayLabelEl.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    dayListEl.addEventListener("click", async function (e) {
      var btn = e.target.closest("[data-act]");
      if (btn) {
        var id = btn.getAttribute("data-id");
        var item = state.schedules.filter(function (s) { return s.id === id; })[0];
        if (!item) return;
        var act = btn.getAttribute("data-act");
        if (act === "edit") { openScheduleForm(item); return; }
        if (act === "signup") { startSignup(item); return; }
        if (act === "cancel") { startCancel(item, myUserId(), String(prefs.nickname || "").trim()); return; }
        if (act === "cancel-user") {
          startCancel(item, btn.getAttribute("data-user"), btn.getAttribute("data-name"));
          return;
        }
        if (act === "ds-link") { dsOpenLinkSheet(item); return; }
        if (act === "ds-status") { dsOpenStatusSheet(item); return; }
        if (act === "ds-preview") {
          var pvRes = dsReservationBySchedule(item.id);
          if (pvRes) dsOpenPledge({ res: pvRes, schedule: item }, { preview: true });
          return;
        }
        if (act === "ds-write") {
          var dsRes = dsReservationBySchedule(item.id);
          if (dsRes) {
            ds.opened[dsRes.rez_id] = 1;
            dsOpenPledge({ res: dsRes, schedule: item });
          }
          return;
        }
        if (act === "chat") { openSessionChat(item); return; }
        if (act === "del") {
          if (!window.confirm("'" + item.title + "' 수업을 삭제할까요?")) return;
          try {
            await deleteScheduleRecord(id);
            toast("수업을 삭제했어요.");
          } catch (err) {
            console.error(err);
            toast("삭제하지 못했어요: " + (err.message || "오류"));
          }
        }
        return;
      }
      var card = e.target.closest(".event-card[data-id]");
      if (!card) return;
      var cardId = card.getAttribute("data-id");
      var cardItem = state.schedules.filter(function (s) { return s.id === cardId; })[0];
      if (cardItem && state.isAdmin) openScheduleForm(cardItem);
    });

    // 프로필 만들기
    var profileCollapsibleEl = $("#profileCollapsible");
    var profileCardEl = $("#profileCard");
    var profileFabBtn = $("#profileFabBtn");
    var profileNickEl = $("#profileNickname");
    var profileBioEl = $("#profileBio");
    var profileAvatarPreviewEl = $("#profileAvatarPreview");
    var profilePhotoInputEl = $("#profilePhotoInput");
    var profilePhotoClearBtn = $("#profilePhotoClearBtn");
    var profileBodyEl = $("#profileBody");
    var profileToggleBtn = $("#profileToggleBtn");
    var profileExpanded = false;

    function renderProfileCard() {
      if (!profileNickEl) return;
      profileNickEl.value = prefs.nickname || "";
      profileBioEl.value = prefs.bio || "";
      if (prefs.avatar) {
        profileAvatarPreviewEl.innerHTML = '<img src="' + esc(prefs.avatar) + '" alt="내 프로필 사진">';
        profilePhotoClearBtn.hidden = false;
      } else {
        profileAvatarPreviewEl.textContent = "+";
        profilePhotoClearBtn.hidden = true;
      }
      if (profileCollapsibleEl) profileCollapsibleEl.classList.toggle("is-open", profileExpanded);
      if (profileCardEl) profileCardEl.hidden = false;
      if (profileBodyEl) profileBodyEl.hidden = false;
      if (profileToggleBtn) profileToggleBtn.textContent = "접기";
      if (profileFabBtn) {
        profileFabBtn.textContent = "프로필 만들기";
        profileFabBtn.classList.toggle("is-open", profileExpanded);
        profileFabBtn.setAttribute("aria-expanded", profileExpanded ? "true" : "false");
        profileFabBtn.title = profileExpanded ? "프로필 닫기" : "프로필 만들기";
      }
      if (!postNicknameEl.value.trim() && prefs.nickname) {
        postNicknameEl.value = prefs.nickname;
      }
    }
    renderProfileCard();

    if (profileFabBtn) {
      profileFabBtn.addEventListener("click", function () {
        profileExpanded = !profileExpanded;
        renderProfileCard();
      });
    }

    profileToggleBtn.addEventListener("click", function () {
      profileExpanded = false;
      renderProfileCard();
    });

    function openPhotoCropSheet(img) {
      var viewSize = 220;
      var baseScale = Math.max(viewSize / img.width, viewSize / img.height);
      var zoom = 1;
      var offsetX = 0;
      var offsetY = 0;

      openSheet("프로필 사진 조절",
        '<div class="crop-wrap">'
        + '<div class="crop-viewport" id="cropViewport"><img id="cropImg" alt="자르기 미리보기"></div>'
        + '<p class="crop-hint">사진을 드래그해 위치를 맞추고 슬라이더로 크기를 조절하세요.</p>'
        + '<div class="crop-zoom-row"><span>작게</span><input type="range" id="cropZoom" min="1" max="3" step="0.02" value="1"><span>크게</span></div>'
        + '</div>'
        + '<div class="form-actions">'
        + '<button type="button" class="btn-ghost" id="cropCancelBtn">취소</button>'
        + '<button type="button" class="btn-primary" id="cropApplyBtn" style="flex:1">이대로 저장</button>'
        + '</div>'
      );

      var vp = $("#cropViewport");
      var cropImg = $("#cropImg");
      var zoomEl = $("#cropZoom");
      cropImg.src = img.src;
      cropImg.style.width = img.width + "px";
      cropImg.style.height = img.height + "px";

      function clampOffsets() {
        var s = baseScale * zoom;
        var maxX = Math.max(0, (img.width * s - viewSize) / 2);
        var maxY = Math.max(0, (img.height * s - viewSize) / 2);
        offsetX = Math.max(-maxX, Math.min(maxX, offsetX));
        offsetY = Math.max(-maxY, Math.min(maxY, offsetY));
      }

      function renderCrop() {
        clampOffsets();
        var s = baseScale * zoom;
        cropImg.style.transform = "translate(-50%, -50%) translate(" + offsetX + "px, " + offsetY + "px) scale(" + s + ")";
      }
      renderCrop();

      zoomEl.addEventListener("input", function () {
        zoom = parseFloat(zoomEl.value) || 1;
        renderCrop();
      });

      var dragging = false;
      var startX = 0;
      var startY = 0;
      var origX = 0;
      var origY = 0;

      vp.addEventListener("pointerdown", function (e) {
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        origX = offsetX;
        origY = offsetY;
        if (vp.setPointerCapture) vp.setPointerCapture(e.pointerId);
      });
      vp.addEventListener("pointermove", function (e) {
        if (!dragging) return;
        offsetX = origX + (e.clientX - startX);
        offsetY = origY + (e.clientY - startY);
        renderCrop();
      });
      function endDrag() { dragging = false; }
      vp.addEventListener("pointerup", endDrag);
      vp.addEventListener("pointercancel", endDrag);

      $("#cropCancelBtn").addEventListener("click", closeSheet);
      $("#cropApplyBtn").addEventListener("click", function () {
        var outSize = 240;
        var canvas = document.createElement("canvas");
        canvas.width = outSize;
        canvas.height = outSize;
        var ctx = canvas.getContext("2d");
        var s = baseScale * zoom;
        var ratio = outSize / viewSize;
        ctx.fillStyle = "#14171d";
        ctx.fillRect(0, 0, outSize, outSize);
        ctx.save();
        ctx.translate(outSize / 2 + offsetX * ratio, outSize / 2 + offsetY * ratio);
        ctx.scale(s * ratio, s * ratio);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        ctx.restore();
        prefs.avatar = canvas.toDataURL("image/jpeg", 0.85);
        savePrefs();
        renderProfileCard();
        closeSheet();
        toast("프로필 사진을 등록했어요.");
        syncProfileAvatarToPosts(prefs.avatar).catch(function () {});
      });
    }

    profilePhotoInputEl.addEventListener("change", function () {
      var file = profilePhotoInputEl.files && profilePhotoInputEl.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        var img = new Image();
        img.onload = function () {
          openPhotoCropSheet(img);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
      profilePhotoInputEl.value = "";
    });

    profilePhotoClearBtn.addEventListener("click", function () {
      prefs.avatar = "";
      savePrefs();
      renderProfileCard();
      toast("프로필 사진을 지웠어요.");
      syncProfileAvatarToPosts("").catch(function () {});
    });

    $("#profileSaveBtn").addEventListener("click", function () {
      var nick = profileNickEl.value.trim();
      var bio = profileBioEl.value.trim();
      prefs.nickname = nick;
      prefs.bio = bio;
      savePrefs();
      postNicknameEl.value = nick;
      profileExpanded = false;
      renderProfileCard();
      toast("프로필을 저장했어요.");
      syncProfileAvatarToPosts(prefs.avatar || "").catch(function () {});
    });

    // 버디 작성
    postNicknameEl.value = prefs.nickname || "";
    postPoolEl.addEventListener("change", function () {
      var isCustom = postPoolEl.value === "기타";
      postPoolCustomEl.hidden = !isCustom;
      if (isCustom) {
        postPoolCustomEl.focus();
      } else {
        postPoolCustomEl.value = "";
      }
    });
    postContentEl.addEventListener("input", function () {
      postContentEl.style.height = "auto";
      postContentEl.style.height = Math.min(postContentEl.scrollHeight, 120) + "px";
    });
    postContentEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        postFormEl.requestSubmit ? postFormEl.requestSubmit() : postFormEl.dispatchEvent(new Event("submit", { cancelable: true }));
      }
    });
    postFormEl.addEventListener("submit", async function (e) {
      e.preventDefault();
      var content = postContentEl.value.trim();
      if (!content) { toast("한 줄 내용을 입력해 주세요."); return; }
      var poolVal = postPoolEl.value;
      if (poolVal === "기타") {
        poolVal = postPoolCustomEl.value.trim();
        if (!poolVal) {
          toast("장소를 직접 입력해 주세요.");
          postPoolCustomEl.focus();
          return;
        }
      }
      var nick = postNicknameEl.value.trim() || prefs.nickname || "익명";
      prefs.nickname = nick === "익명" ? prefs.nickname : nick;
      savePrefs();

      var payload = {
        nickname: nick,
        content: content,
        tag_date: postDateEl.value || null,
        tag_pool: poolVal || null,
        avatar_url: prefs.avatar || null
      };

      var btn = postFormEl.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        await addPostRecord(payload);
        postContentEl.value = "";
        postContentEl.style.height = "auto";
        postDateEl.value = "";
        postPoolEl.value = "";
        postPoolCustomEl.value = "";
        postPoolCustomEl.hidden = true;
        renderPosts();
        toast("버디 글을 올렸어요.");
      } catch (err) {
        console.error(err);
        toast("글을 올리지 못했어요: " + (err.message || "오류"));
      } finally {
        btn.disabled = false;
      }
    });

    // 버디 피드
    postListEl.addEventListener("click", async function (e) {
      var btn = e.target.closest("[data-act]");
      if (!btn) return;
      var act = btn.getAttribute("data-act");
      var id = btn.getAttribute("data-id");

      if (act === "full-nick") {
        btn.classList.toggle("is-expanded");
        return;
      }

      if (act === "toggle") {
        state.openComments[id] = !state.openComments[id];
        renderPosts();
        return;
      }

      if (act === "view-avatar") {
        var post = state.posts.filter(function (p) { return p.id === id; })[0];
        if (post && post.avatar_url) {
          $("#lightboxImg").src = post.avatar_url;
          $("#lightboxName").textContent = post.nickname || "익명";
          $("#photoLightbox").hidden = false;
        }
        return;
      }

      if (act === "edit-post") {
        var target = state.posts.filter(function (p) { return p.id === id; })[0];
        if (target) openPostEditSheet(target);
        return;
      }

      if (act === "del-post") {
        if (!window.confirm("이 글을 삭제할까요?")) return;
        try { await deletePostRecord(id); toast("글을 삭제했어요."); }
        catch (err) { toast("삭제하지 못했어요: " + (err.message || "오류")); }
        return;
      }

      if (act === "del-comment") {
        if (!window.confirm("이 댓글을 삭제할까요?")) return;
        try { await deleteCommentRecord(id); toast("댓글을 삭제했어요."); }
        catch (err) { toast("삭제하지 못했어요: " + (err.message || "오류")); }
      }
    });

    postListEl.addEventListener("submit", async function (e) {
      var form = e.target.closest(".comment-form");
      if (!form) return;
      e.preventDefault();
      var postId = form.getAttribute("data-post");
      var nameInput = form.querySelector("input.name");
      var textInput = form.querySelector("input.text");
      var nickname = (nameInput.value || "").trim() || "익명";
      var text = (textInput.value || "").trim();
      if (!text) { toast("댓글을 입력해 주세요."); return; }

      prefs.nickname = nickname;
      savePrefs();
      var submitBtn = form.querySelector("button[type=submit]");
      submitBtn.disabled = true;
      try {
        await addCommentRecord({ post_id: postId, nickname: nickname, content: text });
        state.openComments[postId] = true;
        renderPosts();
      } catch (err) {
        console.error(err);
        toast("댓글을 남기지 못했어요: " + (err.message || "오류"));
        submitBtn.disabled = false;
      }
    });

    var buddyFilterSeg = $("#buddyFilterSeg");
    if (buddyFilterSeg) {
      buddyFilterSeg.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-buddy-filter]");
        if (!btn) return;
        state.buddyFilter = btn.getAttribute("data-buddy-filter");
        $$(".buddy-filter-btn", buddyFilterSeg).forEach(function (b) {
          var on = b === btn;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        });
        renderPosts();
      });
    }

    $("#refreshPostsBtn").addEventListener("click", async function () {
      try {
        await refreshPosts();
        toast("새로 불러왔어요.");
      } catch (err) {
        toast("불러오지 못했어요: " + (err.message || "오류"));
      }
    });

    $("#photoLightbox").addEventListener("click", function (e) {
      if (e.target.id === "photoLightbox" || e.target.id === "lightboxImg" || e.target.closest("#lightboxClose")) {
        $("#photoLightbox").hidden = true;
      }
    });

    // 가상 키보드 높이 및 입력 포커스 위치 자동 보정
    (function setupKeyboardViewport() {
      var root = document.documentElement;
      function updateVV() {
        var vv = window.visualViewport;
        if (!vv) return;
        var kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        root.style.setProperty("--kb-offset", kb + "px");
        root.style.setProperty("--vv-height", Math.round(vv.height) + "px");
      }
      if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", updateVV);
        window.visualViewport.addEventListener("scroll", updateVV);
        updateVV();
      }
      function ensureVisible(target) {
        if (!target || !target.matches("input, textarea, select")) return;
        setTimeout(function () {
          try {
            target.scrollIntoView({ block: "center", behavior: "smooth" });
          } catch (e) { /* ignore */ }
        }, 120);
      }
      document.addEventListener("focusin", function (e) { ensureVisible(e.target); });
      document.addEventListener("input", function (e) {
        if (e.target && e.target.matches("textarea, input")) {
          var rect = e.target.getBoundingClientRect();
          var vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          if (rect.bottom > vh - 16 || rect.top < 56) {
            ensureVisible(e.target);
          }
        }
      });
    })();

    // 공용 시트
    $("#sheetClose").addEventListener("click", closeSheet);
    var pledgeCloseBtn = $("#pledgeCloseBtn");
    if (pledgeCloseBtn) pledgeCloseBtn.addEventListener("click", dsClosePledge);
    backdropEl.addEventListener("click", closeSheet);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (chat.open) { closeChat(); return; }
        if (!sheetEl.hidden) closeSheet();
      }
    });

    // 화면 복귀 시 화면 켜짐 유지 재요청
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && timer.running) requestWake();
    });
  }

  // =========================================================
  //  압력 확인 · EZEQ 블루투스 압력계
  // =========================================================
  var EQ_STORE = "sfd.eq";
  var EQ_UNITS = ["mbar", "kPa", "cmH₂O", "m"];

  // EZEQ는 GATT UUID가 공개되어 있지 않아, 압력계·BLE 모듈에서 흔히 쓰는
  // 서비스 UUID를 폭넓게 등록합니다. (Generic Access/Attribute 0x1800·0x1801은
  // 브라우저가 차단 목록으로 막아 요청 자체가 거부되므로 넣지 않습니다.)
  var EQ_SERVICE_UUIDS = (function () {
    var list = [
      // Nordic UART
      "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
      "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
      "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
      // HM-10 / TI CC254x
      "0000ffe0-0000-1000-8000-00805f9b34fb",
      "0000ffe1-0000-1000-8000-00805f9b34fb",
      "0000ffe4-0000-1000-8000-00805f9b34fb",
      "0000ffe5-0000-1000-8000-00805f9b34fb",
      "0000ffe9-0000-1000-8000-00805f9b34fb",
      // Microchip / ISSC
      "49535343-fe7d-4ae5-8fa9-9fafd205e455",
      "49535343-8841-43f4-a8d4-ecbe34729bb3",
      "49535343-1e4d-4bd9-ba61-23c647249616",
      // 표준 서비스 (기기 정보 · 배터리 · 환경 센서 · 체중계)
      "0000180a-0000-1000-8000-00805f9b34fb",
      "0000180f-0000-1000-8000-00805f9b34fb",
      "0000181a-0000-1000-8000-00805f9b34fb",
      "0000181c-0000-1000-8000-00805f9b34fb",
      "0000181d-0000-1000-8000-00805f9b34fb",
      // 커스텀 벤더 대역 (압력계·저울·UART 모듈에서 흔한 대역)
      "0000fff0-0000-1000-8000-00805f9b34fb",
      "0000fff1-0000-1000-8000-00805f9b34fb",
      "0000fff2-0000-1000-8000-00805f9b34fb",
      "0000fff3-0000-1000-8000-00805f9b34fb",
      "0000fff4-0000-1000-8000-00805f9b34fb",
      "0000fff5-0000-1000-8000-00805f9b34fb",
      "0000fff6-0000-1000-8000-00805f9b34fb",
      "0000fff7-0000-1000-8000-00805f9b34fb",
      "0000fff8-0000-1000-8000-00805f9b34fb",
      "0000fff9-0000-1000-8000-00805f9b34fb",
      "0000ffa0-0000-1000-8000-00805f9b34fb",
      "0000ffa1-0000-1000-8000-00805f9b34fb",
      "0000ffb0-0000-1000-8000-00805f9b34fb",
      "0000ffb1-0000-1000-8000-00805f9b34fb",
      "0000ff00-0000-1000-8000-00805f9b34fb",
      "0000ff01-0000-1000-8000-00805f9b34fb",
      "0000ff02-0000-1000-8000-00805f9b34fb",
      "0000ff10-0000-1000-8000-00805f9b34fb",
      "0000ff11-0000-1000-8000-00805f9b34fb",
      "0000fee0-0000-1000-8000-00805f9b34fb",
      "0000fee1-0000-1000-8000-00805f9b34fb",
      "0000fee9-0000-1000-8000-00805f9b34fb",
      "0000fea0-0000-1000-8000-00805f9b34fb",
      "0000fea1-0000-1000-8000-00805f9b34fb",
      "0000ab00-0000-1000-8000-00805f9b34fb"
    ];
    return list.filter(function (u, i) { return list.indexOf(u) === i; });
  })();

  // 보안 오류가 났을 때 쓰는 최소 목록
  var EQ_MINIMAL_UUIDS = [
    "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
    "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
    "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
    "0000ffe0-0000-1000-8000-00805f9b34fb",
    "0000ffe1-0000-1000-8000-00805f9b34fb",
    "0000ffe4-0000-1000-8000-00805f9b34fb",
    "0000ffe5-0000-1000-8000-00805f9b34fb",
    "0000ffe9-0000-1000-8000-00805f9b34fb",
    "49535343-fe7d-4ae5-8fa9-9fafd205e455",
    "49535343-8841-43f4-a8d4-ecbe34729bb3",
    "49535343-1e4d-4bd9-ba61-23c647249616",
    "0000181a-0000-1000-8000-00805f9b34fb",
    "0000fff0-0000-1000-8000-00805f9b34fb",
    "0000fff1-0000-1000-8000-00805f9b34fb",
    "0000fff2-0000-1000-8000-00805f9b34fb",
    "0000ffb0-0000-1000-8000-00805f9b34fb",
    "0000ffb1-0000-1000-8000-00805f9b34fb",
    "0000ff00-0000-1000-8000-00805f9b34fb",
    "0000ff01-0000-1000-8000-00805f9b34fb"
  ];

  var eq = {
    open: false,
    supported: null,
    device: null,
    server: null,
    chars: [],
    hasNotify: false,
    packets: 0,
    lastAt: 0,
    lastCands: null,
    lastRead: null,
    lines: [],
    logTimer: null,
    unit: "mbar",
    parseMode: "auto",
    scale: 1,
    peakMbar: 0,
    currentMbar: 0,
    historyPushed: false,
    useMinimal: false,
    manualClose: false,
    demoTimer: null,
    demoPhase: 0,
    writers: [],
    writeTarget: "",
    writeMode: "auto",
    scan: null,
    lastHit: null,
    auto: null
  };

  function eqLoadPrefs() {
    var saved = lsGet(EQ_STORE, null);
    if (!saved || typeof saved !== "object") return;
    if (EQ_UNITS.indexOf(saved.unit) >= 0) eq.unit = saved.unit;
    if (saved.parseMode) eq.parseMode = saved.parseMode;
    if (saved.writeMode === "nr" || saved.writeMode === "resp") eq.writeMode = saved.writeMode;
    var sc = Number(saved.scale);
    if (sc > 0) eq.scale = sc;
  }

  function eqSavePrefs() {
    pSet(EQ_STORE, { unit: eq.unit, parseMode: eq.parseMode, scale: eq.scale, writeMode: eq.writeMode });
  }

  function eqClock(ms) {
    var d = new Date(ms || Date.now());
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()) + "." + ("00" + d.getMilliseconds()).slice(-3);
  }

  function eqShortUuid(uuid) {
    var u = String(uuid || "").toLowerCase();
    var m = u.match(/^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/);
    if (m) return "0x" + m[1];
    return u.length > 13 ? u.slice(0, 8) + "…" : u;
  }

  function eqToUnit(mbar, unit) {
    switch (unit) {
      case "kPa": return mbar / 10;
      case "cmH₂O": return mbar * 1.019716;
      case "m": return mbar / 100;
      default: return mbar;
    }
  }

  function eqFmt(v) {
    if (!isFinite(v)) return "—";
    if (Math.abs(v) >= 1000) return String(Math.round(v));
    return v.toFixed(1);
  }

  function eqNum(v) {
    if (!isFinite(v)) return "—";
    return String(Math.round(v * 1000) / 1000);
  }

  function eqBytes(dv) {
    try { return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength); }
    catch (e) { return new Uint8Array(0); }
  }

  function eqHex(bytes) {
    var cap = Math.min(bytes.length, 64);
    var out = [];
    for (var i = 0; i < cap; i++) out.push(("0" + bytes[i].toString(16)).slice(-2).toUpperCase());
    return out.join(" ") + (bytes.length > cap ? " …(" + bytes.length + "B)" : "");
  }

  function eqAscii(bytes) {
    var cap = Math.min(bytes.length, 64);
    var s = "";
    for (var i = 0; i < cap; i++) {
      var b = bytes[i];
      s += (b >= 32 && b <= 126) ? String.fromCharCode(b) : "·";
    }
    return s;
  }

  // 글자로 보이는 패킷인지 ("123\r\n" 같은 UART 형식) 판단합니다.
  function eqTextLike(bytes) {
    if (bytes.length < 3) return false;
    var printable = 0;
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if ((b >= 32 && b <= 126) || b === 13 || b === 10 || b === 9) printable++;
    }
    return printable / bytes.length >= 0.7;
  }

  // 한 패킷을 여러 규격으로 동시에 해석합니다.
  function eqCandidates(bytes, dv) {
    var out = [];
    var ascii = eqAscii(bytes);
    var m = ascii.match(/-?\d+(?:\.\d+)?/);
    if (m) out.push({ key: "ascii", label: "ASCII", value: parseFloat(m[0]), textLike: eqTextLike(bytes) });
    if (bytes.length >= 1) {
      out.push({ key: "u8", label: "uint8", value: bytes[0] });
      out.push({ key: "i8", label: "int8", value: dv.getInt8(0) });
    }
    if (bytes.length >= 2) {
      out.push({ key: "u16le", label: "uint16 LE", value: dv.getUint16(0, true) });
      out.push({ key: "u16be", label: "uint16 BE", value: dv.getUint16(0, false) });
      out.push({ key: "i16le", label: "int16 LE", value: dv.getInt16(0, true) });
      out.push({ key: "i16be", label: "int16 BE", value: dv.getInt16(0, false) });
    }
    if (bytes.length >= 4) {
      out.push({ key: "u32le", label: "uint32 LE", value: dv.getUint32(0, true) });
      out.push({ key: "u32be", label: "uint32 BE", value: dv.getUint32(0, false) });
      out.push({ key: "f32le", label: "float32 LE", value: dv.getFloat32(0, true) });
      out.push({ key: "f32be", label: "float32 BE", value: dv.getFloat32(0, false) });
    }
    return out;
  }

  function eqPickValue(cands, mode) {
    if (!cands || !cands.length) return null;
    if (mode && mode !== "auto") {
      for (var i = 0; i < cands.length; i++) if (cands[i].key === mode) return cands[i];
      return null;
    }
    // 1) ASCII 숫자 — 글자 패킷("123\r\n")일 때만 우선합니다.
    for (var a = 0; a < cands.length; a++) {
      if (cands[a].key === "ascii" && cands[a].textLike && isFinite(cands[a].value) && Math.abs(cands[a].value) < 100000) return cands[a];
    }
    // 2) 2바이트 정수 중 0~20000에서 가장 작은 값 (압력계의 흔한 형식)
    var pool = [];
    for (var b = 0; b < cands.length; b++) {
      var c = cands[b];
      if ((c.key === "u16le" || c.key === "u16be" || c.key === "i16le" || c.key === "i16be") &&
          c.value >= 0 && c.value <= 20000) pool.push(c);
    }
    if (pool.length) {
      pool.sort(function (x, y) { return x.value - y.value || (x.key === "u16le" ? -1 : 1); });
      return pool[0];
    }
    // 3) 4바이트 실수
    for (var f = 0; f < cands.length; f++) {
      if ((cands[f].key === "f32le" || cands[f].key === "f32be") && isFinite(cands[f].value) && Math.abs(cands[f].value) < 100000) return cands[f];
    }
    return cands[0] || null;
  }

  function eqCandSummary(cands, skipKey) {
    var parts = [];
    ["u16le", "u16be", "f32le", "ascii"].forEach(function (k) {
      if (k === skipKey) return;
      for (var i = 0; i < cands.length; i++) {
        if (cands[i].key === k) { parts.push(cands[i].label + " " + eqNum(cands[i].value)); return; }
      }
    });
    return parts.join(" · ");
  }

  function eqRenderValue(live) {
    var el = $("#eqValue");
    if (el) {
      el.textContent = eqFmt(eqToUnit(eq.currentMbar, eq.unit));
      el.classList.toggle("is-live", !!live && eq.currentMbar > 0);
    }
    var peak = $("#eqPeak");
    if (peak) peak.textContent = eqFmt(eqToUnit(eq.peakMbar, eq.unit));
    var bar = $("#eqBarFill");
    if (bar) {
      var ref = Math.max(eq.peakMbar * 1.15, 1);
      var pct = Math.max(0, Math.min(100, (eq.currentMbar / ref) * 100));
      bar.style.width = pct.toFixed(1) + "%";
    }
    var unitBtn = $("#eqUnitBtn");
    if (unitBtn) unitBtn.textContent = eq.unit;
    eqUpdatePacketMeta();
  }

  function eqUpdatePacketMeta() {
    var el = $("#eqPacketMeta");
    if (!el) return;
    if (!eq.packets) { el.textContent = "대기 중"; return; }
    el.textContent = "#" + eq.packets + " · " + eqClock(eq.lastAt).slice(0, 8);
  }

  function eqApplyPacket(cands) {
    var pick = eqPickValue(cands, eq.parseMode);
    if (!pick || !isFinite(pick.value)) return;
    var mbar = pick.value * eq.scale;
    eq.currentMbar = mbar;
    if (mbar > eq.peakMbar) eq.peakMbar = mbar;
    eqRenderValue(true);
  }

  function eqHandleValue(uuid, dv, kind) {
    var bytes = eqBytes(dv);
    if (!bytes.length) return;
    eq.packets++;
    eq.lastAt = Date.now();
    // 스캔·자동 탐색 중에 첫 수신 패킷이 오면 반응한 신호로 보고 바로 멈춥니다.
    if (kind !== "READ") {
      if (eq.scan) eqScanReact(uuid);
      else if (eq.auto) eqAutoReact();
    }
    var cands = eqCandidates(bytes, dv);
    eq.lastCands = cands;
    var pick = eqPickValue(cands, eq.parseMode);
    var summary = eqCandSummary(cands, pick ? pick.key : null);
    if (pick) summary = "→ " + pick.label + " " + eqNum(pick.value) + (summary ? " · 다른 해석 " + summary : "");
    eqLogLine(kind === "READ" ? "READ" : "DATA", kind === "READ" ? "읽기" : "수신",
      eqShortUuid(uuid), eqHex(bytes), eqAscii(bytes), summary);

    if (kind === "READ") {
      eq.lastRead = cands;
      return;
    }
    eq.hasNotify = true;
    eqApplyPacket(cands);
  }

  function eqReparseLast() {
    if (!eq.lastCands) return;
    eqApplyPacket(eq.lastCands);
  }

  // ---------- 로그 ----------
  function eqLogLine(tag, what, detail, hex, ascii, vals) {
    eq.lines.push({ t: Date.now(), tag: tag, what: what, detail: detail, hex: hex, ascii: ascii, vals: vals });
    if (eq.lines.length > 150) eq.lines.splice(0, eq.lines.length - 150);
    if (eq.logTimer) return;
    eq.logTimer = setTimeout(function () {
      eq.logTimer = null;
      eqRenderLog();
    }, 180);
  }

  function eqRenderLog() {
    var list = $("#eqLogList");
    if (!list) return;
    var meta = $("#eqLogMeta");
    if (meta) meta.textContent = String(eq.packets);
    // 로그를 접어 둔 동안에는 화면을 그리지 않습니다 (배터리·발열).
    var body = $("#eqLogBody");
    if (body && !body.classList.contains("is-open")) return;
    var frag = document.createDocumentFragment();
    eq.lines.slice().reverse().forEach(function (l) {
      var row = document.createElement("div");
      row.className = "eq-log-line";
      row.setAttribute("data-tag", l.tag);
      var head = document.createElement("div");
      var t = document.createElement("span");
      t.className = "eq-t";
      t.textContent = eqClock(l.t).slice(0, 8);
      var tag = document.createElement("span");
      tag.className = "eq-tag";
      tag.textContent = l.tag;
      head.appendChild(t);
      head.appendChild(tag);
      if (l.detail) {
        var id = document.createElement("span");
        id.className = "eq-id";
        id.textContent = l.detail;
        head.appendChild(id);
      }
      row.appendChild(head);
      if (l.hex) {
        var h = document.createElement("span");
        h.className = "eq-hex";
        h.textContent = l.hex;
        row.appendChild(h);
      }
      if (l.ascii) {
        var a = document.createElement("span");
        a.className = "eq-asc";
        a.textContent = l.ascii;
        row.appendChild(a);
      }
      if (l.vals) {
        var v = document.createElement("span");
        v.className = "eq-vals";
        v.textContent = l.vals;
        row.appendChild(v);
      }
      frag.appendChild(row);
    });
    list.textContent = "";
    list.appendChild(frag);
    var empty = $("#eqLogEmpty");
    if (empty) empty.hidden = eq.lines.length > 0;
  }

  function eqCopyText(text, okMsg) {
    var done = function () { toast(okMsg); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { eqFallbackCopy(text, done); });
    } else {
      eqFallbackCopy(text, done);
    }
  }

  function eqFallbackCopy(text, done) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      done();
    } catch (e) { toast("복사하지 못했어요"); }
  }

  function eqCopyLog() {
    if (!eq.lines.length) { toast("복사할 로그가 없어요"); return; }
    var text = eq.lines.map(function (l) {
      var s = eqClock(l.t) + " " + l.tag + " " + l.what;
      if (l.detail) s += " " + l.detail;
      if (l.hex) s += "\n  HEX " + l.hex;
      if (l.ascii) s += "\n  ASC " + l.ascii;
      if (l.vals) s += "\n  VAL " + l.vals;
      return s;
    }).join("\n");
    eqCopyText(text, "로그 " + eq.lines.length + "줄을 복사했어요");
  }

  // =========================================================
  //  명령 보내기 (Write) · fff2 같은 쓰기 특성으로 시작 신호 전송
  // =========================================================
  var EQ_WRITE_PRESETS = [
    { label: "01", kind: "hex", text: "01" },
    { label: "01 00", kind: "hex", text: "01 00" },
    { label: "AA 01", kind: "hex", text: "AA 01" },
    { label: "A0", kind: "hex", text: "A0" },
    { label: "START", kind: "ascii", text: "START\r\n" },
    { label: "AT", kind: "ascii", text: "AT\r\n" },
    { label: "1", kind: "ascii", text: "1" },
    { label: "S", kind: "ascii", text: "S" }
  ];
  var EQ_AUTO_INTERVAL = 600;

  function eqIsConnected() {
    return !!(eq.device && eq.device.gatt && eq.device.gatt.connected);
  }

  // "01 02" / "FF01" / "0x01, 0x02" 같은 입력을 바이트로 바꿉니다.
  function eqParseHex(text) {
    var cleaned = String(text || "").replace(/0x/gi, "").replace(/[\s,;:_-]/g, "");
    if (!cleaned || !/^[0-9a-f]+$/i.test(cleaned) || cleaned.length % 2) return null;
    var out = new Uint8Array(cleaned.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(cleaned.substr(i * 2, 2), 16);
    return out;
  }

  function eqAsciiBytes(text) {
    var s = String(text || "");
    if (typeof TextEncoder === "function") {
      try { return new TextEncoder().encode(s); } catch (e) { /* 아래로 */ }
    }
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }

  function eqPresetBytes(pr) {
    return pr.kind === "hex" ? eqParseHex(pr.text) : eqAsciiBytes(pr.text);
  }

  // writeWithoutResponse를 우선하고, 없으면 응답형 쓰기로 내려갑니다.
  function eqPickWriter() {
    if (!eq.writers.length) return null;
    if (eq.writeTarget) {
      for (var i = 0; i < eq.writers.length; i++) {
        if (eq.writers[i].uuid === eq.writeTarget) return eq.writers[i];
      }
    }
    for (var j = 0; j < eq.writers.length; j++) {
      if (eq.writers[j].writeNR) return eq.writers[j];
    }
    return eq.writers[0];
  }

  async function eqSendBytes(bytes, label, opts) {
    var quiet = !!(opts && opts.quiet);
    if (!bytes || !bytes.length) {
      if (!quiet) toast("보낼 데이터가 없어요");
      return false;
    }
    if (!eqIsConnected()) {
      if (!quiet) toast("먼저 압력계에 연결해 주세요");
      return false;
    }
    var w = eqPickWriter();
    if (!w) {
      if (!quiet) toast("쓰기 가능한 특성을 찾지 못했어요");
      return false;
    }
    var hex = eqHex(bytes);
    var ascii = eqAscii(bytes);
    var info = label ? "「" + label + "」 " + bytes.length + "B" : bytes.length + "B";
    var nr = (w.writeNR && typeof w.ch.writeValueWithoutResponse === "function")
      ? { name: "writeNR", call: function () { return w.ch.writeValueWithoutResponse(bytes); } } : null;
    var rsp = (w.write && typeof w.ch.writeValueWithResponse === "function")
      ? { name: "writeResp", call: function () { return w.ch.writeValueWithResponse(bytes); } } : null;
    var plain = (typeof w.ch.writeValue === "function")
      ? { name: "write", call: function () { return w.ch.writeValue(bytes); } } : null;
    var mode = eq.writeMode || "auto";
    var order = mode === "resp" ? [rsp, nr, plain] : mode === "nr" ? [nr, rsp, plain] : [nr, rsp, plain];
    var tries = order.filter(Boolean);
    if (!tries.length) {
      eqLogLine("ERR", "전송 실패", eqShortUuid(w.uuid) + " · 쓰기 메서드 없음", hex, ascii, info);
      if (!quiet) toast("이 특성으로는 보낼 수 없어요");
      return false;
    }
    if (!quiet && mode === "resp" && !rsp) {
      eqLogLine("TX", "안내", eqShortUuid(w.uuid) + " · writeResp 미지원 → 다른 방식으로 보냅니다");
    } else if (!quiet && mode === "nr" && !nr) {
      eqLogLine("TX", "안내", eqShortUuid(w.uuid) + " · writeNR 미지원 → 다른 방식으로 보냅니다");
    }
    var lastErr = null;
    for (var i = 0; i < tries.length; i++) {
      try {
        await tries[i].call();
        if (!quiet) eqLogLine("TX", "전송", eqShortUuid(w.uuid) + " · " + tries[i].name, hex, ascii, info);
        return true;
      } catch (err) {
        lastErr = err;
        eqLogLine("ERR", "전송 실패", eqShortUuid(w.uuid) + " · " + tries[i].name + " · " + (err && err.message || err), hex, ascii, info);
      }
    }
    if (!quiet) toast("명령을 보내지 못했어요: " + (lastErr && lastErr.message || lastErr));
    return false;
  }

  function eqSendPreset(index) {
    var pr = EQ_WRITE_PRESETS[index];
    if (!pr) return;
    eqSendBytes(eqPresetBytes(pr), pr.label);
  }

  function eqSendCustom() {
    var input = $("#eqWriteInput");
    var modeSel = $("#eqWriteModeSel");
    var text = input ? input.value : "";
    var mode = modeSel ? modeSel.value : "hex";
    if (!String(text).trim()) {
      toast("보낼 명령을 입력해 주세요");
      if (input) input.focus();
      return;
    }
    var bytes;
    if (mode === "ascii") {
      var crlf = $("#eqWriteCrlf");
      bytes = eqAsciiBytes(crlf && crlf.checked ? text + "\r\n" : text);
    } else {
      bytes = eqParseHex(text);
      if (!bytes) {
        toast("Hex 형식이 아니에요 · 예: 01 02 또는 FF01");
        if (input) input.focus();
        return;
      }
    }
    eqSendBytes(bytes, mode === "ascii" ? "ASCII 입력" : "Hex 입력");
  }

  // ---------- 쓰기 UI ----------
  function eqRenderWritePresets() {
    var wrap = $("#eqWritePresets");
    if (!wrap || wrap.childNodes.length) return;
    EQ_WRITE_PRESETS.forEach(function (pr, i) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "eq-write-btn";
      btn.setAttribute("data-preset", String(i));
      btn.textContent = pr.label;
      btn.title = (pr.kind === "hex" ? "Hex " : "ASCII ") + pr.text.replace(/\r/g, "\\r").replace(/\n/g, "\\n");
      wrap.appendChild(btn);
    });
  }

  function eqRenderWriteTargets() {
    var field = $("#eqWriteTargetField");
    var sel = $("#eqWriteTargetSel");
    if (!field || !sel) return;
    if (eq.writers.length <= 1) {
      field.hidden = true;
      eq.writeTarget = "";
      sel.textContent = "";
      return;
    }
    field.hidden = false;
    var keep = eq.writeTarget;
    sel.textContent = "";
    var autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "자동 (목록 첫 특성)";
    sel.appendChild(autoOpt);
    eq.writers.forEach(function (w) {
      var o = document.createElement("option");
      o.value = w.uuid;
      o.textContent = eqShortUuid(w.uuid) + " [" + w.flags + "]";
      sel.appendChild(o);
    });
    var found = false;
    for (var i = 0; i < eq.writers.length; i++) if (eq.writers[i].uuid === keep) found = true;
    eq.writeTarget = found ? keep : "";
    sel.value = eq.writeTarget;
  }

  function eqSyncWriteUI() {
    var connected = eqIsConnected();
    var can = connected && eq.writers.length > 0;
    var targetEl = $("#eqWriteTarget");
    if (targetEl) {
      if (!connected) {
        targetEl.textContent = "연결 안 됨";
        targetEl.classList.remove("is-on");
      } else if (!eq.writers.length) {
        targetEl.textContent = "쓰기 특성 없음";
        targetEl.classList.remove("is-on");
      } else {
        var w = eqPickWriter();
        targetEl.textContent = eqShortUuid(w.uuid) + " [" + w.flags + "]";
        targetEl.classList.add("is-on");
      }
    }
    $$("#eqWritePresets .eq-write-btn").forEach(function (b) { b.disabled = !can; });
    var sendBtn = $("#eqWriteSendBtn");
    if (sendBtn) sendBtn.disabled = !can;
    var autoBtn = $("#eqAutoBtn");
    if (autoBtn) {
      var running = !!eq.auto;
      autoBtn.textContent = running ? "탐색 중지" : "자동 신호 찾기";
      autoBtn.classList.toggle("is-on", running);
      autoBtn.disabled = !can && !running;
    }
    var scanning = !!eq.scan;
    ["#eqScanLowBtn", "#eqScanHighBtn", "#eqScanPresetBtn"].forEach(function (sel) {
      var b = $(sel);
      if (!b) return;
      var id = sel.replace("#eqScan", "").replace("Btn", "").toLowerCase();
      var mine = scanning && eq.scan.kind === id;
      b.classList.toggle("is-on", mine);
      b.textContent = mine ? "■ 중지" : (id === "low" ? "전반 0x00~7F" : id === "high" ? "후반 0x80~FF" : "확장 프리셋");
      b.disabled = !can && !scanning;
    });
    var methodSel = $("#eqWriteMethodSel");
    if (methodSel && methodSel.value !== (eq.writeMode || "auto")) methodSel.value = eq.writeMode || "auto";
    eqRenderWriteTargets();
  }

  function eqOpenLogBody() {
    var body = $("#eqLogBody");
    var toggle = $("#eqLogToggle");
    if (!body || body.classList.contains("is-open")) return;
    body.classList.add("is-open");
    if (toggle) toggle.setAttribute("aria-expanded", "true");
    eqRenderLog();
  }

  // ---------- 자동 시작 신호 탐색 ----------
  function eqAutoStart() {
    if (eq.auto) {
      eqAutoStop("사용자가 멈췄습니다");
      return;
    }
    if (!eqIsConnected()) {
      toast("먼저 압력계에 연결해 주세요");
      return;
    }
    if (!eqPickWriter()) {
      toast("쓰기 가능한 특성을 찾지 못했어요");
      return;
    }
    if (eq.scan) eqScanStop(null);
    eq.auto = { i: 0, lastLabel: "", lastPackets: eq.packets, timer: null };
    eqLogLine("AUTO", "탐색", "프리셋 " + EQ_WRITE_PRESETS.length + "개를 " + EQ_AUTO_INTERVAL + "ms 간격으로 보냅니다");
    eqSyncWriteUI();
    eqAutoStep();
  }

  function eqAutoStep() {
    var a = eq.auto;
    if (!a) return;
    if (!eqIsConnected()) {
      eqAutoStop("연결이 끊겼습니다");
      return;
    }
    if (a.i >= EQ_WRITE_PRESETS.length) {
      eqAutoStop("반응한 신호가 없습니다");
      return;
    }
    var pr = EQ_WRITE_PRESETS[a.i++];
    a.lastLabel = pr.label;
    a.lastPackets = eq.packets;
    eqSendBytes(eqPresetBytes(pr), pr.label);
    a.timer = setTimeout(eqAutoStep, EQ_AUTO_INTERVAL);
  }

  function eqAutoReact() {
    var a = eq.auto;
    if (!a) return;
    var label = a.lastLabel || "?";
    eqLogLine("AUTO", "반응", "「" + label + "」 신호에 데이터가 들어왔습니다 · 탐색을 멈춥니다");
    toast("반응한 신호 · " + label);
    eqAutoStop(null);
  }

  function eqAutoStop(reason) {
    var a = eq.auto;
    if (!a) return;
    if (a.timer) clearTimeout(a.timer);
    eq.auto = null;
    if (reason) {
      eqLogLine("AUTO", "정지", reason);
      toast("자동 신호 탐색 · " + reason);
    }
    eqSyncWriteUI();
  }

  // ---------- 1바이트 전체 신호 스캔 (v1.4.3) ----------
  // EZEQ2가 데이터를 약 9.6초 만에 끊기 때문에 스캔은 4~4.5초 안에 끝나야 합니다.
  // 128개 × 32ms ≈ 4.1초. 전송 한 번이 늦어 지연되면 다음 전송을 당겨 간격을 맞춥니다.
  var EQ_SCAN_BYTE_GAP = 32;
  var EQ_SCAN_PRESET_GAP = 200;
  var EQ_SCAN_TAIL = 1500;   // 전송이 끝난 뒤 늦게 오는 반응을 잡는 여운 감시
  var EQ_SCAN_RECENT = 4;

  var EQ_SCAN_PRESETS = [
    { label: "START", kind: "ascii", text: "START" },
    { label: "start", kind: "ascii", text: "start" },
    { label: "STOP", kind: "ascii", text: "STOP" },
    { label: "EZEQ", kind: "ascii", text: "EZEQ" },
    { label: "GET", kind: "ascii", text: "GET" },
    { label: "READ", kind: "ascii", text: "READ" },
    { label: "OK", kind: "ascii", text: "OK" },
    { label: "00", kind: "hex", text: "00" },
    { label: "02", kind: "hex", text: "02" },
    { label: "03", kind: "hex", text: "03" },
    { label: "05", kind: "hex", text: "05" },
    { label: "10", kind: "hex", text: "10" },
    { label: "20", kind: "hex", text: "20" },
    { label: "55 AA", kind: "hex", text: "55 AA" },
    { label: "AA 55", kind: "hex", text: "AA 55" },
    { label: "AA 00", kind: "hex", text: "AA 00" },
    { label: "A5 5A", kind: "hex", text: "A5 5A" },
    { label: "FE 01", kind: "hex", text: "FE 01" },
    { label: "FF 01", kind: "hex", text: "FF 01" },
    { label: "02 01 00", kind: "hex", text: "02 01 00" }
  ];

  function eqHexByte(b) {
    return "0x" + ("0" + b.toString(16)).slice(-2).toUpperCase();
  }

  function eqWriteModeLabel() {
    if (eq.writeMode === "nr") return "writeNR 강제";
    if (eq.writeMode === "resp") return "writeResp 강제";
    return "자동( writeNR → writeResp )";
  }

  function eqScanItems(kind) {
    if (kind === "low" || kind === "high") {
      var from = kind === "low" ? 0x00 : 0x80;
      var out = [];
      for (var b = from; b < from + 128; b++) out.push({ label: eqHexByte(b), bytes: new Uint8Array([b]) });
      return out;
    }
    return EQ_SCAN_PRESETS.map(function (pr) {
      var bytes = eqPresetBytes(pr);
      return { label: pr.label + (pr.kind === "ascii" ? " (ASCII)" : ""), bytes: bytes };
    }).filter(function (it) { return it.bytes && it.bytes.length; });
  }

  function eqScanStatus(text, isHit) {
    var el = $("#eqScanStatus");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("is-hit", !!isHit);
  }

  function eqScanStart(kind) {
    if (eq.scan) {
      eqScanStop("사용자가 멈췄습니다");
      return;
    }
    if (!eqIsConnected()) {
      toast("먼저 압력계에 연결해 주세요");
      return;
    }
    if (!eqPickWriter()) {
      toast("쓰기 가능한 특성을 찾지 못했어요");
      return;
    }
    if (eq.auto) eqAutoStop(null);
    var items = eqScanItems(kind);
    if (!items.length) {
      toast("보낼 신호가 없어요");
      return;
    }
    var gap = kind === "preset" ? EQ_SCAN_PRESET_GAP : EQ_SCAN_BYTE_GAP;
    var name = kind === "low" ? "전반 스캔 0x00~0x7F" : kind === "high" ? "후반 스캔 0x80~0xFF" : "확장 프리셋 스캔";
    eq.scan = {
      kind: kind,
      name: name,
      items: items,
      i: 0,
      gap: gap,
      phase: "send",
      timer: null,
      tailTimer: null,
      recent: [],
      lastLabel: "",
      lastBytes: null,
      startedAt: Date.now()
    };
    eq.lastHit = null;
    var retry = $("#eqScanRetryBtn");
    if (retry) retry.hidden = true;
    eqOpenLogBody();
    eqLogLine("AUTO", "스캔 시작", name + " · " + items.length + "개 · " + gap + "ms · " + eqWriteModeLabel());
    eqScanStatus(name + " 준비 중…", false);
    eqSyncWriteUI();
    eqScanStep();
  }

  function eqScanStep() {
    var s = eq.scan;
    if (!s) return;
    if (!eqIsConnected()) {
      eqScanStop("연결이 끊겼습니다");
      return;
    }
    if (s.i >= s.items.length) {
      eqScanTail();
      return;
    }
    var item = s.items[s.i];
    var due = s.startedAt + (s.i + 1) * s.gap;
    s.i++;
    s.lastLabel = item.label;
    s.lastBytes = item.bytes;
    s.recent.push(item.label);
    if (s.recent.length > EQ_SCAN_RECENT) s.recent.shift();
    if (s.i === 1 || s.i % 8 === 0) {
      eqScanStatus(s.name + " · " + s.i + "/" + s.items.length + " · " + item.label, false);
    }
    eqSendBytes(item.bytes, item.label, { quiet: true }).then(function () {
      var cur = eq.scan;
      if (!cur || cur !== s) return;
      var wait = Math.max(6, due - Date.now());
      cur.timer = setTimeout(eqScanStep, wait);
    }, function () {
      var cur = eq.scan;
      if (!cur || cur !== s) return;
      cur.timer = setTimeout(eqScanStep, Math.max(6, s.gap));
    });
  }

  // 전송이 끝난 뒤 짧게 반응을 더 기다립니다 (응답이 늦게 오는 기기를 위해).
  function eqScanTail() {
    var s = eq.scan;
    if (!s) return;
    s.phase = "tail";
    var took = ((Date.now() - s.startedAt) / 1000).toFixed(1);
    eqScanStatus(s.name + " · " + took + "초 · 늦은 반응 " + (EQ_SCAN_TAIL / 1000) + "초 대기", false);
    s.tailTimer = setTimeout(function () {
      var cur = eq.scan;
      if (!cur || cur !== s) return;
      eqScanStop("반응한 신호가 없습니다 · " + ((Date.now() - s.startedAt) / 1000).toFixed(1) + "초");
    }, EQ_SCAN_TAIL);
  }

  function eqScanReact(uuid) {
    var s = eq.scan;
    if (!s) return;
    if (String(uuid || "").indexOf("demo-") === 0) return;
    var label = s.lastLabel || "?";
    var before = s.recent.slice(0, s.recent.length - 1);
    var secs = ((Date.now() - s.startedAt) / 1000).toFixed(2);
    var late = s.phase === "tail" ? " · 스캔 종료 후 늦게 도착" : "";
    eq.lastHit = { label: label, bytes: s.lastBytes };
    eqLogLine("AUTO", "반응", "「" + label + "」 신호에 데이터가 들어왔습니다 · " + secs + "초" + late +
      (before.length ? " · 직전 " + before.join(" → ") : ""),
      eqHex(s.lastBytes || new Uint8Array(0)));
    toast("반응한 신호 · " + label);
    eqScanStatus("반응 신호: " + label + " · " + secs + "초" + late, true);
    eqScanStop(null);
    var retry = $("#eqScanRetryBtn");
    if (retry) {
      retry.hidden = false;
      retry.textContent = "「" + label + "」 다시 보내기";
    }
  }

  function eqScanStop(reason) {
    var s = eq.scan;
    if (!s) return;
    if (s.timer) clearTimeout(s.timer);
    if (s.tailTimer) clearTimeout(s.tailTimer);
    eq.scan = null;
    if (reason) {
      eqLogLine("AUTO", "정지", s.name + " · " + reason);
      toast(s.name + " · " + reason);
      eqScanStatus(s.name + " · " + reason, false);
    }
    eqSyncWriteUI();
  }

  function eqScanRetryHit() {
    var hit = eq.lastHit;
    if (!hit || !hit.bytes) {
      toast("다시 보낼 반응 신호가 없어요");
      return;
    }
    eqSendBytes(hit.bytes, hit.label);
  }

  // ---------- 연결 ----------
  function eqCheckSupport() {
    var ok = !!(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === "function");
    eq.supported = ok;
    var warn = $("#eqUnsupported");
    if (warn) warn.hidden = ok;
    var btn = $("#eqConnectBtn");
    if (btn) btn.disabled = !ok;
    var label = $("#eqConnectLabel");
    if (label && !ok) label.textContent = "블루투스 미지원";
    return ok;
  }

  function eqSetConnected(device) {
    var chip = $("#eqConnChip");
    if (chip) { chip.textContent = "연결됨"; chip.classList.add("is-on"); }
    var row = $("#eqDevice");
    if (row) { row.hidden = false; row.classList.add("is-on"); }
    var nameEl = $("#eqDeviceName");
    if (nameEl) nameEl.textContent = device.name || "압력계";
    var subEl = $("#eqDeviceSub");
    if (subEl) subEl.textContent = "연결됨 · 특성 확인 중…";
    var btn = $("#eqConnectBtn");
    if (btn) btn.disabled = true;
    var label = $("#eqConnectLabel");
    if (label) label.textContent = "연결됨";
    var dis = $("#eqDisconnectBtn");
    if (dis) dis.hidden = false;
    eqSyncWriteUI();
  }

  function eqResetConnectionUI() {
    var chip = $("#eqConnChip");
    if (chip) { chip.textContent = "연결 안 됨"; chip.classList.remove("is-on"); }
    var row = $("#eqDevice");
    if (row) { row.hidden = true; row.classList.remove("is-on"); }
    var btn = $("#eqConnectBtn");
    if (btn) btn.disabled = eq.supported === false;
    var label = $("#eqConnectLabel");
    if (label) label.textContent = eq.supported === false ? "블루투스 미지원" : "기기 연결";
    var dis = $("#eqDisconnectBtn");
    if (dis) dis.hidden = true;
    eq.writers = [];
    eq.writeTarget = "";
    eq.lastHit = null;
    var retryBtn = $("#eqScanRetryBtn");
    if (retryBtn) retryBtn.hidden = true;
    eqSyncWriteUI();
  }

  function eqOnGattDisconnected() {
    if (eq.manualClose) { eq.manualClose = false; return; }
    if (eq.scan) eqScanStop("연결이 끊겼습니다");
    if (eq.auto) eqAutoStop("연결이 끊겼습니다");
    eqLogLine("SYS", "해제", "기기와의 연결이 끊어졌습니다");
    eqResetConnectionUI();
    toast("압력계 연결이 끊어졌어요");
  }

  async function eqAttachChar(ch) {
    var p = ch.properties || {};
    var flags = [];
    if (p.read) flags.push("read");
    if (p.write) flags.push("write");
    if (p.writeWithoutResponse) flags.push("writeNR");
    if (p.notify) flags.push("notify");
    if (p.indicate) flags.push("indicate");
    var entry = { uuid: ch.uuid, flags: flags.join(" "), subscribed: false };
    eq.chars.push(entry);
    eqLogLine("CHR", "특성", eqShortUuid(ch.uuid) + (flags.length ? " [" + flags.join(" ") + "]" : ""));

    // 쓰기 가능한 특성(fff2 등)은 시작 신호를 보내는 데 쓰므로 따로 보관합니다.
    if (p.write || p.writeWithoutResponse) {
      eq.writers.push({
        uuid: ch.uuid,
        ch: ch,
        write: !!p.write,
        writeNR: !!p.writeWithoutResponse,
        flags: entry.flags
      });
    }

    if (p.notify || p.indicate) {
      try {
        ch.addEventListener("characteristicvaluechanged", eqOnNotify);
        await ch.startNotifications();
        entry.subscribed = true;
        eq.hasNotify = true;
        eqLogLine("OK", "구독", eqShortUuid(ch.uuid));
      } catch (err) {
        eqLogLine("ERR", "구독 실패", eqShortUuid(ch.uuid) + " · " + (err && err.message || err));
      }
    }

    if (p.read) {
      try {
        var v = await ch.readValue();
        eqHandleValue(ch.uuid, v, "READ");
      } catch (err) {
        eqLogLine("ERR", "읽기 실패", eqShortUuid(ch.uuid) + " · " + (err && err.message || err));
      }
    }
  }

  function eqOnNotify(event) {
    var ch = event.target;
    eqHandleValue(ch.uuid, ch.value, "NOTIFY");
  }

  async function eqScanServices(server) {
    var services = [];
    try {
      services = await server.getPrimaryServices();
    } catch (err) {
      eqLogLine("ERR", "서비스", "조회 실패 · " + (err && err.message || err));
      return;
    }
    eqLogLine("SYS", "서비스", "총 " + services.length + "개 발견");
    if (!services.length) {
      eqLogLine("SYS", "안내", "브라우저가 허용한 서비스가 없습니다 · 압력계 이름을 알려주시면 UUID를 추가해 드릴게요");
    }
    for (var i = 0; i < services.length; i++) {
      var svc = services[i];
      eqLogLine("SVC", "서비스", eqShortUuid(svc.uuid));
      var chars = [];
      try {
        chars = await svc.getCharacteristics();
      } catch (err) {
        eqLogLine("ERR", "특성", eqShortUuid(svc.uuid) + " · " + (err && err.message || err));
        continue;
      }
      for (var j = 0; j < chars.length; j++) {
        await eqAttachChar(chars[j]);
      }
    }
    // notify 특성이 없는 기기라면 마지막 읽기 값을 대신 보여줍니다.
    if (!eq.hasNotify && eq.lastRead) eqApplyPacket(eq.lastRead);
    var sub = eq.chars.filter(function (c) { return c.subscribed; }).length;
    var reads = eq.chars.filter(function (c) { return c.flags.indexOf("read") >= 0; }).length;
    var writes = eq.writers.length;
    eqLogLine("SYS", "정리", "구독 " + sub + "개 · 읽기 " + reads + "개 · 쓰기 " + writes + "개" +
      (writes ? " (" + eq.writers.map(function (w) { return eqShortUuid(w.uuid); }).join(", ") + ")" : ""));
    if (services.length && !sub) eqLogLine("SYS", "안내", "알림(notify) 특성이 없어 읽기 값만 표시됩니다");
    if (writes) eqLogLine("SYS", "안내", "쓰기 특성으로 시작 신호를 보낼 수 있습니다 · 아래 「명령 보내기」");
    var row = $("#eqDeviceSub");
    var dev = eq.device;
    if (row && dev) row.textContent = "연결됨 · 구독 " + sub + " · 쓰기 " + writes;
    eqSyncWriteUI();
  }

  function eqHandleConnectError(err) {
    var name = err && err.name || "";
    var msg = err && err.message || String(err);
    eqLogLine("ERR", "연결 실패", name + " · " + msg);
    if (name === "NotFoundError") {
      toast("기기를 선택하지 않았어요. 다시 시도해 주세요.");
    } else if (name === "SecurityError") {
      eq.useMinimal = true;
      toast("허용되지 않는 서비스가 섞여 있었어요. 연결을 한 번 더 눌러 주세요.");
    } else if (name === "NetworkError") {
      toast("기기 연결에 실패했어요. 전원과 거리를 확인해 주세요.");
    } else if (name === "NotSupportedError") {
      toast("이 브라우저는 웹 블루투스를 지원하지 않아요. Bluefy로 열어 주세요.");
    } else {
      toast("연결하지 못했어요: " + msg);
    }
  }

  async function eqConnect() {
    if (!eqCheckSupport()) {
      toast("이 브라우저에서는 블루투스를 쓸 수 없어요");
      return;
    }
    if (eq.device && eq.device.gatt && eq.device.gatt.connected) {
      toast("이미 연결되어 있어요");
      return;
    }
    var btn = $("#eqConnectBtn");
    var label = $("#eqConnectLabel");
    if (btn) btn.disabled = true;
    if (label) label.textContent = "기기 찾는 중…";
    eqLogLine("SYS", "검색", "기기 선택 창을 엽니다");

    try {
      var device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: eq.useMinimal ? EQ_MINIMAL_UUIDS : EQ_SERVICE_UUIDS
      });
      eq.device = device;
      eq.chars = [];
      eq.writers = [];
      eq.writeTarget = "";
      eq.lastHit = null;
      var retryReset = $("#eqScanRetryBtn");
      if (retryReset) retryReset.hidden = true;
      eq.hasNotify = false;
      eq.lastRead = null;
      device.addEventListener("gattserverdisconnected", eqOnGattDisconnected);
      if (label) label.textContent = "연결 중…";
      var server = await device.gatt.connect();
      eq.server = server;
      eqSetConnected(device);
      eqLogLine("SYS", "연결", (device.name || "이름 없음") + " · " + (device.id || ""));
      await eqScanServices(server);
      eqSyncWriteUI();
      eqOpenLogBody();
      toast("압력계에 연결했어요");
    } catch (err) {
      eqHandleConnectError(err);
    } finally {
      var live = !!(eq.device && eq.device.gatt && eq.device.gatt.connected);
      if (btn) btn.disabled = live || eq.supported === false;
      if (label) label.textContent = live ? "연결됨" : "기기 연결";
    }
  }

  function eqDisconnect(manual) {
    eqStopDemo();
    eqScanStop(null);
    eqAutoStop("연결을 해제했습니다");
    eq.manualClose = !!manual;
    try {
      if (eq.device && eq.device.gatt && eq.device.gatt.connected) eq.device.gatt.disconnect();
    } catch (err) { /* ignore */ }
    eqResetConnectionUI();
    if (manual) {
      toast("압력계 연결을 해제했어요");
      eqLogLine("SYS", "해제", "사용자가 연결을 해제했습니다");
    }
  }

  // ---------- 모의 값 (기기 없이 화면 확인) ----------
  function eqToggleDemo() {
    if (eq.demoTimer) {
      eqStopDemo();
      toast("모의 값 테스트를 멈췄어요");
      return;
    }
    eq.demoPhase = 0;
    eqLogLine("SYS", "테스트", "모의 압력을 재생합니다 (화면 확인용)");
    eq.demoTimer = setInterval(function () {
      eq.demoPhase += 0.07;
      var mbar = Math.max(0, Math.sin(eq.demoPhase)) * 60;
      var raw = Math.round(mbar / (eq.scale || 1));
      var buf = new ArrayBuffer(2);
      new DataView(buf).setUint16(0, raw, true);
      eqHandleValue("demo-0000-0000-0000-000000000000", new DataView(buf), "NOTIFY");
    }, 140);
    toast("모의 압력 값을 재생합니다");
  }

  function eqStopDemo() {
    if (eq.demoTimer) {
      clearInterval(eq.demoTimer);
      eq.demoTimer = null;
    }
  }

  // ---------- 페이지 열기 / 닫기 (좌우 슬라이드) ----------
  function openEqPage() {
    var screen = $("#eqScreen");
    if (!screen || eq.open) return;
    eq.open = true;
    eqCheckSupport();
    eqRenderValue(false);
    screen.hidden = false;
    void screen.offsetWidth; // 시작 위치를 확정해 전환이 끊기지 않게
    screen.classList.add("is-open");
    lockScroll();
    if (!eq.historyPushed) {
      try { history.pushState({ sfdEq: 1 }, ""); eq.historyPushed = true; } catch (e) { /* ignore */ }
    }
  }

  function closeEqPage(fromPop) {
    var screen = $("#eqScreen");
    if (!screen || !eq.open) return;
    eq.open = false;
    screen.classList.remove("is-open");
    unlockScroll();
    eqStopDemo();
    var page = screen.querySelector(".eq-page");
    var finish = function () { if (!eq.open) screen.hidden = true; };
    var onEnd = function (ev) {
      if (ev.target !== page) return;
      page.removeEventListener("transitionend", onEnd);
      finish();
    };
    page.addEventListener("transitionend", onEnd);
    setTimeout(finish, 480);
    var wasPushed = eq.historyPushed;
    eq.historyPushed = false;
    if (!fromPop && wasPushed) {
      try { history.back(); } catch (e) { /* ignore */ }
    }
  }

  function initEqPage() {
    var screen = $("#eqScreen");
    if (!screen) return;
    eqLoadPrefs();

    var openBtn = $("#pressureOpenBtn");
    if (openBtn) openBtn.addEventListener("click", openEqPage);
    var backBtn = $("#eqBackBtn");
    if (backBtn) backBtn.addEventListener("click", function () { closeEqPage(false); });
    var connectBtn = $("#eqConnectBtn");
    if (connectBtn) connectBtn.addEventListener("click", eqConnect);
    var disconnectBtn = $("#eqDisconnectBtn");
    if (disconnectBtn) disconnectBtn.addEventListener("click", function () { eqDisconnect(true); });

    var unitBtn = $("#eqUnitBtn");
    if (unitBtn) unitBtn.addEventListener("click", function () {
      var i = EQ_UNITS.indexOf(eq.unit);
      eq.unit = EQ_UNITS[(i + 1) % EQ_UNITS.length];
      eqSavePrefs();
      eqRenderValue(false);
      toast("표시 단위 · " + eq.unit);
    });

    var peakBtn = $("#eqPeakBtn");
    if (peakBtn) peakBtn.addEventListener("click", function () {
      eq.peakMbar = 0;
      eqRenderValue(false);
      toast("최고 압력을 초기화했어요");
    });

    var logToggle = $("#eqLogToggle");
    if (logToggle) logToggle.addEventListener("click", function () {
      var body = $("#eqLogBody");
      var on = !body.classList.contains("is-open");
      body.classList.toggle("is-open", on);
      logToggle.setAttribute("aria-expanded", on ? "true" : "false");
      if (on) eqRenderLog();
    });

    var parseSel = $("#eqParseSel");
    if (parseSel) {
      parseSel.value = eq.parseMode;
      parseSel.addEventListener("change", function () {
        eq.parseMode = parseSel.value;
        eqSavePrefs();
        eqReparseLast();
      });
    }

    var scaleSel = $("#eqScaleSel");
    if (scaleSel) {
      scaleSel.value = String(eq.scale);
      scaleSel.addEventListener("change", function () {
        var v = Number(scaleSel.value);
        eq.scale = v > 0 ? v : 1;
        eqSavePrefs();
        eqReparseLast();
      });
    }

    var copyLogBtn = $("#eqCopyLogBtn");
    if (copyLogBtn) copyLogBtn.addEventListener("click", eqCopyLog);
    var clearLogBtn = $("#eqClearLogBtn");
    if (clearLogBtn) clearLogBtn.addEventListener("click", function () {
      eq.lines = [];
      eq.lastCands = null;
      eqRenderLog();
      toast("로그를 지웠어요");
    });
    var demoBtn = $("#eqDemoBtn");
    if (demoBtn) demoBtn.addEventListener("click", eqToggleDemo);

    // 명령 보내기 (Write)
    eqRenderWritePresets();
    var presetWrap = $("#eqWritePresets");
    if (presetWrap) presetWrap.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-preset]");
      if (!btn) return;
      eqSendPreset(Number(btn.getAttribute("data-preset")));
    });
    var writeSendBtn = $("#eqWriteSendBtn");
    if (writeSendBtn) writeSendBtn.addEventListener("click", eqSendCustom);
    var writeInput = $("#eqWriteInput");
    if (writeInput) writeInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        eqSendCustom();
      }
    });
    var writeTargetSel = $("#eqWriteTargetSel");
    if (writeTargetSel) writeTargetSel.addEventListener("change", function () {
      eq.writeTarget = writeTargetSel.value || "";
      eqSyncWriteUI();
    });
    var autoBtn = $("#eqAutoBtn");
    if (autoBtn) autoBtn.addEventListener("click", eqAutoStart);
    var methodSel = $("#eqWriteMethodSel");
    if (methodSel) {
      methodSel.value = eq.writeMode || "auto";
      methodSel.addEventListener("change", function () {
        var v = methodSel.value;
        eq.writeMode = v === "nr" || v === "resp" ? v : "auto";
        eqSavePrefs();
        eqSyncWriteUI();
        toast("전송 방식 · " + eqWriteModeLabel());
      });
    }
    var scanLowBtn = $("#eqScanLowBtn");
    if (scanLowBtn) scanLowBtn.addEventListener("click", function () { eqScanStart("low"); });
    var scanHighBtn = $("#eqScanHighBtn");
    if (scanHighBtn) scanHighBtn.addEventListener("click", function () { eqScanStart("high"); });
    var scanPresetBtn = $("#eqScanPresetBtn");
    if (scanPresetBtn) scanPresetBtn.addEventListener("click", function () { eqScanStart("preset"); });
    var scanRetryBtn = $("#eqScanRetryBtn");
    if (scanRetryBtn) scanRetryBtn.addEventListener("click", eqScanRetryHit);
    eqSyncWriteUI();
    var copyLinkBtn = $("#eqCopyLinkBtn");
    if (copyLinkBtn) copyLinkBtn.addEventListener("click", function () {
      eqCopyText(window.location.href, "페이지 주소를 복사했어요");
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && eq.open) closeEqPage(false);
    });
    window.addEventListener("popstate", function () {
      if (eq.open) closeEqPage(true);
    });

    eqCheckSupport();
    eqRenderValue(false);
  }

  // ---------- 시작 (v1.7.13) ----------
  //  부팅을 셋으로 나눴다.
  //   ① startPrefetch() — 네트워크(세션·일정·버디 글·신청 수)만 먼저 받아 둔다.
  //      스크립트가 도는 즉시(0ms) 출발해, 인트로가 도는 0.9초 동안 응답이 이미 도착한다.
  //   ② bootLocal() — 이 기기 값 초기화와 첫 화면 그리기. 인트로가 끝나는 순간 한 번에 돈다.
  //   ③ applyPrefetched() — ①에서 이미 받아 둔 데이터를 화면에 얹는다(그리는 일만 남아 있다).
  //  이렇게 나눠 두면 애니메이션 도중에는 메인 스레드가 비어 있고(프레임 유지),
  //  인트로가 끝나는 순간에는 데이터가 이미 손에 들어와 있어 체감 부팅이 빨라진다.
  function bootLocal() {
    loadPrefs();
    prefs.muted = !!prefs.muted;
    state.pb = prefs.pb;
    state.tableType = prefs.tableType;
    state.history = lsGet("sfd.history", []);
    state.logbook = lsGet("sfd.logbook", []);
    state.viewMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    state.selected = todayKey();
    var logDateEl = $("#logDateInput");
    if (logDateEl) logDateEl.value = todayKey();
    var freeLogDateEl = $("#freeLogDate");
    if (freeLogDateEl) freeLogDateEl.value = todayKey();

    bindUI();
    updateAccountPill();
    initEqPage();
    renderHome();
    renderBreath();
    renderScheduleChrome();
    renderPosts();
    bindEducationEvents();
    renderEducation();

    var params = new URLSearchParams(window.location.search);
    var tabParam = params.get("tab");
    if (tabParam) setTab(tabParam);

    if (!cloudConfigured()) {
      // 로컬 체험 모드 — 네트워크가 없으니 여기서 바로 이 기기 값을 읽어 그린다.
      $("#modePill").hidden = false;
      seedIfNeeded();
      refreshSchedules().catch(function (e) { console.warn(e); });
      refreshPosts().catch(function (e) { console.warn(e); });
      return;
    }
    initLicenseVault();
  }

  // 네트워크만 먼저 받아 둔다 — 화면은 건드리지 않는다(silent).
  function startPrefetch() {
    if (prefetchPromise) return prefetchPromise;

    function localFill() {
      return Promise.all([
        refreshSchedules({ silent: true }),
        refreshPosts({ silent: true })
      ]);
    }

    prefetchPromise = (function () {
      if (!cloudConfigured()) return Promise.resolve({ mode: "local" });
      return ensureCloud().then(function (ok) {
        if (!ok || !useCloud()) {
          // 클라우드 연결 실패 → 로컬 체험 모드로 계속 사용
          return localFill().then(function () { return { mode: "fallback" }; });
        }
        return Promise.all([
          refreshSchedules({ silent: true }),
          refreshPosts({ silent: true }),
          refreshRegistrations(),
          refreshChatInvites()
        ]).then(function () { return { mode: "ok" }; });
      });
    })().then(function (result) {
      prefetchResult = result;
      return result;
    }, function (err) {
      console.warn("[SFD] 데이터 미리 받기 실패", err);
      prefetchResult = { mode: "error" };
      return prefetchResult;
    });

    return prefetchPromise;
  }

  // 미리 받기가 끝났으면 곧바로, 아직이면 도착하는 대로 cb를 부른다.
  function whenPrefetched(cb) {
    var p = prefetchPromise || startPrefetch();
    p.then(function (result) { cb(prefetchResult || result); });
  }

  // 이미 받아 둔 데이터를 화면에 얹는다 — 그리는 일만 남아 있다.
  function applyPrefetched(result) {
    if (!result || result.mode === "local") return;
    if (result.mode === "fallback") {
      $("#modePill").hidden = false;
      seedIfNeeded();
      Promise.all([refreshSchedules(), refreshPosts()]).catch(function () {}).then(function () {
        renderScheduleChrome();
        toast("클라우드에 연결하지 못해 체험 모드로 열었어요.");
      });
      return;
    }
    $("#modePill").hidden = true;
    renderScheduleChrome();
    renderPosts();
    if (result.mode === "error") {
      toast("데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  }

  // 인트로가 끝나는 순간 — 미뤄 둔 세션 반영과 첫 화면 그리기를 여기서 한 번에 한다.
  function startBoot() {
    if (bootDone) return;
    bootDone = true;
    introActive = false;
    bootLocal();
    if (pendingSession) {
      var session = pendingSession;
      pendingSession = null;
      applySession(session);
    }
    whenPrefetched(applyPrefetched);
    // 첫 화면이 끝난 뒤 — 교육 화면은 유휴 시간에 미리 만들어 둔다 (v1.8.1)
    //  (eduLoad 가 아직이면 그쪽 finally 에서 이 함수를 다시 부른다)
    eduScheduleIdleRender();
  }

  var LICENSE_KEY = "sfd.licensePhoto";

  function loadLicensePhoto() {
    try {
      return localStorage.getItem(LICENSE_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function renderLicenseVault() {
    var imgData = loadLicensePhoto();
    var statusEl = $("#licenseStatusText");
    var openBtn = $("#licenseOpenBtn");
    var replaceBtn = $("#licenseReplaceBtn");
    var deleteBtn = $("#licenseDeleteBtn");
    if (!openBtn) return;
    if (imgData) {
      if (statusEl) statusEl.textContent = "저장됨 · 누르면 바로 크게 열려요";
      openBtn.textContent = "자격증 보기";
      if (replaceBtn) replaceBtn.hidden = false;
      if (deleteBtn) deleteBtn.hidden = false;
    } else {
      if (statusEl) statusEl.textContent = "사진 올려 두면 입장할 때 바로 꺼내 봐요";
      openBtn.textContent = "자격증 등록";
      if (replaceBtn) replaceBtn.hidden = true;
      if (deleteBtn) deleteBtn.hidden = true;
    }
  }

  function saveResizedLicense(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (ev) {
      var img = new Image();
      img.onload = function () {
        var maxSide = 1600;
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        var scale = Math.min(1, maxSide / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, cw, ch);
        var out = canvas.toDataURL("image/jpeg", 0.88);
        try {
          localStorage.setItem(LICENSE_KEY, out);
          queueKeySave(LICENSE_KEY);
          renderLicenseVault();
          toast("자격증 사진이 저장됐어요");
        } catch (err) {
          toast("이미지 용량이 커서 저장에 실패했어요");
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function initLicenseVault() {
    renderLicenseVault();
    var openBtn = $("#licenseOpenBtn");
    var replaceBtn = $("#licenseReplaceBtn");
    var deleteBtn = $("#licenseDeleteBtn");
    var fileInput = $("#licenseFileInput");
    if (openBtn) {
      openBtn.addEventListener("click", function () {
        var imgData = loadLicensePhoto();
        if (imgData) {
          $("#lightboxImg").src = imgData;
          $("#lightboxName").textContent = "자격증";
          $("#photoLightbox").hidden = false;
        } else if (fileInput) {
          fileInput.click();
        }
      });
    }
    if (replaceBtn && fileInput) {
      replaceBtn.addEventListener("click", function () {
        fileInput.click();
      });
    }
    if (deleteBtn) {
      deleteBtn.addEventListener("click", function () {
        try { localStorage.removeItem(LICENSE_KEY); } catch (e) { /* ignore */ }
        queueKeySave(LICENSE_KEY);
        renderLicenseVault();
        toast("자격증 사진을 지웠어요");
      });
    }
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        if (fileInput.files && fileInput.files[0]) {
          saveResizedLicense(fileInput.files[0]);
          fileInput.value = "";
        }
      });
    }
  }

  // Android / Galaxy PWA 원탭 설치 버튼
  var deferredInstallPrompt = null;
  var installAppBtn = $("#installAppBtn");
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installAppBtn) installAppBtn.hidden = false;
  });
  window.addEventListener("appinstalled", function () {
    deferredInstallPrompt = null;
    if (installAppBtn) installAppBtn.hidden = true;
  });
  if (installAppBtn) {
    installAppBtn.addEventListener("click", function () {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(function () {
        deferredInstallPrompt = null;
        installAppBtn.hidden = true;
      });
    });
  }

  // 서비스 워커 등록 (https 또는 localhost에서만)
  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(function (reg) {
        // 열 때마다 새 버전이 있는지 확인합니다.
        reg.update().catch(function () {});
        setInterval(function () { reg.update().catch(function () {}); }, 5 * 60 * 1000);
      }).catch(function (err) {
        console.warn("[SFD] 서비스 워커 등록 실패:", err);
      });
    });
    // v1.7.22 — '새 서비스워커가 잡으면 즉시 새로고침'을 없앴다.
    //  앱을 쓰는 중에 화면이 한 번 다시 로드되며 깜빡이는 원인이었고, 사실 필요도 없다:
    //  페이지 이동(index.html)은 sw.js 가 네트워크 우선(no-store)으로 받아 오고, 에셋은 모두 ?v= 새 주소라
    //  **다음 실행**에서 새 버전이 그대로 적용된다. 이 화면을 다시 그릴 이유가 없다.
  }

  // ── 시작 인트로 (v1.7.23) ──
  //  인트로 규칙은 index.html <head> 인라인 <style> 한 곳에만 있고, app.js 는 세 가지만 한다:
  //   ① 로고가 뜬 뒤(못 뜨면 1.2초 뒤) 홈 화면을 오버레이 뒤에서 먼저 그린다 ② 홈이 실제로 그려진
  //   다음 프레임에 ③ 오버레이를 페이드아웃시켜 지운다. 로고는 이동·scale 없이 opacity 만 쓴다.
  var INTRO_HOLD_MS = 1250;    // 로고가 뜬 뒤 머무는 시간(그다음 0.34초 페이드아웃)
  var INTRO_FADE_MS = 340;     // css 의 #introSplash 페이드아웃 길이와 같다
  var INTRO_WAIT_GO_MS = 1200; // 로고 이미지가 끝내 안 뜰 때 이만큼 뒤에는 인트로를 시작한다

  function playIntroSplash(onDone) {
    var html = document.documentElement;
    function done() {
      if (typeof onDone === "function") { onDone(); onDone = null; }
    }
    if (!html.classList.contains("intro-on")) { done(); return; }

    function fadeOut() {
      done();                                  // 홈은 오버레이 뒤에서 미리 그린다(빈 화면 없음)
      // 홈이 한 번 그려진 뒤에 걷는다 — 미완성 화면이 오버레이 너머로 비치지 않게.
      // (로고를 여기서 켜지 않는다: 페이드아웃과 겹쳐 한 프레임 번쩍이는 원인이었다)
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          html.classList.add("intro-out");
          window.setTimeout(function () {       // 0.34초 페이드아웃 + 여유
            html.classList.remove("intro-on", "intro-go", "intro-out");
            // <html style="background:#ffffff"> 는 첫 프레임용이다 — 걷어야 홈 테마 색으로 돌아간다
            // (남겨 두면 iOS 오버스크롤 영역이 계속 검게 보인다)
            html.style.removeProperty("background");
            var s = document.getElementById("introSplash");
            if (s && s.parentNode) s.parentNode.removeChild(s);
          }, INTRO_FADE_MS + 80);
        });
      });
    }

    // 로고가 실제로 나타난 시각(__sfdIntroGoAt)부터 INTRO_HOLD_MS 를 센다.
    //  (뷰포트 확정·이미지 디코딩을 기다렸다 뜨는 경우가 있어 시작 시각으로 세면 로고가 스쳐 지나간다)
    var started = window.__sfdIntroAt || Date.now();
    (function waitGo() {
      var goAt = window.__sfdIntroGoAt;
      if (goAt) { window.setTimeout(fadeOut, Math.max(0, INTRO_HOLD_MS - (Date.now() - goAt))); return; }
      if (Date.now() - started > INTRO_WAIT_GO_MS) { fadeOut(); return; }
      window.setTimeout(waitGo, 30);
    })();
  }

  // ── 부팅 순서 ──
  //  인트로가 있으면 네트워크를 즉시(0ms) 출발시켜 인트로가 도는 동안 응답을 받아 두고,
  //  인트로 페이드아웃이 시작되는 순간(또는 모션 감소로 건너뛴 즉시) 화면을 그린 뒤
  //  받아 둔 데이터를 얹는다 — 오버레이가 걷힐 때 홈은 이미 완성되어 있다.
  introActive = document.documentElement.classList.contains("intro-on");
  if (introActive) {
    startPrefetch();
    playIntroSplash(startBoot);
  } else {
    playIntroSplash();
    startBoot();
  }
})();
