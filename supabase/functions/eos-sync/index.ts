/* =========================================================
   선데이프리다이빙 PWA · eos-sync (Edge Function)
   ---------------------------------------------------------
   앱의 과정성취표(강사 모드) 체크를 AIDA EOS Classbook 에 그대로 반영한다.

   · 입력(JSON)
     { student_id?: uuid, student_name, email, level, checklist?, theory_done?, dry_run? }
     - student_id 를 주면 DB(student_courses)에서 이메일·이름·레벨을 다시 읽고
       eos_course_id / eos_student_id 캐시도 함께 쓴다.
     - checklist 를 생략하면 DB 값을 쓴다.
   · 권한: Supabase JWT 의 이메일이 관리자(sundayfreediving@gmail.com)일 때만 실행.
   · EOS 계정은 Edge Function Secrets(EOS_EMAIL / EOS_PASSWORD)에만 둔다.

   EOS 저장 경로(2026-12-12 실서버 검증)
   1) GET  /Login                                  → 세션 쿠키
   2) POST /fetch/fetch_check_login.php            → 인증 세션 쿠키(aida)
   3) GET  /my_courses                             → 강사 코스 목록(classbook id·제목·레벨)
   4) GET  /classbook/{id}                         → 학생·요구항목 체크 상태
   5) POST /classbook/{id}                         → 요구항목 체크(students_ids[] + req*<sid>*<req> + save)
   6) POST /fetch/fetch_modal_values_classbook.php  → 모달(세부항목·수치 칸) HTML
   7) POST /fetch/fetch_save_modal_subrequirements.php → 세부항목 체크
   8) POST /fetch/fetch_save_modal_values.php       → 수치(STA·DYN·CWT) 저장
   ========================================================= */

const EOS_BASE = "https://eos.aidainternational.org";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_ADMINS = ["sundayfreediving@gmail.com"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/* ---------------- 쿠키 항아리 ---------------- */
class Jar {
  cookies: Record<string, string> = {};
  absorb(res: Response) {
    const h = res.headers as any;
    let raws: string[] = [];
    if (typeof h.getSetCookie === "function") raws = h.getSetCookie();
    if (!raws.length) {
      const raw = res.headers.get("set-cookie") || "";
      raws = raw ? raw.split(/,(?=\s*[A-Za-z0-9_\-]+=)/) : [];
    }
    for (const raw of raws) {
      const first = String(raw).split(";")[0];
      const i = first.indexOf("=");
      if (i > 0) this.cookies[first.slice(0, i).trim()] = first.slice(i + 1).trim();
    }
  }
  header() {
    return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

type EosOpts = { form?: Record<string, string | string[]>; ajax?: boolean; referer?: string };

async function eos(jar: Jar, path: string, opts: EosOpts = {}) {
  const headers: Record<string, string> = {
    "user-agent": UA,
    accept: opts.ajax
      ? "application/json, text/javascript, */*; q=0.01"
      : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
  };
  let body: string | undefined;
  if (opts.form) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.form)) {
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
      else p.append(k, v);
    }
    body = p.toString();
    headers["content-type"] = "application/x-www-form-urlencoded; charset=UTF-8";
    headers["origin"] = EOS_BASE;
    if (opts.ajax) headers["x-requested-with"] = "XMLHttpRequest";
    if (opts.referer) headers["referer"] = opts.referer;
  }
  const cookie = jar.header();
  if (cookie) headers["cookie"] = cookie;

  const res = await fetch(EOS_BASE + path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body,
    redirect: "follow",
    signal: AbortSignal.timeout(25000),
  });
  jar.absorb(res);
  const text = await res.text().catch(() => "");
  return { status: res.status, text };
}

/* ---------------- HTML 파싱 ---------------- */
type Cell = { checked: boolean; disabled: boolean };
type EosStudent = { sid: string; email: string; name: string; cells: Record<number, Cell> };

function decode(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(Number(d)));
}

function stripTags(s: string) {
  return decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function parseClassbook(html: string) {
  const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const title = titleM ? stripTags(titleM[1]) : "";
  const students: EosStudent[] = [];
  const rowRe = /<tr>(?:(?!<\/tr>)[\s\S])*?students_ids\[\](?:(?!<\/tr>)[\s\S])*?<\/tr>/g;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(html))) {
    const row = m[0];
    const sidM = row.match(/students_ids\[\]" value="([^"]+)"/);
    const profM = row.match(/<a href="\/view_profile\/([^"]+)">([\s\S]*?)<\/a>/);
    const cells: Record<number, Cell> = {};
    const cellRe = /<td class="text-center" id="td_[^"]*_(\d+)"[^>]*>([\s\S]*?)<\/td>/g;
    let c: RegExpExecArray | null;
    while ((c = cellRe.exec(row))) {
      const tag = c[2].match(/<input[^>]*type="checkbox"[^>]*>/);
      cells[Number(c[1])] = {
        checked: !!tag && /checked="checked"/.test(tag[0]),
        disabled: !!tag && /\sdisabled/.test(tag[0]),
      };
    }
    students.push({
      sid: sidM ? sidM[1] : "",
      email: (profM ? profM[1] : "").toLowerCase(),
      name: profM ? stripTags(profM[2]).replace(/\s*\(\d+\)\s*$/, "") : "",
      cells,
    });
  }
  // 저장 폼에 실려 있던 체크 상태 — input 태그 안의 속성 순서가 항목마다 달라서
  // (값 입력형 2·3번은 checked 가 name 앞에 온다) 태그 단위로 읽는다.
  const checkedReqs: string[] = [];
  for (const tag of html.matchAll(/<input[^>]*>/g)) {
    const t = tag[0];
    if (!/type="checkbox"/.test(t) || !/checked="checked"/.test(t) || /\sdisabled/.test(t)) continue;
    const n = t.match(/name="(req\*[^"]+)"/);
    if (n && !checkedReqs.includes(n[1])) checkedReqs.push(n[1]);
  }
  // 표의 셀 상태에서도 같은 목록을 만들어 합친다(폼 파싱이 놓친 항목 보완)
  for (const s of students) {
    for (const [reqId, cell] of Object.entries(s.cells)) {
      if (!cell.checked || cell.disabled) continue;
      const n = `req*${s.sid}*${reqId}`;
      if (!checkedReqs.includes(n)) checkedReqs.push(n);
    }
  }
  return { title, students, checkedReqs };
}

type Subreq = { id: string; label: string; checked: boolean; disabled: boolean };
type ValueInput = { requirement_id: string; discipline_id: string; label: string; current: string; min: number; max: number };

function parseModal(html: string) {
  const subs: Subreq[] = [];
  const subRe = /<input[^>]*name="subreq\*[^"]*\*(\d+)"[^>]*>[\s\S]*?<label[^>]*>([\s\S]*?)<\/label>/g;
  let m: RegExpExecArray | null;
  while ((m = subRe.exec(html))) {
    const tag = m[0].slice(0, m[0].indexOf(">") + 1);
    subs.push({
      id: m[1],
      label: stripTags(m[2]),
      checked: /checked="checked"/.test(tag),
      disabled: /disabled/.test(tag),
    });
  }
  const values: ValueInput[] = [];
  const valRe =
    /<label for="value\*[^"]*"[^>]*>([\s\S]*?)<\/label>\s*<input type="text"[^>]*name="value\*[^"]*\*(\d+)\*(\d+)"[^>]*value="([^"]*)"[^>]*>\s*<input type="hidden" id="min\*[^"]*" value="(\d+)"[^>]*>\s*<input type="hidden" id="max\*[^"]*" value="(\d+)"/g;
  while ((m = valRe.exec(html))) {
    values.push({
      label: stripTags(m[1]),
      requirement_id: m[2],
      discipline_id: m[3],
      current: decode(m[4]).trim(),
      min: Number(m[5]) || 0,
      max: Number(m[6]) || 0,
    });
  }
  return { subs, values };
}

type Card = { id: string; title: string; level: string };

function parseCourses(html: string): Card[] {
  const cards: Card[] = [];
  const re = /<a[^>]*href="\/classbook\/(\d+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]*href="\/classbook\/\d+"|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const fields = [...m[3].matchAll(/<p class="field__lbl[^"]*">([\s\S]*?)<\/p>/g)].map((x) => stripTags(x[1]));
    cards.push({ id: m[1], title: stripTags(m[2]), level: (fields[0] || "").toUpperCase() });
  }
  return cards;
}

function normLabel(s: string) {
  return decode(s).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/* ---------------- 앱 ↔ EOS 매핑 ---------------- */
const PREFIX: Record<string, string> = { AIDA2: "a2", AIDA3: "a3", AIDA4: "a4" };
const THEORY_ITEM: Record<string, string> = { AIDA2: "a2-t-3", AIDA3: "a3-t-4", AIDA4: "a4-t-6" };
const FIRST_AID_ITEM: Record<string, string> = { AIDA4: "a4-t-3" };
const VALUE_ITEM: Record<string, Record<string, string>> = {
  AIDA2: { STA: "a2-p-5", DYN: "a2-p-9", CWT: "a2-d-10" },
  AIDA3: { STA: "a3-p-2", DYN: "a3-p-8", CWT: "a3-d-9" },
  AIDA4: {}, // AIDA4 는 EOS 에 수치 입력칸이 없다
};

const REQ_NAME: Record<number, string> = {
  1: "Theory Exam",
  2: "Pool Requirements",
  3: "Open Water Requirements",
  4: "Medical Certificate",
  5: "First Aid Certificate",
  6: "AIDA1 Pool Requirements",
};

// EOS 세부항목 라벨(정규화) → 앱 항목 id
const SUBREQ_MAP: Record<string, Record<string, Record<string, string>>> = {
  AIDA2: {
    "2": {
      snrkl300morswim200m: "a2-p-1",
      relaxation: "a2-p-2",
      breathing: "a2-p-3",
      stabuddying: "a2-p-4",
      starescue: "a2-p-6",
      dynbuddying: "a2-p-7",
      dynfinning: "a2-p-8",
      dynrescue: "a2-p-10",
    },
    "3": {
      fim: "a2-d-1",
      lanyardqroptional: "a2-d-2",
      controlledturn: "a2-d-3",
      equalization: "a2-d-4",
      duckdives: "a2-d-5",
      cwtbodypositioning: "a2-d-6",
      cwtlineorientation: "a2-d-7",
      cwtfinning: "a2-d-8",
      cwtbuddying: "a2-d-9",
      surfacerescue: "a2-d-11",
      rescue510m: "a2-d-12",
    },
  },
  AIDA3: {
    "2": {
      stabuddying: "a3-p-1",
      starescue: "a3-p-3",
      dynbuoyancy: "a3-p-4",
      dyncotable: "a3-p-5",
      dynbuddying: "a3-p-6",
      dynfinning: "a3-p-7",
      dynrescue: "a3-p-9",
    },
    "3": {
      neutralbuoyancy: "a3-d-1",
      lanyardquickrelease: "a3-d-2",
      controlledturn: "a3-d-3",
      lossofmasks10m: "a3-d-4",
      armsonlyascents15m: "a3-d-5",
      cwtlineorientation: "a3-d-6",
      cwtfinning: "a3-d-7",
      cwtbuddying: "a3-d-8",
      freefall: "a3-d-10",
      frenzelequalization: "a3-d-11",
      surfacerescue: "a3-d-12",
      tow50m: "a3-d-13",
      rescue1015m: "a3-d-14",
    },
  },
  AIDA4: {
    "2": {
      stacoaching: "a4-p-1",
      starescue: "a4-p-3",
      dynfinning: "a4-p-5",
      dynsafety70m: "a4-p-6",
      dyntrainingsession: "a4-p-7",
      dynrescue: "a4-p-8",
    },
    "3": {
      linesetupknots: "a4-d-1",
      frc: "a4-d-2",
      mouthfill: "a4-d-3",
      frcmouthfill: "a4-d-4",
      lossof1fins20m: "a4-d-5",
      lossofmasks20m: "a4-d-6",
      vwoptional: "a4-d-7",
      rescue20m: "a4-d-9",
      rescue15m1fin: "a4-d-10",
      tow50mtoboatshore: "a4-d-11",
      tow50mtoboattshore: "a4-d-11",
      tow50mtoboatshore2: "a4-d-11",
    },
  },
};

/* ---------------- 앱 수치 파싱 ---------------- */
function parseTime(v: string): number | null {
  const m = String(v || "").trim().match(/^(\d{1,3}):([0-5]\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return null;
}
function parseDist(v: string): number | null {
  const m = String(v || "").replace(",", ".").match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}
function fmtTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

type Desired = {
  medical: boolean;
  theory: boolean;
  firstAid: boolean;
  values: Record<string, number>;
  checks: Record<string, boolean>;
};

function desiredFromChecklist(level: string, checklist: Record<string, any>, theoryDone: boolean): Desired {
  const p = PREFIX[level] || "a2";
  const ck = checklist || {};
  const vals = (ck._item_values || {}) as Record<string, string>;
  const checks: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(ck)) if (v === true) checks[k] = true;

  const values: Record<string, number> = {};
  const vi = VALUE_ITEM[level] || {};
  if (vi.STA) {
    const t = parseTime(vals[vi.STA] || "");
    if (t) values.STA = t;
  }
  if (vi.DYN) {
    const d = parseDist(vals[vi.DYN] || "");
    if (d) values.DYN = d;
  }
  if (vi.CWT) {
    const d = parseDist(vals[vi.CWT] || "");
    if (d) values.CWT = d;
  }
  return {
    medical: !!(checks[`${p}-t-1`] && checks[`${p}-t-2`]),
    theory: !!(theoryDone || checks[THEORY_ITEM[level] || ""]),
    firstAid: !!(FIRST_AID_ITEM[level] && checks[FIRST_AID_ITEM[level]]),
    values,
    checks,
  };
}

/* ---------------- Supabase 헬퍼 ---------------- */
function sbHeaders(key: string, token?: string) {
  return { apikey: key, "Content-Type": "application/json", Authorization: `Bearer ${token || key}` };
}

async function getUserEmail(url: string, key: string, token: string) {
  try {
    const res = await fetch(`${url}/auth/v1/user`, { headers: sbHeaders(key, token), signal: AbortSignal.timeout(10000) });
    if (!res.ok) return "";
    const d = await res.json().catch(() => null);
    return String(d?.email || "").toLowerCase();
  } catch (_e) {
    return "";
  }
}

async function loadRow(url: string, key: string, id: string) {
  try {
    const res = await fetch(
      `${url}/rest/v1/student_courses?select=id,email,student_name,level,theory_done,checklist,eos_course_id,eos_student_id&id=eq.${encodeURIComponent(id)}&limit=1`,
      { headers: sbHeaders(key), signal: AbortSignal.timeout(10000) },
    );
    if (!res.ok) return null;
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  } catch (_e) {
    return null;
  }
}

async function saveCache(url: string, key: string, id: string, courseId: string, studentUuid: string) {
  try {
    await fetch(`${url}/rest/v1/student_courses?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { ...sbHeaders(key), Prefer: "return=minimal" },
      body: JSON.stringify({ eos_course_id: courseId, eos_student_id: studentUuid, eos_synced_at: new Date().toISOString() }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (_e) {
    /* 캐시 실패는 동기화 결과에 영향 없음 */
  }
}

/* ---------------- 본체 ---------------- */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed", message: "POST only" }, 405);

  const SUPA_URL = Deno.env.get("SUPABASE_URL") || "";
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || SERVICE_KEY;
  const EOS_EMAIL = Deno.env.get("EOS_EMAIL") || "";
  const EOS_PASSWORD = Deno.env.get("EOS_PASSWORD") || "";
  const ADMINS = (Deno.env.get("SYNC_ADMIN_EMAILS") || DEFAULT_ADMINS.join(","))
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

  if (!SUPA_URL || !SERVICE_KEY) return json({ ok: false, code: "server_error", message: "서버 설정이 비어 있어요." }, 500);
  if (!EOS_EMAIL || !EOS_PASSWORD) return json({ ok: false, code: "server_error", message: "EOS 계정 시크릿이 없어요." }, 500);

  // 1) 관리자 확인
  const auth = req.headers.get("authorization") || "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return json({ ok: false, code: "unauthorized", message: "로그인이 필요해요." }, 401);
  const callerEmail = await getUserEmail(SUPA_URL, ANON_KEY, token);
  if (!callerEmail || !ADMINS.includes(callerEmail)) {
    return json({ ok: false, code: "forbidden", message: "관리자만 EOS 동기화를 쓸 수 있어요." }, 403);
  }

  // 2) 입력
  let body: any = null;
  try {
    body = await req.json();
  } catch (_e) {
    return json({ ok: false, code: "bad_request", message: "JSON 본문이 필요해요." }, 400);
  }
  const dryRun = !!body?.dry_run;
  const rowId = String(body?.student_id || "").trim();
  const row = rowId ? await loadRow(SUPA_URL, SERVICE_KEY, rowId) : null;

  const levelRaw = String(body?.level || row?.level || "AIDA2").toUpperCase();
  const levelKey = PREFIX[levelRaw] ? levelRaw : "AIDA2";
  const studentName = String(body?.student_name || row?.student_name || "").trim();
  const studentEmail = String(body?.email || row?.email || "").toLowerCase().trim();
  const checklist = (body?.checklist && typeof body.checklist === "object" ? body.checklist : row?.checklist) || {};
  const theoryDone = body?.theory_done === undefined ? !!row?.theory_done : !!body.theory_done;

  if (!studentName && !studentEmail) {
    return json({ ok: false, code: "bad_request", message: "교육생 이름이나 이메일이 필요해요." }, 400);
  }

  const desired = desiredFromChecklist(levelKey, checklist, theoryDone);
  const log: string[] = [];
  const skipped: any[] = [];
  const missing: string[] = [];
  const synced: any[] = [];

  try {
    /* 3) EOS 로그인 (요청당 1회) */
    const jar = new Jar();
    await eos(jar, "/Login");
    const login = await eos(jar, "/fetch/fetch_check_login.php", {
      ajax: true,
      form: { email: EOS_EMAIL, password: EOS_PASSWORD },
      referer: `${EOS_BASE}/Login`,
    });
    let err = "";
    try {
      err = String(JSON.parse(login.text)?.err || "");
    } catch (_e) {
      err = "login_parse";
    }
    if (err.trim()) {
      const locked = /lock|잠|too many/i.test(err);
      return json(
        {
          ok: false,
          code: locked ? "eos_locked" : "eos_login_failed",
          message: locked ? "AIDA 로그인이 잠겨 있어요. 8분 뒤에 다시 시도해 주세요." : `AIDA 로그인 실패: ${err}`,
        },
        locked ? 423 : 502,
      );
    }

    /* 4) 코스 찾기 */
    const cards = parseCourses((await eos(jar, "/my_courses")).text);
    let matched: { courseId: string; courseTitle: string; student: EosStudent; html: string } | null = null;

    // 4-1) 저장해 둔 매핑이 있으면 그 코스를 먼저 — 단, 레벨이 바뀌었으면(승급) 쓰지 않는다
    const cachedCard = cards.find((c) => c.id === String(row?.eos_course_id || ""));
    const cacheLevelOk = !cachedCard || cachedCard.level.includes(levelKey);
    if (row?.eos_course_id && cacheLevelOk) {
      const cached = await eos(jar, `/classbook/${row.eos_course_id}`);
      if (cached.status === 200 && cached.text.includes("students_ids")) {
        const parsed = parseClassbook(cached.text);
        const hit =
          parsed.students.find((s) => row?.eos_student_id && s.sid === row.eos_student_id) ||
          parsed.students.find((s) => studentEmail && s.email === studentEmail);
        if (hit) matched = { courseId: String(row.eos_course_id), courseTitle: parsed.title, student: hit, html: cached.text };
      }
    }

    // 4-2) 없으면 목록에서 후보 추리기(레벨 + 제목의 이름/이메일)
    const candidates: Card[] = [];
    const push = (c: Card) => {
      if (c && !candidates.some((x) => x.id === c.id)) candidates.push(c);
    };
    if (!matched) {
      const sameLevel = cards.filter((c) => c.level.includes(levelKey));
      const nName = studentName.replace(/\s*님$/, "").replace(/\s/g, "");
      const localPart = studentEmail.split("@")[0].toLowerCase();
      sameLevel.filter((c) => nName && c.title.replace(/\s/g, "").includes(nName)).forEach(push);
      sameLevel.filter((c) => localPart && c.title.toLowerCase().includes(localPart)).forEach(push);
      if (!candidates.length) sameLevel.slice(0, 4).forEach(push);

      for (const card of candidates.slice(0, 6)) {
        const page = await eos(jar, `/classbook/${card.id}`);
        if (page.status !== 200 || !page.text.includes("students_ids")) continue;
        const parsed = parseClassbook(page.text);
        const hit = parsed.students.find((s) => studentEmail && s.email && s.email === studentEmail);
        if (hit) {
          matched = { courseId: card.id, courseTitle: parsed.title || card.title, student: hit, html: page.text };
          break;
        }
      }
    }

    if (!matched) {
      return json({
        ok: true,
        code: "no_course",
        status: "no_course",
        student: { name: studentName, email: studentEmail, level: levelKey },
        message: "EOS 에서 이 교육생이 들어 있는 코스를 찾지 못했어요.",
        scanned: candidates.slice(0, 6).map((c) => `${c.id} ${c.title}`),
      });
    }

    const { courseId, courseTitle, student } = matched;
    const parsed = parseClassbook(matched.html);
    const cur = student.cells;

    const reqsToCheck = new Set<number>();
    const subreqSaves: { id: string; label: string; appItem: string }[] = [];
    const valueSaves: { requirement_id: string; discipline_id: string; value: string; label: string }[] = [];

    const wantCheck = (req: number) => {
      const label = REQ_NAME[req] || String(req);
      const cell = cur[req];
      if (!cell) {
        skipped.push({ requirement: label, reason: "EOS 에 이 항목이 없음" });
        return false;
      }
      if (cell.disabled) {
        skipped.push({ requirement: label, reason: cell.checked ? "이미 완료(잠김)" : "EOS 에서 잠겨 있음" });
        return false;
      }
      if (cell.checked) return false;
      reqsToCheck.add(req);
      synced.push({ requirement: label, action: "checked" });
      return true;
    };

    /* 5) 요구항목 — 의료진술서(4)·응급처치(5)·이론시험(1) */
    if (desired.medical) wantCheck(4);
    else if (cur[4] && !cur[4].checked) missing.push("의료진술서·면책동의서");
    if (levelKey === "AIDA4" && desired.firstAid) wantCheck(5);
    if (desired.theory) wantCheck(1);
    else if (cur[1] && !cur[1].checked) missing.push("이론시험");

    /* 6) 수영장(2)·개방수역(3) 모달 — 세부항목 + 수치 */
    async function handleRequirement(reqId: number, groupPrefix: string) {
      const cell = cur[reqId];
      if (!cell || cell.disabled) return;
      const map = (SUBREQ_MAP[levelKey] || {})[String(reqId)] || {};
      const appItems = new Set(Object.values(map));
      const hasItem = [...appItems].some((id) => desired.checks[id]);
      const hasValue = reqId === 2
        ? desired.values.STA !== undefined || desired.values.DYN !== undefined
        : desired.values.CWT !== undefined;
      if (!hasItem && !hasValue) return;

      const modalRes = await eos(jar, "/fetch/fetch_modal_values_classbook.php", {
        ajax: true,
        form: { requirement_id: String(reqId), user_id: student.sid, course_id: courseId },
        referer: `${EOS_BASE}/classbook/${courseId}`,
      });
      let modal: any = null;
      try {
        modal = JSON.parse(modalRes.text);
      } catch (_e) {
        skipped.push({ requirement: REQ_NAME[reqId], reason: "EOS 모달을 읽지 못함" });
        return;
      }
      const { subs, values } = parseModal(String(modal?.html || ""));

      // 모달이 잠겨 있으면(수료 처리 등으로 status≠1, 세부항목이 모두 disabled) 아무것도 바꾸지 않는다
      const modalLocked =
        (modal?.student_status_id !== undefined && Number(modal.student_status_id) !== 1) ||
        (subs.length > 0 && subs.every((s) => s.disabled));
      if (modalLocked) {
        skipped.push({ requirement: REQ_NAME[reqId], reason: cell.checked ? "이미 완료(잠김)" : "EOS 에서 잠겨 있음" });
        return;
      }

      let unmapped = 0;
      const willCheck = new Set<string>();
      for (const sub of subs) {
        const appItem = map[normLabel(sub.label)];
        if (!appItem) {
          unmapped += 1;
          continue;
        }
        if (!desired.checks[appItem] || sub.checked) continue;
        willCheck.add(sub.id);
        subreqSaves.push({ id: sub.id, label: sub.label, appItem });
      }
      if (unmapped) log.push(`${REQ_NAME[reqId]}: 대응 없는 세부항목 ${unmapped}개`);

      // 수치 (STA·DYN·CWT)
      const savedDisc = new Set<string>();
      for (const v of values) {
        const key = normLabel(v.label).toUpperCase();
        const appValue = desired.values[key];
        if (appValue === undefined) continue;
        const shown = key === "STA" ? fmtTime(appValue) : `${appValue}m`;
        const okMin = !v.min || appValue >= v.min;
        const okMax = !v.max || appValue <= v.max;
        if (!okMin || !okMax) {
          skipped.push({
            requirement: `${REQ_NAME[reqId]} ${key}`,
            reason: `앱 값 ${shown} 이 EOS 기준 밖 (최소 ${key === "STA" ? fmtTime(v.min) : v.min + "m"}${v.max ? `, 최대 ${key === "STA" ? fmtTime(v.max) : v.max + "m"}` : ""})`,
          });
          continue;
        }
        const same = key === "STA" ? parseTime(v.current) === appValue : parseDist(v.current) === appValue;
        if (!same) {
          valueSaves.push({
            requirement_id: v.requirement_id,
            discipline_id: v.discipline_id,
            value: key === "STA" ? fmtTime(appValue) : String(appValue),
            label: `${REQ_NAME[reqId]} ${key}`,
          });
        }
        savedDisc.add(v.discipline_id);
      }

      const allSubs = subs.length > 0 && subs.every((s) => s.checked || willCheck.has(s.id));
      const allValues = values.every((v) => {
        if (v.current) return true;
        const key = normLabel(v.label).toUpperCase();
        return savedDisc.has(v.discipline_id) && desired.values[key] !== undefined;
      });
      if (allSubs && allValues && !cell.checked) {
        reqsToCheck.add(reqId);
        synced.push({ requirement: REQ_NAME[reqId], action: "checked" });
      } else if (!allSubs) {
        const rest = subs.filter((s) => !s.checked && !willCheck.has(s.id)).map((s) => s.label);
        if (rest.length) {
          missing.push(`${REQ_NAME[reqId]} 세부 ${rest.length}개: ${rest.slice(0, 3).join(", ")}${rest.length > 3 ? " 외" : ""}`);
        }
      } else if (!allValues) {
        const need = values.filter((v) => !v.current && !savedDisc.has(v.discipline_id)).map((v) => v.label);
        missing.push(`${REQ_NAME[reqId]} 수치: ${need.join(", ")}`);
      }
      if (!subs.length && !values.length) log.push(`${REQ_NAME[reqId]}: EOS 모달에 세부항목·수치 없음`);
    }

    await handleRequirement(2, `${PREFIX[levelKey]}-p-`);
    await handleRequirement(3, `${PREFIX[levelKey]}-d-`);

    if (dryRun) {
      return json({
        ok: true,
        code: reqsToCheck.size || subreqSaves.length || valueSaves.length ? "synced" : "already",
        status: "dry_run",
        dry_run: true,
        course_id: courseId,
        course_title: courseTitle,
        student: { name: student.name, email: student.email, level: levelKey },
        current: Object.fromEntries(Object.entries(cur).map(([k, v]) => [REQ_NAME[Number(k)] || k, v.checked])),
        plan: { reqs: [...reqsToCheck].map((r) => REQ_NAME[r]), subreqs: subreqSaves.map((s) => s.label), values: valueSaves.map((v) => `${v.label} ${v.value}`) },
        synced,
        skipped,
        missing,
        log,
        message: "모의 실행(저장하지 않음)",
      });
    }

    /* 7) 저장 */
    for (const s of subreqSaves) {
      const r = await eos(jar, "/fetch/fetch_save_modal_subrequirements.php", {
        ajax: true,
        form: { subrequirement_id: s.id, checked: "true" },
        referer: `${EOS_BASE}/classbook/${courseId}`,
      });
      if (r.status !== 200) skipped.push({ requirement: s.label, reason: `세부항목 저장 실패(${r.status})` });
    }
    if (valueSaves.length) {
      const form: Record<string, string> = {};
      valueSaves.forEach((v, i) => {
        form[`inputs[${i}][requirement_id]`] = v.requirement_id;
        form[`inputs[${i}][student_id]`] = student.sid;
        form[`inputs[${i}][discipline_id]`] = v.discipline_id;
        form[`inputs[${i}][course_id]`] = courseId;
        form[`inputs[${i}][value]`] = v.value;
      });
      form["create_update"] = "1";
      const r = await eos(jar, "/fetch/fetch_save_modal_values.php", { ajax: true, form, referer: `${EOS_BASE}/classbook/${courseId}` });
      if (r.status !== 200) skipped.push({ requirement: "수치", reason: `저장 실패(${r.status})` });
    }

    // 요구항목 체크는 '새로 체크할 것이 있을 때만' 전송한다.
    // 폼에는 이 페이지 학생들의 체크된 항목을 모두 담아야 다른 항목이 풀리지 않는다.
    if (reqsToCheck.size) {
      const checkedNames = parsed.checkedReqs.slice();
      for (const reqId of reqsToCheck) {
        const n = `req*${student.sid}*${reqId}`;
        if (!checkedNames.includes(n)) checkedNames.push(n);
      }
      const ids = parsed.students.map((s) => s.sid).filter(Boolean);
      const form: Record<string, string | string[]> = { "students_ids[]": ids, save: "Save" };
      checkedNames.forEach((n) => (form[n] = "on"));
      const saveRes = await eos(jar, `/classbook/${courseId}`, { form, referer: `${EOS_BASE}/classbook/${courseId}` });
      if (saveRes.status !== 200) {
        return json({ ok: false, code: "save_failed", message: `EOS 저장 실패(${saveRes.status})`, course_id: courseId }, 502);
      }
    }

    /* 8) 저장 후 재확인 + 안전망 */
    let after = parseClassbook((await eos(jar, `/classbook/${courseId}`)).text);
    let afterStudent =
      after.students.find((s) => s.sid === student.sid) || after.students.find((s) => s.email === student.email);

    // 저장 전에 체크돼 있던 항목이 풀렸으면 그대로 되살린다(다른 도구의 실수 방지)
    const lost: number[] = [];
    if (afterStudent) {
      for (const [k, before] of Object.entries(cur)) {
        const id = Number(k);
        if (before.checked && !before.disabled && afterStudent.cells[id] && !afterStudent.cells[id].checked) lost.push(id);
      }
    }
    if (lost.length) {
      const names = after.checkedReqs.slice();
      for (const id of lost) {
        const n = `req*${student.sid}*${id}`;
        if (!names.includes(n)) names.push(n);
      }
      const form: Record<string, string | string[]> = { "students_ids[]": after.students.map((s) => s.sid).filter(Boolean), save: "Save" };
      names.forEach((n) => (form[n] = "on"));
      await eos(jar, `/classbook/${courseId}`, { form, referer: `${EOS_BASE}/classbook/${courseId}` });
      log.push(`풀렸던 항목 복구: ${lost.map((r) => REQ_NAME[r] || r).join(", ")}`);
      after = parseClassbook((await eos(jar, `/classbook/${courseId}`)).text);
      afterStudent = after.students.find((s) => s.sid === student.sid) || after.students.find((s) => s.email === student.email);
    }

    const confirmed: Record<string, boolean> = {};
    if (afterStudent) {
      for (const [k, v] of Object.entries(afterStudent.cells)) {
        const name = REQ_NAME[Number(k)];
        if (name) confirmed[name] = v.checked;
      }
    }

    if (rowId) await saveCache(SUPA_URL, SERVICE_KEY, rowId, courseId, student.sid);

    const changed = reqsToCheck.size + subreqSaves.length + valueSaves.length;
    return json({
      ok: true,
      code: changed ? "synced" : "already",
      status: changed ? "synced" : "already",
      course_id: courseId,
      course_title: courseTitle,
      student: { name: afterStudent?.name || student.name, email: student.email, level: levelKey },
      synced,
      values_saved: valueSaves.map((v) => `${v.label} ${v.value}`),
      subreqs_saved: subreqSaves.length,
      skipped,
      missing,
      confirmed,
      log,
      message: changed
        ? `EOS 반영 완료 (요구항목 ${reqsToCheck.size} · 세부 ${subreqSaves.length} · 수치 ${valueSaves.length})`
        : "EOS 가 이미 앱과 같은 상태예요.",
    });
  } catch (e) {
    console.error("eos-sync error", String(e));
    return json({ ok: false, code: "error", message: `EOS 동기화 중 오류: ${String(e).slice(0, 200)}` }, 502);
  }
});
