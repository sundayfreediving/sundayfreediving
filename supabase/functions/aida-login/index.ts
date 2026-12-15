/* =========================================================
   선데이프리다이빙 PWA · aida-login (Edge Function)
   ---------------------------------------------------------
   교육생이 앱에 따로 회원가입하지 않아도, AIDA EOS 계정
   (이메일 + 비밀번호)만 넣으면 곧바로 앱에 로그인된다.

   1) EOS 로그인 페이지에서 세션 쿠키(PHPSESSID·AWSALB)를 받고
   2) /fetch/fetch_check_login.php 로 이메일·비밀번호를 확인한 뒤
   3) Supabase 유저를 확보(없으면 생성)하고 magiclink 토큰을 돌려준다.
   브라우저는 sb.auth.verifyOtp({ token_hash, type: 'magiclink' }) 로
   바로 세션을 만든다. (v1.7.2)
   ========================================================= */

const EOS_BASE = "https://eos.aidainternational.org";

// EOS는 브라우저가 아닌 요청을 막아 두는 경우가 있어 실제 브라우저 UA를 쓴다.
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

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

/** 응답의 Set-Cookie들을 "a=1; b=2" 형태의 Cookie 헤더로 합친다. */
function cookieHeaderFrom(res: Response): string {
  const h = res.headers as any;
  let raws: string[] = [];
  if (typeof h.getSetCookie === "function") {
    raws = h.getSetCookie();
  } else {
    const raw = res.headers.get("set-cookie") || "";
    // Expires 값의 쉼표와 구분 쉼표를 나눈다.
    raws = raw.split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
  }
  const jar: Record<string, string> = {};
  for (const raw of raws) {
    const first = String(raw).split(";")[0];
    const i = first.indexOf("=");
    if (i > 0) jar[first.slice(0, i).trim()] = first.slice(i + 1).trim();
  }
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
}

type EosResult = { ok: boolean; message: string };

async function eosLogin(email: string, password: string): Promise<EosResult> {
  // 1) 로그인 페이지에서 세션 쿠키를 받는다.
  let cookies = "";
  try {
    const page = await fetch(`${EOS_BASE}/Login`, {
      headers: {
        "user-agent": UA,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "ko-KR,ko;q=0.9,en-US;q=0.8",
      },
      redirect: "follow",
    });
    cookies = cookieHeaderFrom(page);
    await page.text().catch(() => "");
  } catch (_e) {
    return { ok: false, message: "AIDA EOS에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." };
  }

  // 2) 로그인 확인 AJAX (EOS 로그인 화면이 쓰는 엔드포인트)
  let res: Response;
  try {
    res = await fetch(`${EOS_BASE}/fetch/fetch_check_login.php`, {
      method: "POST",
      headers: {
        "user-agent": UA,
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "x-requested-with": "XMLHttpRequest",
        accept: "application/json, text/javascript, */*; q=0.01",
        origin: EOS_BASE,
        referer: `${EOS_BASE}/Login`,
        ...(cookies ? { cookie: cookies } : {}),
      },
      body: new URLSearchParams({ email, password }).toString(),
      redirect: "follow",
    });
  } catch (_e) {
    return { ok: false, message: "AIDA EOS에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." };
  }

  const text = await res.text().catch(() => "");
  let err = "";
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
    err = String((parsed && parsed.err) ?? "");
  } catch (_e) {
    err = "";
  }

  if (!parsed) {
    return { ok: false, message: "AIDA EOS가 예상과 다른 응답을 보냈어요. 잠시 후 다시 시도해 주세요." };
  }
  if (err.trim()) return { ok: false, message: err.trim() };
  return { ok: true, message: "" };
}

function adminHeaders(key: string) {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

/** 유저가 없으면 만든다. 새로 만들었으면 true. */
async function ensureUser(url: string, key: string, email: string): Promise<boolean> {
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders(key),
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (res.ok) return true;
  const body = await res.text().catch(() => "");
  // 이미 있는 계정(422 / "already been registered")은 그대로 진행한다.
  if (res.status === 422 || /already|exists|registered/i.test(body)) return false;
  throw new Error(`create user failed: ${res.status} ${body.slice(0, 200)}`);
}

/** magiclink용 hashed_token 발급 */
async function magicToken(url: string, key: string, email: string): Promise<string> {
  const res = await fetch(`${url}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: adminHeaders(key),
    body: JSON.stringify({ type: "magiclink", email }),
  });
  const body = await res.text().catch(() => "");
  let data: any = null;
  try {
    data = JSON.parse(body);
  } catch (_e) {
    throw new Error(`generate_link bad json: ${body.slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(`generate_link ${res.status} ${body.slice(0, 200)}`);
  const token = data?.hashed_token || data?.properties?.hashed_token || "";
  if (!token) throw new Error("generate_link without hashed_token");
  return String(token);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed", message: "POST only" }, 405);

  let payload: any = null;
  try {
    payload = await req.json();
  } catch (_e) {
    return json({ ok: false, code: "bad_request", message: "JSON 본문이 필요해요." }, 400);
  }

  const emailRaw = String(payload?.email ?? "").trim();
  // Supabase 계정 키로는 소문자, EOS에는 입력한 그대로 보낸다.
  const email = emailRaw.toLowerCase();
  const password = String(payload?.password ?? "");
  if (!email || !email.includes("@") || !password) {
    return json({ ok: false, code: "missing_fields", message: "AIDA 이메일과 비밀번호를 모두 넣어 주세요." }, 400);
  }

  // 1) AIDA EOS 확인
  const eos = await eosLogin(emailRaw, password);
  if (!eos.ok) {
    const low = eos.message.toLowerCase();
    let code = "eos_error";
    if (/lock(ed)?\s*out|too many failed|잠김|잠금/.test(low)) code = "locked";
    else if (/incorrect|invalid|wrong|not match|mismatch|does not exist|not found|비밀번호|일치/.test(low)) code = "invalid_credentials";
    // EOS는 실패 사유를 alert로만 알려 주므로 문구를 그대로도 돌려준다.
    return json({ ok: false, code, message: eos.message, email }, code === "locked" ? 423 : 401);
  }

  // 2) Supabase 유저 확보 + 로그인 토큰
  const SUPA_URL = Deno.env.get("SUPABASE_URL") || "";
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!SUPA_URL || !SERVICE_KEY) {
    return json({ ok: false, code: "server_error", message: "서버 설정이 비어 있어요." }, 500);
  }

  try {
    const created = await ensureUser(SUPA_URL, SERVICE_KEY, email);
    const token_hash = await magicToken(SUPA_URL, SERVICE_KEY, email);
    return json({ ok: true, email, token_hash, created });
  } catch (e) {
    console.error("aida-login admin error", String(e));
    return json({ ok: false, code: "server_error", message: "로그인 세션을 만들지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
});
