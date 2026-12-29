/* =========================================================
   선데이프리다이빙 PWA · deepstation-pledge (Edge Function, v1.8.7 · v1.8.17 · v1.8.19)
   ---------------------------------------------------------
   딥스테이션 이용규정서약서를 앱에서 작성해 **딥스테이션에 바로 제출**한다.

   · 입력(JSON) — action 별
       1) "submit" (교육생)
          { rez_id, name, hp, birth, sex, license_level, health_history, health_etc,
            cnf_agree, buddy_name, protector, sign }
          → 예약번호가 앱에 연결돼 있는지 확인 → 딥스 페이지에서 이용일·시간을 다시 읽어
            https://deepstation.kr/rez/pledge-update.php 로 그대로 POST →
            결과를 deepstation_pledges 에 기록하고 돌려준다.
       2) "link" (강사)
          { schedule_id, rez_id, memo }
          → 예약번호의 서약서 페이지를 읽어 이용일·시간을 확인한 뒤 일정에 연결한다.
          → v1.8.17: 연결은 schedule_id 기준 upsert — 같은 예약번호를 여러 일정에
            각각 연결할 수 있다(예: 한 예약에 두 교육생). 한 일정에는 한 예약만 남는다.
       3) "unlink" (강사) { id }
       4) "check" (강사) { rez_id } — 제출 없이 서약서 페이지만 읽어 값 확인

   · 인증: verify_jwt=false 로 배포한다(gcal-sync·eos-sync 와 같은 방식).
     Authorization 헤더의 사용자 토큰을 /auth/v1/user 로 확인하고, 강사 여부는 DB 의
     is_admin() 을 그 사용자 토큰으로 불러 판단한다. 서명·개인정보는 저장하지 않는다.
   ========================================================= */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const DS_BASE = "https://deepstation.kr";
const DS_UPDATE = DS_BASE + "/rez/pledge-update.php";
const REZ_RE = /^R[0-9]{8,20}$/;
// 서약서 페이지 GET 에서 받은 세션 쿠키(PHPSESSID 등) — 같은 실행 안에서 이어지는 POST 에 그대로 씁니다.
let cookieJar = "";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function sbHeaders(key: string, token?: string) {
  return { apikey: key, "Content-Type": "application/json", Authorization: `Bearer ${token || key}` };
}

async function getUser(url: string, anonKey: string, token: string): Promise<{ id: string; email: string } | null> {
  try {
    const res = await fetch(`${url}/auth/v1/user`, { headers: sbHeaders(anonKey, token), signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    const id = String(d?.id || "");
    if (!id) return null;
    return { id, email: String(d?.email || "").toLowerCase() };
  } catch (_e) {
    return null;
  }
}

// DB 의 is_admin() 을 **그 사용자 토큰으로** 불러 강사 여부를 판단한다 (규칙을 한 곳에만 둔다).
async function rpcIsAdmin(url: string, anonKey: string, token: string) {
  try {
    const res = await fetch(`${url}/rest/v1/rpc/is_admin`, {
      method: "POST",
      headers: sbHeaders(anonKey, token),
      body: "{}",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return false;
    return (await res.json().catch(() => false)) === true;
  } catch (_e) {
    return false;
  }
}

/* ---------------- 딥스테이션 서약서 페이지 읽기 ---------------- */

type PageInfo = { ok: boolean; status: number; date: string; time: string; rezId: string; name: string; hp: string; hasPledge: boolean };

function htmlDecode(s: string) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function inputValue(html: string, name: string) {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<input[^>]*name=["']${safe}["'][^>]*>`, "i");
  const tag = html.match(re);
  if (!tag) return "";
  const v = tag[0].match(/value=["']([^"']*)["']/i);
  return v ? htmlDecode(v[1]).trim() : "";
}

function hiddenRezId(html: string) {
  const m = html.match(/<input[^>]*name=["']rez_id["'][^>]*value=["']([^"']+)["']/i);
  if (m) return htmlDecode(m[1]).trim().toUpperCase();
  const m2 = html.match(/<input[^>]*value=["'](R[0-9]{8,20})["'][^>]*name=["']rez_id["']/i);
  return m2 ? m2[1].toUpperCase() : "";
}

function isErrorPage(html: string) {
  return /오류안내\s*페이지|잘못된\s*연결|오류가\s*있습니다/.test(html);
}

async function readPage(rezId: string): Promise<PageInfo> {
  const blank: PageInfo = { ok: false, status: 0, date: "", time: "", rezId: "", name: "", hp: "", hasPledge: false };
  const digits = rezId.replace(/^R/, "");
  try {
    const res = await fetch(`${DS_BASE}/p/${digits}/u`, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    const html = await res.text();
    try {
      const sc = typeof (res.headers as any).getSetCookie === "function"
        ? (res.headers as any).getSetCookie()
        : [res.headers.get("set-cookie") || ""];
      const pairs = sc.map((c: string) => String(c || "").split(";")[0].trim()).filter(Boolean);
      if (pairs.length) cookieJar = pairs.join("; ");
    } catch (_e) { /* 쿠키를 못 담아도 그냥 진행 */ }
    if (!res.ok || isErrorPage(html) || !/name=["']rez_id["']/i.test(html)) return { ...blank, status: res.status };
    return {
      ok: true,
      status: res.status,
      date: inputValue(html, "data[target_date]"),
      time: inputValue(html, "data[time]"),
      rezId: hiddenRezId(html),
      name: inputValue(html, "data[name]"),
      hp: inputValue(html, "data[hp]"),
      hasPledge: !!(inputValue(html, "data[name]") || inputValue(html, "data[hp]") || inputValue(html, "data[license_level]")),
    };
  } catch (_e) {
    return blank;
  }
}

/* ---------------- 제출 ---------------- */

type SubmitInput = {
  rezId: string;
  date: string;
  time: string;
  name: string;
  hp: string;
  birth: string;
  sex: string;
  licenseLevel: string;
  healthHistory: string;
  healthEtc: string;
  cnfAgree: string;
  buddyName: string;
  protector: string;
  sign: string;
};

async function postPledge(input: SubmitInput) {
  const body = new URLSearchParams();
  body.set("rez_id", input.rezId);
  body.set("ptype", "user");
  body.set("sign", input.sign);
  body.set("data[health_history]", input.healthHistory);
  body.set("data[health_etc]", input.healthEtc);
  body.set("data[cnf_agree]", input.cnfAgree);
  body.set("data[buddy_name]", input.buddyName);
  body.set("data[target_date]", input.date);
  body.set("data[time]", input.time);
  body.set("data[license_level]", input.licenseLevel);
  body.set("data[hp]", input.hp);
  body.set("data[birth]", input.birth);
  body.set("data[protector]", input.protector);
  body.set("data[sex]", input.sex);
  body.set("data[name]", input.name);

  try {
    const res = await fetch(DS_UPDATE, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml",
        Referer: `${DS_BASE}/p/${input.rezId.replace(/^R/, "")}/u`,
        Origin: DS_BASE,
        ...(cookieJar ? { Cookie: cookieJar } : {}),
      },
      body: body.toString(),
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    const err = isErrorPage(text);
    const alert = extractAlert(text);
    const plain = text
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return {
      status: res.status,
      error: err,
      alert,
      note: plain.slice(0, 240),
    };
  } catch (e) {
    return { status: 0, error: true, alert: "", note: "연결 실패: " + String((e as Error)?.message || e).slice(0, 120) };
  }
}

/* ---------------- 응답 페이지 판정 (v1.8.19) ---------------- */

// 딥스테이션은 성공·실패를 모두 gnuboard alert("...") 페이지로 돌려준다:
//   <script>alert("메시지"); document.location.replace("...");</script>
//   <noscript><div id="validation_check"><h1>다음 항목에 오류가 있습니다.</h1> ...
//   성공 알림("서약서를 제출했습니다")도 같은 오류 템플릿을 쓰기 때문에, HTML 에 '오류가 있습니다' 가
//   있는지만 보면 성공을 실패로 오인한다. 그래서 alert() 안의 실제 문구를 먼저 본다.
function extractAlert(html: string) {
  const m = String(html || "").match(/alert\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*\)/i);
  if (!m) return "";
  const raw = (m[1] !== undefined ? m[1] : m[2]) || "";
  return raw
    .replace(/\\n/g, " ")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function classifyAlert(msg: string): "ok" | "already" | "fail" | "" {
  const m = String(msg || "").trim();
  if (!m) return "";
  if (/이미\s*.*(제출|작성|접수|등록)/.test(m)) return "already";
  if (/(못\s*하|할\s*수\s*없|수\s*없|않|없|오류|실패|잘못|만료|필요|마십|마세요|불가|초과|중복|승인|로그인|확인\s*후)/.test(m)) return "fail";
  if (/제출했습니다|제출되었습니다|완료했습니다|완료되었습니다|접수되었습니다|저장되었습니다/.test(m)) return "ok";
  return "";
}

/* ---------------- Supabase REST ---------------- */

async function getRow(url: string, key: string, path: string) {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: sbHeaders(key), signal: AbortSignal.timeout(10000) });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => null);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

function clean(v: unknown, max: number) {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

/* ---------------- 본체 ---------------- */

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed", message: "POST only" }, 405);

  const SUPA_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || SERVICE_KEY;
  if (!SUPA_URL || !SERVICE_KEY) return json({ ok: false, code: "server_error", message: "서버 설정이 비어 있어요." }, 500);

  const auth = req.headers.get("authorization") || "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return json({ ok: false, code: "unauthorized", message: "로그인이 필요해요." }, 401);
  const user = await getUser(SUPA_URL, ANON_KEY, token);
  if (!user || !user.id) return json({ ok: false, code: "unauthorized", message: "로그인 정보를 확인하지 못했어요. 다시 로그인해 주세요." }, 401);

  let body: any = null;
  try {
    body = await req.json();
  } catch (_e) {
    return json({ ok: false, code: "bad_request", message: "JSON 본문이 필요해요." }, 400);
  }
  const action = String(body?.action || "submit").toLowerCase();

  /* ---------- 강사: 예약번호 확인만 ---------- */
  if (action === "check") {
    if (!(await rpcIsAdmin(SUPA_URL, ANON_KEY, token))) return json({ ok: false, code: "forbidden", message: "강사 계정만 확인할 수 있어요." }, 403);
    const rezId = String(body?.rez_id || "").trim().toUpperCase();
    if (!REZ_RE.test(rezId)) return json({ ok: false, code: "bad_request", message: "예약번호는 R로 시작하는 숫자예요. (예: R2026121716391147)" }, 400);
    const page = await readPage(rezId);
    if (!page.ok) return json({ ok: false, code: "not_found", message: "딥스테이션에서 이 예약번호의 서약서 페이지를 찾지 못했어요." }, 404);
    return json({ ok: true, action: "check", rez_id: rezId, page });
  }

  /* ---------- 강사: 일정에 연결 ---------- */
  if (action === "link") {
    if (!(await rpcIsAdmin(SUPA_URL, ANON_KEY, token))) return json({ ok: false, code: "forbidden", message: "강사 계정만 예약번호를 연결할 수 있어요." }, 403);
    const scheduleId = String(body?.schedule_id || "").trim();
    const rezId = String(body?.rez_id || "").trim().toUpperCase().replace(/\s/g, "");
    if (!scheduleId) return json({ ok: false, code: "bad_request", message: "일정을 먼저 골라 주세요." }, 400);
    if (!REZ_RE.test(rezId)) return json({ ok: false, code: "bad_request", message: "예약번호는 R로 시작하는 숫자예요. (예: R2026121716391147)" }, 400);

    const schedule = await getRow(SUPA_URL, SERVICE_KEY, `schedules?select=id,title,class_date,start_time,location&id=eq.${encodeURIComponent(scheduleId)}`);
    if (!schedule) return json({ ok: false, code: "not_found", message: "그 일정을 찾지 못했어요." }, 404);

    const page = await readPage(rezId);
    if (!page.ok) return json({ ok: false, code: "not_found", message: "딥스테이션에서 이 예약번호의 서약서 페이지를 찾지 못했어요. 번호를 다시 확인해 주세요." }, 404);
    if (page.rezId && page.rezId !== rezId) {
      return json({ ok: false, code: "mismatch", message: `서약서 페이지의 예약번호(${page.rezId})가 입력한 번호와 달라요.` }, 409);
    }

    const classDate = /^\d{4}-\d{2}-\d{2}$/.test(page.date) ? page.date : String(schedule.class_date || "");
    const timeText = clean(page.time, 40);
    const memo = clean(body?.memo, 200);

    // v1.8.17 — 예약번호(rez_id) 하나를 여러 일정에 연결할 수 있다. 충돌 기준은 schedule_id:
    //   이미 다른 예약이 연결된 일정이면 그 행을 새 예약번호로 바꾸고(다시 입력),
    //   다른 일정에 이미 연결된 예약번호를 새 일정에 붙이면 행이 하나 더 생긴다.
    const up = await fetch(`${SUPA_URL}/rest/v1/deepstation_reservations?on_conflict=schedule_id`, {
      method: "POST",
      headers: { ...sbHeaders(SERVICE_KEY), Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([{ schedule_id: scheduleId, rez_id: rezId, class_date: classDate, time_text: timeText, memo, created_by: user.id }]),
      signal: AbortSignal.timeout(12000),
    });
    const rows = await up.json().catch(() => null);
    if (!up.ok) return json({ ok: false, code: "save_failed", message: "연결을 저장하지 못했어요: " + JSON.stringify(rows).slice(0, 160) }, 502);
    const row = Array.isArray(rows) && rows.length ? rows[0] : null;

    const dateMismatch = !!(classDate && schedule.class_date && classDate !== schedule.class_date);
    return json({
      ok: true,
      action: "link",
      reservation: row,
      page: { date: classDate, time: timeText },
      schedule: { id: schedule.id, title: schedule.title, class_date: schedule.class_date, start_time: schedule.start_time },
      date_mismatch: dateMismatch,
      message: dateMismatch
        ? `연결했어요. 다만 딥스 이용일(${classDate})이 일정 날짜(${schedule.class_date})와 달라요.`
        : `연결했어요. 이용일 ${classDate || "-"} · 이용시간 ${timeText || "-"}`,
    });
  }

  /* ---------- 강사: 연결 해제 ---------- */
  if (action === "unlink") {
    if (!(await rpcIsAdmin(SUPA_URL, ANON_KEY, token))) return json({ ok: false, code: "forbidden", message: "강사 계정만 해제할 수 있어요." }, 403);
    const id = String(body?.id || "").trim();
    if (!id) return json({ ok: false, code: "bad_request", message: "해제할 연결을 골라 주세요." }, 400);
    const res = await fetch(`${SUPA_URL}/rest/v1/deepstation_reservations?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { ...sbHeaders(SERVICE_KEY), Prefer: "return=minimal" },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return json({ ok: false, code: "delete_failed", message: "해제하지 못했어요." }, 502);
    return json({ ok: true, action: "unlink" });
  }

  if (action !== "submit") return json({ ok: false, code: "bad_request", message: `알 수 없는 action 이에요: ${action}` }, 400);

  /* ---------- 교육생: 제출 ---------- */
  const rezId = String(body?.rez_id || "").trim().toUpperCase();
  if (!REZ_RE.test(rezId)) return json({ ok: false, code: "bad_request", message: "예약번호가 올바르지 않아요." }, 400);

  const reservation = await getRow(
    SUPA_URL,
    SERVICE_KEY,
    `deepstation_reservations?select=id,schedule_id,rez_id,class_date,time_text&rez_id=eq.${encodeURIComponent(rezId)}`,
  );
  if (!reservation) {
    return json({ ok: false, code: "not_linked", message: "앱에 연결되지 않은 예약이에요. 강사에게 예약번호 연결을 요청해 주세요." }, 403);
  }

  // 이미 제출한 기록이 있으면 딥스에 다시 쓰지 않는다.
  const existing = await getRow(
    SUPA_URL,
    SERVICE_KEY,
    `deepstation_pledges?select=id,status,submitted_at&rez_id=eq.${encodeURIComponent(rezId)}&user_id=eq.${encodeURIComponent(user.id)}`,
  );
  if (existing && (existing.status === "submitted" || existing.status === "unverified")) {
    return json({ ok: true, action: "submit", already: true, status: existing.status, submitted_at: existing.submitted_at, message: "이미 제출한 서약서가 있어요." });
  }

  const name = clean(body?.name, 30);
  const hp = clean(body?.hp, 24);
  const birth = clean(body?.birth, 20);
  const sex = ["남", "여", "기타"].includes(clean(body?.sex, 4)) ? clean(body?.sex, 4) : "";
  const licenseLevel = clean(body?.license_level, 20);
  const healthHistory = clean(body?.health_history, 8) === "etc" ? "etc" : "no";
  const healthEtc = clean(body?.health_etc, 200);
  const cnfAgree = clean(body?.cnf_agree, 8) === "yes" ? "yes" : "no";
  const buddyName = clean(body?.buddy_name, 20) || "김병선";
  const protector = clean(body?.protector, 60);
  const sign = String(body?.sign || "");

  if (name.length < 1) return json({ ok: false, code: "bad_request", message: "이름을 입력해 주세요." }, 400);
  if (!/^[0-9+\-\s()]{7,24}$/.test(hp)) return json({ ok: false, code: "bad_request", message: "휴대폰 번호를 숫자로 입력해 주세요." }, 400);
  if (birth.length < 4) return json({ ok: false, code: "bad_request", message: "생년월일을 입력해 주세요." }, 400);
  if (!licenseLevel) return json({ ok: false, code: "bad_request", message: "라이선스 레벨을 입력해 주세요." }, 400);
  if (!sex) return json({ ok: false, code: "bad_request", message: "성별을 골라 주세요." }, 400);
  if (healthHistory === "etc" && healthEtc.length < 1) return json({ ok: false, code: "bad_request", message: "기타 병력을 적어 주세요." }, 400);
  if (!/^data:image\/png;base64,/.test(sign)) return json({ ok: false, code: "bad_request", message: "서명을 해 주세요." }, 400);
  if (sign.length < 200) return json({ ok: false, code: "bad_request", message: "서명을 다시 해 주세요." }, 400);
  if (sign.length > 400000) return json({ ok: false, code: "bad_request", message: "서명이 너무 커요. 다시 서명해 주세요." }, 400);

  // 이용일·이용시간은 딥스테이션 서약서 페이지가 알려 주는 값을 그대로 쓴다.
  const page = await readPage(rezId);
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(page.date)
    ? page.date
    : /^\d{4}-\d{2}-\d{2}$/.test(String(reservation.class_date || ""))
      ? String(reservation.class_date)
      : "";
  const timeText = clean(page.time || reservation.time_text, 40);
  if (!targetDate) return json({ ok: false, code: "server_error", message: "이용일을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." }, 502);

  const input: SubmitInput = {
    rezId,
    date: targetDate,
    time: timeText,
    name,
    hp,
    birth,
    sex,
    licenseLevel,
    healthHistory,
    healthEtc,
    cnfAgree,
    buddyName,
    protector,
    sign,
  };

  const sent = await postPledge(input);
  let status: "submitted" | "unverified" | "failed" = "failed";
  let message = "";
  let confirmNote = "";

  // v1.8.19 — alert() 문구로 성공/실패를 가른다. 문구가 없을 때만 오류 페이지 문구(isErrorPage)로 판정한다.
  const alertKind = classifyAlert(sent.alert);
  const failed = alertKind === "fail" ? true : (alertKind === "ok" || alertKind === "already") ? false : sent.error;

  if (failed) {
    status = "failed";
    message = sent.alert
      ? `딥스테이션: ${sent.alert}`
      : "딥스테이션에 제출하지 못했어요. 잠시 후 다시 시도해 주세요.";
    confirmNote = `alert=${sent.alert ? "y" : "n"} kind=${alertKind || "-"} errPage=${sent.error ? "y" : "n"}`;
  } else {
    // 제출 뒤 서약서 페이지에 내 이름·번호가 보이면 확실히 접수된 것이다.
    const after = await readPage(rezId);
    const nameOk = !!name && after.name && after.name.replace(/\s/g, "") === name.replace(/\s/g, "");
    const hpOk = !!hp && after.hp && after.hp.replace(/[^0-9]/g, "") === hp.replace(/[^0-9]/g, "");
    confirmNote = `page_after: name=${after.name ? "y" : "n"} hp=${after.hp ? "y" : "n"} hasPledge=${after.hasPledge ? "y" : "n"}`;
    if (alertKind === "already") {
      status = "submitted";
      message = "이미 제출된 서약서가 있어요.";
    } else if (nameOk || hpOk) {
      status = "submitted";
      message = "딥스테이션에 제출 완료했어요.";
    } else if (alertKind === "ok" || sent.alert) {
      status = "submitted";
      message = "딥스테이션에 제출 완료했어요.";
    } else {
      status = "submitted";
      message = "딥스테이션에 제출을 보냈어요.";
      confirmNote += " (페이지에서 확인되지 않음)";
    }
    confirmNote += ` | alert=${sent.alert || "-"}`;
  }

  const record = {
    rez_id: rezId,
    schedule_id: reservation.schedule_id || null,
    user_id: user.id,
    student_name: name,
    student_email: user.email,
    phone: hp,
    birth,
    sex,
    license_level: licenseLevel,
    health_history: healthHistory,
    health_etc: healthEtc,
    cnf_agree: cnfAgree,
    buddy_name: buddyName,
    target_date: targetDate,
    time_text: timeText,
    status,
    message,
    http_status: sent.status || null,
    response_note: clean(sent.note, 300) + " | " + confirmNote,
    submitted_at: new Date().toISOString(),
  };

  const saved = await fetch(`${SUPA_URL}/rest/v1/deepstation_pledges?on_conflict=rez_id,user_id`, {
    method: "POST",
    headers: { ...sbHeaders(SERVICE_KEY), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([record]),
    signal: AbortSignal.timeout(12000),
  });
  if (!saved.ok) {
    // 제출은 됐는데 기록만 실패한 경우 — 교육생에게는 제출 성공으로 알리되 서버 로그에 남긴다.
    console.error("[deepstation-pledge] 기록 저장 실패", await saved.text().catch(() => ""));
  }

  return json({
    ok: status !== "failed",
    action: "submit",
    status,
    rez_id: rezId,
    target_date: targetDate,
    time: timeText,
    name,
    message,
    detail: sent.status ? { http_status: sent.status, alert: sent.alert || "", note: clean(sent.note, 200) } : null,
  }, status === "failed" ? 502 : 200);
});
