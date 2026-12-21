/* =========================================================
   선데이프리다이빙 PWA · eos-sync (Edge Function)
   ---------------------------------------------------------
   앱의 과정성취표(강사 모드) 체크를 AIDA EOS Classbook 에 그대로 반영한다.

   · 입력(JSON)
     { student_id?: uuid, student_name, email, level, checklist?, theory_done?, dry_run? }
     - student_id 를 주면 DB(student_courses)에서 이메일·이름·레벨을 다시 읽고
       eos_course_id / eos_student_id 캐시도 함께 쓴다.
     - checklist 를 생략하면 DB 값을 쓴다.
     - action: "certify" 를 주면 성취표 동기화 대신 **자격증 발급 신청 + PayPal 결제창 주소**를
       돌려준다(v1.8.2). 결제는 절대 대신하지 않는다 — 주소만 만들어 준다.
     { action: "pull", student_id } · { action: "pull_all", cursor?, budget_ms? }
     - v1.8.3 — **EOS → 앱 역방향 동기화**. EOS Classbook 에 이미 체크된 요구항목·세부항목·수치를
       앱 student_courses 로 가져온다(교육생이 EOS 에서 온라인으로 통과한 Theory Exam 포함).
       앱에만 체크돼 있고 EOS 에 없는 항목은 지우지 않는다(OR 합집합 병합).
       pull_all 은 코스 목록을 cursor 부터 훑고, 시간 예산이 차면 done:false + next_cursor 로
       돌려준다(앱이 이어서 호출). DB 쓰기는 EOS 에서 확인된 항목을 더하는 방향뿐이다.
     - v1.8.4 — **AIDA EOS Online Exam(Brillium) 이론시험 점수**까지 가져온다.
       `/students_in_brillium/{courseId}` 의 강습생별 Edit 링크(`/student_in_brillium/{sid}/{examId}`)
       에서 Exam History 의 Grade 를 읽어 `_item_values[a2-t-3|a3-t-4|a4-t-6]`(점수)에 넣는다.
       앱에 이미 점수가 적혀 있으면 덮지 않는다.
   · 권한: Supabase JWT 의 이메일이 관리자 계정일 때만 실행.
     (이메일 평문은 코드·저장소에 두지 않고 SHA-256 해시로만 비교한다)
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

   자격증 발급 경로(2026-12-13 실서버 확인)
   9)  GET  /payments                              → Pending Payment 인보이스 목록·강사 UUID
   10) POST /classbook/{id}  students_selected[]={sid} + certify=Certify Selected → 발급 신청(인보이스 생성)
   11) POST /checkout_payment  instructor·paypal·selected_invoices[] → HTML 안 id="link_text" 값
       = 로그인 없이 열리는 AIDA 공식 외부 PayPal 결제창 주소(external_paypal?code=…)
   ========================================================= */

const EOS_BASE = "https://eos.aidainternational.org";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// 관리자 판별 — 이메일 평문 대신 SHA-256 해시(소문자 64자)로 비교합니다.
// (Edge Function Secrets 의 SYNC_ADMIN_EMAILS 가 있으면 그 이메일들도 같이 허용합니다)
const DEFAULT_ADMIN_HASHES = ["938197327883a9ba32df01e3897fbcf5f02ee32b95f2ff8cacc042ae6d23aae0"];

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s).toLowerCase()));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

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
type EosStudent = {
  sid: string;
  email: string;
  name: string;
  cells: Record<number, Cell>;
  // 같은 행(row) HTML — 자격증 발급 상태를 이 안에서 읽는다
  row?: string;
  // 이미 결제 대기(Pending Payment) 인보이스가 있으면 그 번호 — 행의 /payments/pending#payment_<id> 링크
  invoice?: string;
  // EOS 가 이 강습생을 지금 자격증 발급 대상으로 보고 있으면 true (students_selected[] 체크박스가 행에 있음)
  certifiable?: boolean;
  // 상태 칸(Added / Pending Payment / Certified)과 발급 가능 레벨 칸(AIDA1 / AIDA2 Pool / -)
  status?: string;
  readyLevel?: string;
};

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
    const pendingM = row.match(/\/payments\/pending#payment_(\d+)/);
    // 행의 마지막 두 칸 = 상태 · 발급 가능 레벨
    const tailTds = row.split('<td class="text-center"').slice(1).slice(-2).map((x) => stripTags(x.split("</td>")[0]));
    students.push({
      sid: sidM ? sidM[1] : "",
      email: (profM ? profM[1] : "").toLowerCase(),
      name: profM ? stripTags(profM[2]).replace(/\s*\(\d+\)\s*$/, "") : "",
      cells,
      row,
      invoice: pendingM ? pendingM[1] : "",
      certifiable: /name="students_selected\[\]"/.test(row),
      status: tailTds[0] || "",
      readyLevel: tailTds[1] || "",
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

/* ---------------- /payments (결제 페이지) 파싱 ---------------- */
type Invoice = {
  id: string;
  name: string;
  courseId: string;
  level: string;
  status: string;
  date: string;
  amount: number;
};

// /payments 의 인보이스 카드 한 건씩 — 카드(<div class=" cart card-body shadow">)마다
// 인보이스 번호·학생 이름·코스 링크·상태·날짜·금액을 읽는다.
function parseInvoices(html: string): Invoice[] {
  const out: Invoice[] = [];
  for (const block of html.split('<div class=" cart card-body shadow">').slice(1)) {
    const moneyM = block.match(/<span id="payment_(\d+)">\s*([\d.,]+)\s*<\/span>/);
    if (!moneyM) continue;
    const titles = [...block.matchAll(/<p class="item__title">([\s\S]*?)<\/p>/g)].map((x) => stripTags(x[1]));
    const fields = [...block.matchAll(/<p class="field__lbl">([\s\S]*?)<\/p>/g)].map((x) => stripTags(x[1]));
    const courseM = block.match(/<a href="\/classbook\/(\d+)"[^>]*>([\s\S]*?)<\/a>/);
    out.push({
      id: moneyM[1],
      name: titles[1] || "",
      courseId: courseM ? courseM[1] : "",
      level: courseM ? stripTags(courseM[2]).toUpperCase() : "",
      status: fields[1] || "",
      date: fields[2] || "",
      amount: Number(String(moneyM[2]).replace(",", ".")) || 0,
    });
  }
  return out;
}

function parseInstructor(html: string) {
  const m = html.match(/name="instructor"\s+value="([^"]+)"/);
  return m ? m[1] : "";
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

// v1.8.15 — 강사가 직접 "안 했다"고 확인한 항목은 EOS 클래스북에 체크가 남아 있어도 앱으로 가져오지 않는다.
//   · EOS pull 은 OR 합집합이라 체크를 지울 수 없어, 이런 항목은 애초에 더하지 않도록 막는다.
//   · 이메일 평문은 저장소에 두지 않는다 — SHA-256 해시로만 찾는다.
//   · 2026-12-22 강사 확인 1: AIDA3 "50m tow"(50m 끌기, a3-d-13)는 하지 못했음 — EOS 세부항목엔 체크가 남아 있음.
//   · 2026-12-22 강사 확인 2: AIDA3 "수심 빼고 다 했어" — EOS 개방수역(Open Water Requirements)엔 체크가 남아 있음.
//     (나중에 실제로 수심을 완료해 EOS에 체크하면 이 목록에서 빼면 된다)
const PULL_HOLD: Record<string, string[]> = {
  "2aa8d54eddf99baa885abfc1cc43efee7fe41857e9bafbf78cfb457ccf94c657": ["a3-d-13"],
  "0d556fac47124d5aa69e7f2e806f87d0159b4effd8b6847226f7474551ee5628": [
    "a3-d-1", "a3-d-2", "a3-d-3", "a3-d-4", "a3-d-5", "a3-d-6", "a3-d-7",
    "a3-d-8", "a3-d-9", "a3-d-10", "a3-d-11", "a3-d-12", "a3-d-13", "a3-d-14",
  ],
};
async function pullHeldIds(email: string): Promise<Set<string>> {
  const key = String(email || "").toLowerCase().trim();
  if (!key) return new Set();
  return new Set(PULL_HOLD[await sha256Hex(key)] || []);
}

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
      dynco2table: "a3-p-5",
      dynbuddying: "a3-p-6",
      dynfinning: "a3-p-7",
      dynrescue: "a3-p-9",
    },
    "3": {
      neutralbuoyancy: "a3-d-1",
      lanyardquickrelease: "a3-d-2",
      controlledturn: "a3-d-3",
      lossofmask10m: "a3-d-4",
      armsonlyascent15m: "a3-d-5",
      cwtlineorientation: "a3-d-6",
      cwtfinning: "a3-d-7",
      cwtbuddying: "a3-d-8",
      freefall: "a3-d-10",
      frenzelequalization: "a3-d-11",
      surfacerescue: "a3-d-12",
      "50mtow": "a3-d-13",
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

/* =========================================================
   v1.8.3 · EOS → 앱 역방향 동기화 (pull / pull_all)
   ---------------------------------------------------------
   · EOS Classbook 의 요구항목(Theory Exam·Medical Certificate·Pool/Open Water)과
     모달의 세부항목·수치(STA·DYN·CWT)를 앱 EDU_PLANS 항목 id 로 옮긴다.
   · 병합은 OR(합집합): EOS 에서 체크된 것은 true 로 더하고, 앱에만 있던 체크는 그대로 둔다.
     `_check_dates`·`_pool_sessions`·메모는 건드리지 않는다.
   ========================================================= */

function rangeIds(prefix: string, from: number, to: number) {
  const out: string[] = [];
  for (let i = from; i <= to; i += 1) out.push(`${prefix}-${i}`);
  return out;
}

// 과정별 제한수역·개방수역 앱 항목 (EOS 요구항목이 통째로 체크되면 이 항목들이 모두 통과한 것)
const GROUP_ITEMS: Record<string, { pool: string[]; depth: string[] }> = {
  AIDA2: { pool: rangeIds("a2-p", 1, 10), depth: rangeIds("a2-d", 1, 12) },
  AIDA3: { pool: rangeIds("a3-p", 1, 9), depth: rangeIds("a3-d", 1, 14) },
  AIDA4: { pool: rangeIds("a4-p", 1, 8), depth: rangeIds("a4-d", 1, 11) },
};
// '선택 사항' 항목 — 요구항목이 통째로 체크돼도 대신 체크하지 않는다(강사가 직접 판단)
const OPTIONAL_ITEMS = new Set(["a2-d-2", "a4-d-7"]);

// 앱 과정 항목 id → 사람이 읽는 이름 (변경 내역 요약용)
const ITEM_LABEL: Record<string, string> = {
  "a2-t-1": "의료진술서", "a2-t-2": "책임면제 동의서", "a2-t-3": "이론시험",
  "a3-t-1": "의료진술서", "a3-t-2": "책임면제 동의서", "a3-t-4": "이론시험",
  "a4-t-1": "의료진술서", "a4-t-2": "책임면제 동의서", "a4-t-3": "응급처치 사본", "a4-t-6": "이론시험",
  "a2-p-5": "STA", "a2-p-9": "DYN", "a2-d-10": "CWT",
  "a3-p-2": "STA", "a3-p-8": "DYN", "a3-d-9": "CWT",
};

type PullRow = {
  id: string;
  email: string;
  student_name: string;
  level: string;
  theory_done: boolean;
  theory_at: string | null;
  checklist: Record<string, any>;
  eos_course_id?: string | null;
  eos_student_id?: string | null;
};

const PULL_SELECT = "id,email,student_name,level,theory_done,theory_at,checklist,eos_course_id,eos_student_id";

async function loadPullRows(url: string, key: string, id?: string): Promise<PullRow[]> {
  let qs = `/rest/v1/student_courses?select=${PULL_SELECT}&order=student_name.asc&limit=500`;
  if (id) qs += `&id=eq.${encodeURIComponent(id)}`;
  const res = await fetch(`${url}${qs}`, { headers: sbHeaders(key), signal: AbortSignal.timeout(12000) });
  if (!res.ok) return [];
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? (rows as PullRow[]) : [];
}

async function eosLogin(
  jar: Jar,
  email: string,
  password: string,
): Promise<{ ok: boolean; status?: number; code?: string; message?: string }> {
  await eos(jar, "/Login");
  const login = await eos(jar, "/fetch/fetch_check_login.php", {
    ajax: true,
    form: { email, password },
    referer: `${EOS_BASE}/Login`,
  });
  let err = "";
  try {
    err = String(JSON.parse(login.text)?.err || "");
  } catch (_e) {
    err = "login_parse";
  }
  if (!err.trim()) return { ok: true };
  const locked = /lock|잠|too many/i.test(err);
  return {
    ok: false,
    status: locked ? 423 : 502,
    code: locked ? "eos_locked" : "eos_login_failed",
    message: locked ? "AIDA 로그인이 잠겨 있어요. 8분 뒤에 다시 시도해 주세요." : `AIDA 로그인 실패: ${err}`,
  };
}

function numText(n: number) {
  return String(Math.round(n * 10) / 10);
}

type MergeOut = {
  checklist: Record<string, any>;
  theoryDone: boolean;
  theoryExam: boolean;
  added: string[];
  values: Record<string, string>;
  grade: string;
  groupHits: { pool: boolean; depth: boolean };
};

// EOS 학생 한 명의 상태를 앱 행에 OR 로 합친다.
//  · subs/values 는 요구항목 2·3 모달에서 읽은 세부항목·수치 (못 읽었으면 빈 배열)
//  · grade 는 Brillium 온라인 이론시험 점수 (없으면 "")
function mergeEosIntoRow(
  row: PullRow,
  levelKey: string,
  student: EosStudent,
  subs: Record<number, Subreq[]>,
  values: Record<number, ValueInput[]>,
  grade?: string,
  held?: Set<string>,
): MergeOut {
  const checklist: Record<string, any> = JSON.parse(JSON.stringify(row.checklist || {}));
  const added: string[] = [];
  const hold = held || new Set<string>();
  const add = (id?: string) => {
    if (!id) return;
    if (hold.has(id)) return; // 강사가 "안 했다"고 확인한 항목은 EOS 에 체크가 있어도 더하지 않는다 (v1.8.15)
    if (checklist[id] === true) return;
    checklist[id] = true;
    if (!added.includes(id)) added.push(id);
  };

  const p = PREFIX[levelKey] || "a2";
  const cur = student.cells || {};
  const isChecked = (req: number) => !!(cur[req] && cur[req].checked);

  // 강의실 — 이론시험 / 의료진술서·면책동의서 / (AIDA4) 응급처치
  const theoryExam = isChecked(1);
  if (theoryExam) add(THEORY_ITEM[levelKey]);
  if (isChecked(4)) {
    add(`${p}-t-1`);
    add(`${p}-t-2`);
  }
  if (levelKey === "AIDA4" && isChecked(5)) add(FIRST_AID_ITEM[levelKey]);

  // 제한수역·개방수역 — 요구항목이 통째로 체크됐으면 그 그룹 항목을 모두 채운다
  const groupHits = { pool: false, depth: false };
  const fillGroup = (reqId: number, list: string[]) => {
    if (!isChecked(reqId)) return false;
    const before = added.length;
    list.forEach((id) => { if (!OPTIONAL_ITEMS.has(id)) add(id); });
    return added.length > before;
  };
  const gi = GROUP_ITEMS[levelKey] || { pool: [], depth: [] };
  groupHits.pool = fillGroup(2, gi.pool);
  groupHits.depth = fillGroup(3, gi.depth);

  // 요구항목이 아직 통째로 체크되지 않았어도, 개별 세부항목이 체크돼 있으면 그 항목만 옮긴다
  for (const reqId of [2, 3]) {
    const map = (SUBREQ_MAP[levelKey] || {})[String(reqId)] || {};
    for (const sub of subs[reqId] || []) {
      if (!sub.checked) continue;
      add(map[normLabel(sub.label)]);
    }
  }

  // 수치 — EOS 에 기록된 STA·DYN·CWT 를 앱 기록 칸에 넣고 그 항목도 체크한다
  const vi = (VALUE_ITEM[levelKey] || {}) as Record<string, string>;
  const itemValues: Record<string, any> = Object.assign({}, (checklist["_item_values"] || {}));
  const savedValues: Record<string, string> = {};
  for (const reqId of [2, 3]) {
    for (const v of values[reqId] || []) {
      const key = normLabel(v.label).toUpperCase();
      const appItem = vi[key];
      if (!appItem || !v.current) continue;
      let text = "";
      if (key === "STA") {
        const t = parseTime(v.current);
        if (t) text = fmtTime(t);
      } else {
        const d = parseDist(v.current);
        if (d !== null) text = numText(d);
      }
      if (!text) continue;
      // 앱에 이미 기록된 수치가 있으면 덮지 않는다 — 앱이 최신이고, EOS 값은 비어 있을 때만 채운다
      const existing = String(itemValues[appItem] ?? "").trim();
      if (!existing) {
        itemValues[appItem] = text;
        savedValues[appItem] = text;
      }
      add(appItem);
    }
  }
  if (Object.keys(itemValues).length) checklist["_item_values"] = itemValues;

  // 이론시험 점수 — EOS 온라인 시험(Brillium) Grade 를 앱 점수칸에 넣는다 (v1.8.4)
  //   · 이론시험이 체크된 항목에만 점수를 붙인다(체크 없이 점수만 있으면 화면에 안 보인다)
  //   · 앱에 이미 점수가 적혀 있으면 덮지 않는다
  const theoryItem = THEORY_ITEM[levelKey] || "";
  let gradeSaved = "";
  const score = String(grade || "").trim();
  if (score && theoryItem && checklist[theoryItem] === true) {
    const existingScore = String(itemValues[theoryItem] ?? "").trim();
    if (!existingScore) {
      itemValues[theoryItem] = score;
      savedValues[theoryItem] = score;
      gradeSaved = score;
      checklist["_item_values"] = itemValues;
    }
  }

  return {
    checklist,
    theoryDone: !!(row.theory_done || theoryExam),
    theoryExam,
    added,
    values: savedValues,
    grade: gradeSaved,
    groupHits,
  };
}

function changeSummary(levelKey: string, out: MergeOut) {
  const parts: string[] = [];
  if (out.theoryExam) parts.push("이론시험 통과");
  const labels = out.added.map((id) => ITEM_LABEL[id]).filter((x) => !!x && x !== "이론시험");
  if (labels.length) parts.push(labels.join("·"));
  const gi = GROUP_ITEMS[levelKey] || { pool: [], depth: [] };
  if (out.groupHits.pool) parts.push(`${gi.pool.length}개 제한수역`);
  if (out.groupHits.depth) parts.push(`${gi.depth.length}개 개방수역`);
  const vals = Object.entries(out.values)
    .filter(([id]) => id !== THEORY_ITEM[levelKey])
    .map(([id, v]) => `${ITEM_LABEL[id] || id} ${v}`);
  if (vals.length) parts.push(vals.join(", "));
  if (out.grade) parts.push(`이론시험 ${out.grade}점`);
  return Array.from(new Set(parts)).join(" · ");
}

/* ---------------- Brillium 온라인 이론시험 점수 (v1.8.4) ---------------- */
type BrilliumStudent = { name: string; sid: string; examId: string; invite: string; profile: string };

function normName(s: string) {
  return decode(String(s || ""))
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

// /students_in_brillium/{courseId} — 이름 · Invite · Last Invitation · Edit(/student_in_brillium/{sid}/{examId})
function parseBrilliumList(html: string): BrilliumStudent[] {
  const out: BrilliumStudent[] = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const row = m[1];
    const edit = row.match(/href="\/student_in_brillium\/(\d+)\/(\d+)"/);
    if (!edit) continue;
    const prof = row.match(/<a href="\/view_profile\/([^"]+)">([\s\S]*?)<\/a>/);
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => stripTags(x[1]));
    out.push({
      sid: edit[1],
      examId: edit[2],
      name: prof ? stripTags(prof[2]) : cells[0] || "",
      invite: cells[2] || "",
      profile: prof ? prof[1] : "",
    });
  }
  return out;
}

// /student_in_brillium/{sid}/{examId} — Exam History 표에서 Passed 행의 Grade(0~100)를 읽는다.
//   여러 번 응시했으면 가장 높은 점수를 쓴다(합격한 응시 중 최고).
type ExamResult = { grade: string; passed: boolean; date: string };

function parseExamResult(html: string): ExamResult | null {
  type Cand = { grade: number; date: string; passed: boolean };
  const cands: Cand[] = [];
  const push = (c: Cand) => { if (c.grade >= 0 && c.grade <= 100) cands.push(c); };

  // 1) 표 헤더의 Grade · 상태 · Date 열 위치를 찾아 그 열만 읽는다(가장 정확)
  for (const t of html.matchAll(/<table[\s\S]*?<\/table>/g)) {
    const table = t[0];
    const headRow = table.match(/<tr[^>]*>([\s\S]*?)<\/tr>/);
    if (!headRow) continue;
    const heads = [...headRow[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((x) => stripTags(x[1]).toLowerCase());
    const gi = heads.findIndex((h) => h.includes("grade"));
    if (gi < 0) continue;
    const si = heads.findIndex((h) => /상태|status/.test(h));
    const di = heads.findIndex((h) => /date|날짜/.test(h));
    for (const r of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => stripTags(x[1]));
      if (cells.length <= gi) continue;
      const gRaw = cells[gi].replace(/[^\d.,]/g, "").replace(",", ".");
      const n = Number(gRaw);
      if (!gRaw || isNaN(n)) continue;
      push({
        grade: n,
        passed: si >= 0 ? /^passed$/i.test(cells[si] || "") : true,
        date: di >= 0 ? cells[di] || "" : "",
      });
    }
  }

  // 2) 헤더를 못 찾았을 때의 안전망 — Passed/Failed 가 있는 행에서 0~100 숫자를 점수로 본다
  if (!cands.length) {
    for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => stripTags(x[1]));
      if (!cells.length) continue;
      const passed = cells.some((c) => /^passed$/i.test(c));
      const failed = cells.some((c) => /^failed$/i.test(c));
      if (!passed && !failed) continue;
      let score: number | null = null;
      for (const c of cells) {
        if (/^\d{1,3}([.,]\d+)?$/.test(c)) {
          const n = Number(c.replace(",", "."));
          if (n >= 0 && n <= 100 && (score === null || n > score)) score = n;
        }
      }
      if (score === null) continue;
      const date = cells.find((c) => /\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(c)) || "";
      push({ grade: score, date, passed });
    }
  }

  if (!cands.length) return null;
  // 여러 번 응시했으면 합격한 응시 중 최고 점수
  let best = cands[0];
  for (const c of cands) {
    if (c.passed && !best.passed) best = c;
    else if (c.passed === best.passed && c.grade > best.grade) best = c;
  }
  return { grade: String(Math.round(best.grade)), passed: best.passed, date: best.date };
}

async function readModalHtml(jar: Jar, courseId: string, sid: string, reqId: number): Promise<string> {
  const res = await eos(jar, "/fetch/fetch_modal_values_classbook.php", {
    ajax: true,
    form: { requirement_id: String(reqId), user_id: sid, course_id: courseId },
    referer: `${EOS_BASE}/classbook/${courseId}`,
  });
  try {
    const m = JSON.parse(res.text);
    return String(m?.html || "");
  } catch (_e) {
    return "";
  }
}

// 코스의 Brillium 강습생 목록 — 페이지가 나뉘어 있으면 ?page=N 으로 이어 읽는다(최대 4쪽).
async function readBrilliumList(jar: Jar, courseId: string): Promise<BrilliumStudent[]> {
  const first = await eos(jar, `/students_in_brillium/${courseId}`);
  if (first.status !== 200) return [];
  const all = parseBrilliumList(first.text);
  const pages = [...first.text.matchAll(/pagination-target="(\d+)"/g)].map((m) => Number(m[1]));
  const maxPage = Math.min(pages.length ? Math.max(...pages) : 1, 4);
  for (let p = 2; p <= maxPage; p += 1) {
    const next = await eos(jar, `/students_in_brillium/${courseId}?page=${p}`);
    if (next.status !== 200) break;
    let fresh = 0;
    for (const st of parseBrilliumList(next.text)) {
      if (all.some((x) => x.sid === st.sid)) continue;
      all.push(st);
      fresh += 1;
    }
    if (!fresh) break;
  }
  return all;
}

// 한 강습생의 이론시험 점수 — 강습생 목록과 상세 페이지를 한 번씩만 읽도록 캐시를 쓴다.
type BrilliumCache = {
  list: Map<string, BrilliumStudent[]>;
  grade: Map<string, string>;
};

function newBrilliumCache(): BrilliumCache {
  return { list: new Map(), grade: new Map() };
}

async function readTheoryGrade(
  jar: Jar,
  cache: BrilliumCache,
  courseId: string,
  student: EosStudent,
): Promise<{ grade: string; passed: boolean }> {
  let list = cache.list.get(courseId);
  if (!list) {
    list = await readBrilliumList(jar, courseId);
    cache.list.set(courseId, list);
  }
  const hit =
    list.find((b) => b.sid === student.sid) ||
    list.find((b) => b.profile && b.profile === student.sid) ||
    list.find((b) => normName(b.name) && normName(b.name) === normName(student.name));
  if (!hit) return { grade: "", passed: false };
  const key = `${courseId}:${hit.sid}`;
  const cached = cache.grade.get(key);
  if (cached !== undefined) {
    return { grade: cached, passed: !!cached };
  }
  const page = await eos(jar, `/student_in_brillium/${hit.sid}/${hit.examId}`);
  const res = page.status === 200 ? parseExamResult(page.text) : null;
  const grade = res ? res.grade : "";
  cache.grade.set(key, grade);
  return { grade, passed: !!res?.passed };
}

async function saveMerged(url: string, key: string, row: PullRow, courseId: string, sid: string, out: MergeOut) {
  const patch: Record<string, any> = {
    checklist: out.checklist,
    theory_done: out.theoryDone,
    eos_course_id: courseId,
    eos_student_id: sid,
    eos_synced_at: new Date().toISOString(),
  };
  const res = await fetch(`${url}/rest/v1/student_courses?id=eq.${encodeURIComponent(row.id)}`, {
    method: "PATCH",
    headers: { ...sbHeaders(key), Prefer: "return=minimal" },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(12000),
  });
  return res.ok;
}

function courseLevelKey(card: Card): string {
  const m = String(card.level || "").toUpperCase().match(/AIDA\s*([234])/);
  return m ? `AIDA${m[1]}` : "";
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

/* ---------------- 코스·강습생 찾기 ---------------- */
type Located = { courseId: string; courseTitle: string; student: EosStudent; html: string };

async function findStudent(
  jar: Jar,
  row: any,
  levelKey: string,
  studentName: string,
  studentEmail: string,
): Promise<{ matched: Located | null; cards: Card[]; scanned: string[] }> {
  const cards = parseCourses((await eos(jar, "/my_courses")).text);
  let matched: Located | null = null;

  // 저장해 둔 매핑이 있으면 그 코스를 먼저 — 단, 레벨이 바뀌었으면(승급) 쓰지 않는다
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

  // 없으면 목록에서 후보 추리기(레벨 + 제목의 이름/이메일)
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

  return { matched, cards, scanned: candidates.slice(0, 6).map((c) => `${c.id} ${c.title}`) };
}

/* ---------------- 자격증 발급 신청 + PayPal 결제창 ---------------- */
type CertifyArgs = {
  jar: Jar;
  rowId: string;
  courseId: string;
  courseTitle: string;
  student: EosStudent;
  parsed: { title: string; students: EosStudent[]; checkedReqs: string[] };
  levelKey: string;
  studentName: string;
  studentEmail: string;
  dryRun: boolean;
};

// 9) /payments 에서 인보이스·강사 UUID 10) 필요하면 발급 신청 11) 결제창 주소 추출
//    ⚠ PayPal 결제를 실행하거나 승인하지 않는다. 주소만 만든다.
async function certifyStudent(a: CertifyArgs) {
  const { jar, courseId, courseTitle, student, parsed } = a;
  const me = { name: student.name || a.studentName, email: student.email || a.studentEmail, level: a.levelKey };

  const payPage = await eos(jar, "/payments");
  if (payPage.status !== 200) {
    return json({ ok: false, code: "payments_failed", message: `EOS 결제 페이지를 열지 못했어요(${payPage.status}).` }, 502);
  }
  const instructor = parseInstructor(payPage.text);
  const before = parseInvoices(payPage.text);
  let latest = before;

  // 이미 결제 대기 인보이스가 있으면 새로 발급 신청하지 않고 그 인보이스로 결제창을 연다
  let invoiceId = String(student.invoice || "");
  let alreadyPending = !!invoiceId;

  if (!invoiceId) {
    // EOS 가 아직 발급 대상으로 보지 않으면(행에 students_selected[] 가 없으면) 신청하지 않는다
    if (!student.certifiable && /certified/i.test(student.status || "")) {
      return json(
        {
          ok: false,
          code: "already_certified",
          message: "EOS 에서 이미 자격증이 발급된 강습생이에요. 다시 발급하려면 EOS 에서 수료를 먼저 취소해야 해요.",
          course_id: courseId,
          course_title: courseTitle,
          student: me,
        },
        409,
      );
    }
    // 발급 가능 레벨이 앱 과정과 다르면(예: EOS 는 AIDA1 만) 잘못된 레벨로 신청하지 않고 멈춘다
    const ready = String(student.readyLevel || "").trim();
    if (student.certifiable && ready && ready !== "-" && !ready.toUpperCase().includes(a.levelKey)) {
      return json(
        {
          ok: false,
          code: "level_mismatch",
          message: `EOS 는 이 강습생을 ${ready} 로만 발급할 수 있다고 보고 있어요. 앱 과정(${a.levelKey})과 달라 신청하지 않았어요. EOS Classbook 을 확인해 주세요.`,
          course_id: courseId,
          course_title: courseTitle,
          student: me,
          ready_level: ready,
        },
        409,
      );
    }
    if (!student.certifiable) {
      const unmet = Object.entries(student.cells)
        .filter(([, c]) => !c.checked)
        .map(([id]) => REQ_NAME[Number(id)] || String(id));
      const locked = Object.entries(student.cells).filter(([, c]) => !c.checked && c.disabled).map(([id]) => REQ_NAME[Number(id)] || String(id));
      return json(
        {
          ok: false,
          code: "not_ready",
          message:
            "EOS 가 이 강습생의 자격증 발급 조건이 아직 다 충족되지 않았다고 보고 있어요." +
            (unmet.length ? ` 남은 요구항목: ${unmet.join(", ")}` : ""),
          course_id: courseId,
          course_title: courseTitle,
          student: me,
          unmet,
          locked,
        },
        409,
      );
    }
    if (a.dryRun) {
      return json({
        ok: true,
        code: "ready",
        status: "dry_run",
        dry_run: true,
        action: "certify",
        course_id: courseId,
        course_title: courseTitle,
        student: me,
        certifiable: true,
        already_pending: false,
        message: "발급 신청이 가능한 상태예요(모의 실행 — 신청하지 않음).",
      });
    }

    // 10) 발급 신청 — 같은 폼에 실려 있던 요구항목 체크를 그대로 함께 보내 다른 항목이 풀리지 않게 한다
    const ids = parsed.students.map((s) => s.sid).filter(Boolean);
    const form: Record<string, string | string[]> = {
      "students_ids[]": ids,
      "students_selected[]": student.sid,
      certify: "Certify Selected",
    };
    parsed.checkedReqs.forEach((n) => (form[n] = "on"));
    const res = await eos(jar, `/classbook/${courseId}`, { form, referer: `${EOS_BASE}/classbook/${courseId}` });
    if (res.status !== 200) {
      return json({ ok: false, code: "certify_failed", message: `EOS 발급 신청 실패(${res.status}).`, course_id: courseId }, 502);
    }

    // 방금 생긴 인보이스 — 강습생 행의 Pending Payment 링크에서 먼저 찾고, 없으면 /payments 새 목록에서 찾는다
    const afterHtml = res.text.includes("students_ids") ? res.text : (await eos(jar, `/classbook/${courseId}`)).text;
    const after = parseClassbook(afterHtml);
    const afterStudent = after.students.find((s) => s.sid === student.sid) || after.students.find((s) => s.email && s.email === student.email);
    invoiceId = String(afterStudent?.invoice || "");
    if (!invoiceId) {
      const known = new Set(before.map((i) => i.id));
      latest = parseInvoices((await eos(jar, "/payments")).text);
      const fresh = latest.filter((i) => !known.has(i.id) && i.courseId === courseId);
      if (fresh.length) invoiceId = fresh[0].id;
    }
    if (!invoiceId) {
      return json(
        {
          ok: false,
          code: "no_invoice",
          message: "EOS 에 발급 신청은 전송했지만 결제 대기 인보이스를 찾지 못했어요. AIDA EOS 결제 페이지에서 확인해 주세요.",
          course_id: courseId,
          course_title: courseTitle,
          student: me,
        },
        502,
      );
    }
  }

  // 인보이스 금액·정보
  const inv = latest.find((i) => i.id === invoiceId) || before.find((i) => i.id === invoiceId);

  if (a.dryRun) {
    return json({
      ok: true,
      code: "already_pending",
      status: "dry_run",
      dry_run: true,
      action: "certify",
      course_id: courseId,
      course_title: courseTitle,
      student: me,
      invoice_id: invoiceId,
      amount_text: inv ? `${inv.amount} €` : "",
      already_pending: true,
      message: "이미 결제 대기 인보이스가 있어요(모의 실행 — 결제창 주소는 만들지 않음).",
    });
  }

  // 11) 공식 외부 PayPal 결제창 주소 — EOS 로그인 없이 열리는 링크
  let paymentUrl = "";
  if (instructor) {
    const payRes = await eos(jar, "/checkout_payment", {
      form: { instructor, paypal: "", "selected_invoices[]": invoiceId },
      referer: `${EOS_BASE}/payments`,
    });
    const linkM = payRes.text.match(/id="link_text"\s+value="([^"]+)"/);
    if (linkM) paymentUrl = decode(linkM[1]).trim();
  }

  if (a.rowId) {
    // 발급한 코스·강습생을 매핑 캐시에 남긴다(다음 동기화가 바로 찾도록)
    const supaUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (supaUrl && serviceKey) await saveCache(supaUrl, serviceKey, a.rowId, courseId, student.sid);
  }

  return json({
    ok: true,
    code: "certified",
    status: "certified",
    action: "certify",
    course_id: courseId,
    course_title: courseTitle,
    student: me,
    invoice_id: invoiceId,
    amount: inv ? inv.amount : null,
    amount_text: inv ? `${inv.amount} €` : "",
    payment_url: paymentUrl,
    already_pending: alreadyPending,
    message: alreadyPending ? "이미 결제 대기 인보이스가 있어 그 인보이스로 결제창을 열었어요." : "EOS 에 자격증 발급을 신청했어요. 아래 결제창에서 직접 결제해 주세요.",
  });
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
  const ADMIN_EMAILS = (Deno.env.get("SYNC_ADMIN_EMAILS") || "")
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
  const callerIsAdmin = !!callerEmail && (
    ADMIN_EMAILS.includes(callerEmail) ||
    DEFAULT_ADMIN_HASHES.includes(await sha256Hex(callerEmail))
  );
  if (!callerIsAdmin) {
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
  // "certify" = 자격증 발급 신청 + PayPal 결제창 주소 (기본값은 성취표 동기화)
  const action = String(body?.action || body?.mode || "sync").toLowerCase();
  if (action !== "sync" && action !== "certify" && action !== "pull" && action !== "pull_all") {
    return json({ ok: false, code: "bad_request", message: `알 수 없는 action 이에요: ${action}` }, 400);
  }

  /* v1.8.3 · EOS → 앱 (역방향) — EOS 는 읽기만 하고 바꾸지 않는다 */
  if (action === "pull" || action === "pull_all") {
    try {
      const jar = new Jar();
      const login = await eosLogin(jar, EOS_EMAIL, EOS_PASSWORD);
      if (!login.ok) return json({ ok: false, code: login.code, message: login.message }, login.status || 502);

      /* 단일 교육생 */
      if (action === "pull") {
        const oneId = String(body?.student_id || "").trim();
        if (!oneId) return json({ ok: false, code: "bad_request", message: "student_id 가 필요해요." }, 400);
        const rows = await loadPullRows(SUPA_URL, SERVICE_KEY, oneId);
        const row = rows[0];
        if (!row) return json({ ok: false, code: "not_found", message: "앱에서 교육생을 찾지 못했어요." }, 404);
        const levelKey = PREFIX[String(row.level || "").toUpperCase()] ? String(row.level).toUpperCase() : "AIDA2";
        const found = await findStudent(jar, row, levelKey, row.student_name || "", String(row.email || "").toLowerCase());
        if (!found.matched) {
          return json({
            ok: true,
            code: "no_course",
            student: { name: row.student_name, email: row.email, level: levelKey },
            message: "EOS 에서 이 교육생이 들어 있는 코스를 찾지 못했어요.",
            scanned: found.scanned,
          });
        }
        const { courseId, courseTitle, student } = found.matched;
        const subs: Record<number, Subreq[]> = {};
        const values: Record<number, ValueInput[]> = {};
        for (const reqId of [2, 3]) {
          const parsed = parseModal(await readModalHtml(jar, courseId, student.sid, reqId));
          subs[reqId] = parsed.subs;
          values[reqId] = parsed.values;
        }
        // v1.8.4 — 이론시험이 체크돼 있는데 앱에 점수가 비어 있을 때만 Brillium 시험 페이지를 읽는다
        const pullCache = newBrilliumCache();
        const theoryItem = THEORY_ITEM[levelKey] || "";
        const theoryCheckedNow =
          !!(student.cells[1] && student.cells[1].checked) ||
          !!(row.checklist && row.checklist[theoryItem] === true);
        const scoreNow = row.checklist && row.checklist._item_values
          ? String(row.checklist._item_values[theoryItem] ?? "").trim()
          : "";
        const grade = theoryCheckedNow && !scoreNow ? (await readTheoryGrade(jar, pullCache, courseId, student)).grade : "";
        const out = mergeEosIntoRow(row, levelKey, student, subs, values, grade, await pullHeldIds(row.email));
        const theoryChanged = out.theoryDone !== !!row.theory_done;
        const valueChanged = Object.keys(out.values).length;
        let saved = true;
        if (out.added.length || theoryChanged || valueChanged) saved = await saveMerged(SUPA_URL, SERVICE_KEY, row, courseId, student.sid, out);
        else await saveCache(SUPA_URL, SERVICE_KEY, row.id, courseId, student.sid);
        return json({
          ok: true,
          code: out.added.length || valueChanged ? "pulled" : "already",
          action: "pull",
          course_id: courseId,
          course_title: courseTitle,
          student: { name: student.name || row.student_name, email: student.email || row.email, level: levelKey },
          theory_exam: out.theoryExam,
          theory_done: out.theoryDone,
          exam_grade: out.grade,
          added: out.added,
          values: out.values,
          summary: changeSummary(levelKey, out),
          saved,
          message: out.added.length || valueChanged
            ? `EOS 에서 ${out.added.length + valueChanged}개 항목을 가져왔어요.`
            : "앱이 이미 EOS 와 같은 상태예요.",
        });
      }

      /* 전체 — 코스 목록을 cursor 부터 훑고, 시간 예산이 차면 이어서 호출하게 돌려준다 */
      const startedAt = Date.now();
      const budget = Math.min(Math.max(Number(body?.budget_ms) || 80000, 15000), 110000);
      let cursor = Math.max(0, Number(body?.cursor) || 0);
      const rows = await loadPullRows(SUPA_URL, SERVICE_KEY);
      if (!rows.length) {
        return json({ ok: true, code: "no_students", action: "pull_all", done: true, updated: 0, message: "앱에 등록된 교육생이 없어요." });
      }

      const byEmail = new Map<string, PullRow>();
      rows.forEach((r) => { if (r.email) byEmail.set(String(r.email).toLowerCase().trim(), r); });

      const cards = parseCourses((await eos(jar, "/my_courses")).text)
        .filter((c) => !!courseLevelKey(c))
        .filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i);

      const changes: any[] = [];
      const scanned: string[] = [];
      const bcache = newBrilliumCache();
      type Pending = { row: PullRow; courseId: string; sid: string; title: string; out: MergeOut; added: Set<string>; values: Record<string, string>; theoryExam: boolean; grade: string };
      const pending = new Map<string, Pending>();

      while (cursor < cards.length) {
        if (Date.now() - startedAt > budget) break;
        const card = cards[cursor];
        cursor += 1;
        const page = await eos(jar, `/classbook/${card.id}`);
        if (page.status !== 200 || !page.text.includes("students_ids")) continue;
        const parsed = parseClassbook(page.text);
        scanned.push(`${card.id} ${parsed.title || card.title}`);
        const titleFlat = String(parsed.title || card.title || "").replace(/\s/g, "");

        for (const st of parsed.students) {
          // 앱 교육생 찾기 — 이메일 → 저장된 EOS 학생 id → (코스 제목에 이름이 있을 때) 이름
          let row = st.email ? byEmail.get(String(st.email).toLowerCase()) : undefined;
          if (!row) {
            row = rows.find((r) => String(r.eos_course_id || "") === String(card.id) && String(r.eos_student_id || "") === String(st.sid));
          }
          if (!row && st.name) {
            const flat = st.name.replace(/\s/g, "");
            if (flat && titleFlat.includes(flat)) {
              row = rows.find((r) => String(r.student_name || "").replace(/\s/g, "").replace(/님$/, "") === flat);
            }
          }
          if (!row) continue;

          const levelKey = PREFIX[String(row.level || "").toUpperCase()] ? String(row.level).toUpperCase() : "AIDA2";
          // 레벨이 다른 코스(예: AIDA1 만 있는 코스)는 앱 성취표에 대응되지 않는다
          if (courseLevelKey(card) !== levelKey) continue;
          const prev = pending.get(row.id);

          const subs: Record<number, Subreq[]> = {};
          const values: Record<number, ValueInput[]> = {};
          for (const reqId of [2, 3]) {
            if (Date.now() - startedAt > budget) break;
            const pm = parseModal(await readModalHtml(jar, card.id, st.sid, reqId));
            subs[reqId] = pm.subs;
            values[reqId] = pm.values;
          }

          // 같은 교육생이 여러 코스에 있으면 한 행에 이어서 합친다(저장은 맨 마지막에 한 번)
          const base: PullRow = prev ? { ...row, checklist: prev.out.checklist, theory_done: prev.out.theoryDone } : row;
          // v1.8.4 — 이론시험이 체크된 학생만, 앱에 점수가 비어 있을 때만 Brillium 점수를 읽는다
          const theoryItem = THEORY_ITEM[levelKey] || "";
          const baseChecked = base.checklist || {};
          const baseScore = baseChecked._item_values ? String(baseChecked._item_values[theoryItem] ?? "").trim() : "";
          const theoryCheckedNow = !!(st.cells[1] && st.cells[1].checked) || baseChecked[theoryItem] === true;
          let grade = prev?.grade || "";
          if (!grade && theoryCheckedNow && !baseScore) {
            if (Date.now() - startedAt > budget) break;
            grade = (await readTheoryGrade(jar, bcache, card.id, st)).grade;
          }
          const out = mergeEosIntoRow(base, levelKey, st, subs, values, grade, await pullHeldIds(row.email));
          if (!prev) {
            pending.set(row.id, {
              row, courseId: card.id, sid: st.sid, title: parsed.title || card.title,
              out, added: new Set(out.added), values: { ...out.values }, theoryExam: out.theoryExam, grade,
            });
          } else {
            out.added.forEach((id) => prev.added.add(id));
            Object.assign(prev.values, out.values);
            prev.theoryExam = prev.theoryExam || out.theoryExam;
            prev.grade = grade;
            prev.out = out;
          }
        }
      }

      let failed = 0;
      let updated = 0;
      for (const ent of pending.values()) {
        const { row, out } = ent;
        const theoryChanged = out.theoryDone !== !!row.theory_done;
        const valueChanged = Object.keys(ent.values).length;
        if (!ent.added.size && !theoryChanged && !valueChanged) continue;
        const merged: MergeOut = { ...out, added: Array.from(ent.added), values: ent.values, theoryExam: ent.theoryExam, grade: ent.grade };
        const saved = await saveMerged(SUPA_URL, SERVICE_KEY, row, ent.courseId, ent.sid, merged);
        if (!saved) { failed += 1; continue; }
        updated += 1;
        changes.push({
          name: row.student_name || "",
          email: row.email,
          level: PREFIX[String(row.level || "").toUpperCase()] ? String(row.level).toUpperCase() : "AIDA2",
          course_id: ent.courseId,
          course_title: ent.title,
          theory_exam: ent.theoryExam,
          exam_grade: ent.grade,
          added: Array.from(ent.added),
          values: ent.values,
          summary: changeSummary(PREFIX[String(row.level || "").toUpperCase()] ? String(row.level).toUpperCase() : "AIDA2", merged),
        });
      }

      const done = cursor >= cards.length;
      return json({
        ok: true,
        code: done ? "pulled" : "partial",
        action: "pull_all",
        done,
        cursor,
        next_cursor: done ? null : cursor,
        total_courses: cards.length,
        scanned_courses: scanned.length,
        students_in_app: rows.length,
        matched: pending.size,
        updated,
        failed,
        changes,
        elapsed_ms: Date.now() - startedAt,
        message: done
          ? `EOS 전수 확인 완료 — ${updated}명 갱신` + (failed ? ` (저장 실패 ${failed}명)` : "")
          : `코스 ${cursor}/${cards.length} 까지 확인 — 이어서 계속합니다.`,
      });
    } catch (e) {
      console.error("eos-sync pull error", String(e));
      return json({ ok: false, code: "error", message: `EOS 불러오기 중 오류: ${String(e).slice(0, 200)}` }, 502);
    }
  }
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
    const found = await findStudent(jar, row, levelKey, studentName, studentEmail);
    const matched = found.matched;

    if (!matched) {
      return json({
        ok: true,
        code: "no_course",
        status: "no_course",
        student: { name: studentName, email: studentEmail, level: levelKey },
        message: "EOS 에서 이 교육생이 들어 있는 코스를 찾지 못했어요.",
        scanned: found.scanned,
      });
    }

    const { courseId, courseTitle, student } = matched;
    const parsed = parseClassbook(matched.html);

    /* 4-3) 자격증 발급 신청 + PayPal 결제창 (v1.8.2) */
    //   결제는 절대 하지 않는다 — EOS 가 만든 공식 외부 PayPal 결제창 주소만 돌려준다.
    if (action === "certify") {
      return await certifyStudent({
        jar, rowId, courseId, courseTitle, student, parsed,
        levelKey, studentName, studentEmail, dryRun,
      });
    }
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
