/* =========================================================
   선데이프리다이빙 PWA · gcal-sync (Edge Function, v1.8.4)
   ---------------------------------------------------------
   구글 `수업일정` 캘린더(비공개 iCal 주소)를 읽어 public.schedules 를 맞춘다.

   · 입력(JSON, 모두 선택)
       { force?: boolean }  — 15초 쿨다운을 건너뛴다.
   · 인증: verify_jwt=false 로 배포한다. 앱을 연 수강생(비로그인 포함)이
     수업일정을 새로고침할 때도 최신 일정이 되도록 하기 위해서다.
     iCal 주소는 Edge Function Secret(GCAL_ICAL_URL)에만 있고 응답에 담지 않는다.
   · 매칭
       1) gcal_uid 가 같은 행이 있으면 그 행을 갱신한다.
       2) 없으면 (class_date, 제목 정규화) 가 같은 gcal_uid is null 행을 찾아
          gcal_uid 를 채우고 갱신한다(신청 내역 FK 를 지키기 위해 새로 만들지 않는다).
          이때 정원(capacity)은 앱에서 정한 값을 그대로 둔다.
       3) 둘 다 없으면 새 행을 넣는다.
   · 삭제: 1건 이상 정상 파싱됐을 때만, gcal_uid 가 있고 이번 .ics 에 없는 행을 지운다.
     앱에서 직접 등록한 일정(gcal_uid is null)은 지우지 않는다.
     신청 내역이 붙은 행은 지우지 않고 보고만 한다(수강생 신청을 잃지 않도록).
   · 메모(DESCRIPTION)에 섞여 오는 네이버 캘린더 안내 문구는 걷어 낸다.
   ========================================================= */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const GCAL_ICAL_URL = Deno.env.get("GCAL_ICAL_URL") || "";

const SYNC_MIN_INTERVAL_SEC = 15;
const MAX_TITLE = 80;
const MAX_NOTES = 500;
const MAX_LOCATION = 40;
const MAX_LEVEL = 20;
const NAVER_NOTE_RE = /네이버\s*\[?\s*공유\s*\]?\s*교육일정\s*연동\s*[·,;/|-]?/g;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function pad2(n: number) {
  return (n < 10 ? "0" : "") + n;
}

/* ---------------- iCalendar 파싱 ---------------- */

type Prop = { value: string; params: string };
type RawEvent = Record<string, Prop>;

function parseICS(text: string): RawEvent[] {
  const rawLines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const lines: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length) {
      lines[lines.length - 1] += line.slice(1); // 접힌 줄 펴기
    } else {
      lines.push(line);
    }
  }

  const events: RawEvent[] = [];
  let cur: RawEvent | null = null;
  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      cur = {};
      continue;
    }
    if (upper === "END:VEVENT") {
      if (cur) events.push(cur);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const head = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const semi = head.indexOf(";");
    const name = (semi < 0 ? head : head.slice(0, semi)).trim().toUpperCase();
    const params = semi < 0 ? "" : head.slice(semi + 1);
    if (!name) continue;
    cur[name] = { value, params };
  }
  return events;
}

function unescapeICS(s: string): string {
  return String(s || "")
    .replace(/\\[nN]/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

type Stamp = { date: string; time: string; allDay: boolean };

function parseStamp(prop: Prop | undefined): Stamp | null {
  if (!prop) return null;
  const v = String(prop.value || "").trim();
  const allDay = /VALUE=DATE(?!-TIME)/i.test(prop.params) || /^\d{8}$/.test(v);
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
  if (allDay || m[4] === undefined) {
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: "", allDay: true };
  }
  const hh = parseInt(m[4], 10), mi = parseInt(m[5], 10), ss = m[6] ? parseInt(m[6], 10) : 0;
  let ms = Date.UTC(y, mo - 1, d, hh, mi, ss);
  const utc = !!m[7] || /TZID=(UTC|Etc\/UTC|GMT)/i.test(prop.params);
  if (utc) ms += 9 * 3600 * 1000; // UTC → KST
  const kst = new Date(ms);
  return {
    date: `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())}`,
    time: `${pad2(kst.getUTCHours())}:${pad2(kst.getUTCMinutes())}`,
    allDay: false,
  };
}

/* ---------------- 값 다듬기 ---------------- */

function cleanTitle(summary: string): string {
  let t = unescapeICS(summary).replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!t) t = "수업";
  return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) : t;
}

function timeInTitle(title: string): string {
  const m = String(title || "").match(/^\s*(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (!m) return "";
  const h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
  if (h > 23 || mi > 59) return "";
  return pad2(h) + ":" + pad2(mi);
}

function locationOf(title: string, rawLocation: string): string {
  const text = `${title} ${unescapeICS(rawLocation)}`;
  if (/k26/i.test(text)) return "K26";
  if (/딥스/.test(text)) return "딥스테이션";
  if (/잠실/.test(text)) return "잠실 제1수영장 다이빙풀";
  const loc = unescapeICS(rawLocation).replace(/\s+/g, " ").trim();
  if (!loc) return "미정";
  return loc.length > MAX_LOCATION ? loc.slice(0, MAX_LOCATION) : loc;
}

function levelOf(title: string): string {
  const s = String(title || "");
  let level = "기타";
  if (/자율\s*연습|자율/.test(s)) level = "자율연습";
  else if (/트레이닝|정기/.test(s)) level = "트레이닝";
  else if (/체험/.test(s)) level = "체험";
  else if (/아이다\s*4|aida\s*4/i.test(s)) level = "AIDA4";
  else if (/아이다\s*3|aida\s*3/i.test(s)) level = "AIDA3";
  else if (/아이다\s*2|aida\s*2/i.test(s)) level = "AIDA2";
  else if (/아이다\s*1|aida\s*1/i.test(s)) level = "AIDA1";
  else if (/투어/.test(s)) level = "투어";
  else if (/이론/.test(s)) level = "이론";
  return level.length > MAX_LEVEL ? level.slice(0, MAX_LEVEL) : level;
}

function cleanNotes(raw: string): string | null {
  let text = unescapeICS(raw || "");
  if (!text.trim()) return null;
  text = text
    .split(/\r?\n/)
    .map((line) => line.replace(NAVER_NOTE_RE, "").replace(/\s{2,}/g, " ").replace(/^[\s·,;/|-]+|[\s·,;/|-]+$/g, ""))
    .filter((line) => line.trim() !== "")
    .join("\n")
    .trim();
  if (!text) return null;
  return text.length > MAX_NOTES ? text.slice(0, MAX_NOTES) : text;
}

function normTitle(title: string): string {
  return String(title || "")
    .toLowerCase()
    .replace(/네이버/g, "")
    .replace(/[\s_()\[\]{}·.,/|"'`~!?+\-]/g, "");
}

/* ---------------- DB ---------------- */

type ScheduleRow = {
  id: string;
  title: string;
  class_date: string;
  start_time: string;
  location: string | null;
  level: string | null;
  gcal_uid: string | null;
  notes: string | null;
};

async function db(path: string, init: RequestInit = {}) {
  return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function readLastSync(): Promise<number> {
  try {
    const res = await db(`app_settings?select=value&key=eq.gcal_sync_at&limit=1`);
    if (!res.ok) return 0;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0] ? parseInt(rows[0].value, 10) || 0 : 0;
  } catch (_e) {
    return 0;
  }
}

async function writeLastSync(epochSec: number) {
  try {
    await db(`app_settings?on_conflict=key`, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ key: "gcal_sync_at", value: String(epochSec) }]),
    });
  } catch (_e) {
    /* 기록 실패는 동기화 결과에 영향을 주지 않는다 */
  }
}

/* ---------------- 본체 ---------------- */

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed", message: "POST only" }, 405);

  if (!SUPABASE_URL || !SERVICE_KEY) {
    return json({ ok: false, code: "server_error", message: "서버 설정이 비어 있어요." }, 500);
  }
  if (!GCAL_ICAL_URL) {
    return json({ ok: false, code: "server_error", message: "GCAL_ICAL_URL 시크릿이 없어요." }, 500);
  }

  let body: any = null;
  try {
    body = await req.json();
  } catch (_e) {
    body = null;
  }
  const force = !!(body && body.force);

  const nowSec = Math.floor(Date.now() / 1000);
  if (!force) {
    const last = await readLastSync();
    if (last && nowSec - last < SYNC_MIN_INTERVAL_SEC) {
      return json({ ok: true, code: "throttled", message: "방금 맞췄어요.", last_sync: last });
    }
  }

  let ics = "";
  try {
    const res = await fetch(GCAL_ICAL_URL, {
      headers: { "User-Agent": "SundayFreediving/1.8.4 (+https://sundayfreediving.github.io/sundayfreediving/)" },
      cache: "no-store",
      redirect: "follow",
    });
    if (!res.ok) {
      return json({ ok: false, code: "fetch_failed", message: `iCal 응답 ${res.status}` }, 502);
    }
    ics = await res.text();
  } catch (e) {
    return json({ ok: false, code: "fetch_failed", message: String((e as Error)?.message || e) }, 502);
  }
  if (!/BEGIN:VCALENDAR/i.test(ics)) {
    return json({ ok: false, code: "bad_ics", message: "iCal 형식이 아니에요." }, 502);
  }

  // 1) 이벤트 → schedules 값
  type Parsed = {
    uid: string;
    title: string;
    class_date: string;
    start_time: string;
    end_time: string | null;
    location: string;
    level: string;
    notes: string | null;
  };
  const parsed: Parsed[] = [];
  const skipped: string[] = [];
  for (const ev of parseICS(ics)) {
    const uid = String(ev.UID?.value || "").trim();
    if (!uid) {
      skipped.push("no_uid");
      continue;
    }
    const status = String(ev.STATUS?.value || "").trim().toUpperCase();
    if (status === "CANCELLED") continue; // 취소된 일정은 없는 것으로 본다

    const start = parseStamp(ev.DTSTART);
    if (!start) {
      skipped.push(uid);
      continue;
    }
    const end = parseStamp(ev.DTEND);
    const summary = String(ev.SUMMARY?.value || "");
    const title = cleanTitle(summary);
    let startTime = timeInTitle(title) || start.time || "10:00";
    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(startTime)) startTime = "10:00";
    const endTime =
      !start.allDay && end && !end.allDay && end.date === start.date && end.time && end.time !== startTime
        ? end.time
        : null;

    parsed.push({
      uid,
      title,
      class_date: start.date,
      start_time: startTime,
      end_time: endTime,
      location: locationOf(title, String(ev.LOCATION?.value || "")),
      level: levelOf(title),
      notes: cleanNotes(String(ev.DESCRIPTION?.value || "")),
    });
  }

  if (parsed.length === 0) {
    return json({
      ok: false,
      code: "no_events",
      message: "구글 캘린더에서 일정을 하나도 읽지 못해 DB 는 그대로 두었어요.",
      skipped: skipped.length,
    }, 200);
  }

  // 2) 기존 일정
  let rows: ScheduleRow[] = [];
  {
    const res = await db(`schedules?select=id,title,class_date,start_time,location,level,gcal_uid,notes&limit=5000`);
    if (!res.ok) {
      return json({ ok: false, code: "db_read_failed", message: `schedules 조회 ${res.status}` }, 502);
    }
    rows = await res.json();
  }
  const byUid = new Map<string, ScheduleRow>();
  const legacyByKey = new Map<string, ScheduleRow>();
  for (const r of rows) {
    if (r.gcal_uid) byUid.set(r.gcal_uid, r);
    else legacyByKey.set(`${r.class_date}|${normTitle(r.title)}`, r);
  }

  let created = 0, updated = 0, matched = 0, unchanged = 0;
  const toCreate: any[] = [];
  const usedLegacy = new Set<string>();

  for (const p of parsed) {
    const existing = byUid.get(p.uid);
    if (existing) {
      const next = {
        title: p.title,
        class_date: p.class_date,
        start_time: p.start_time,
        end_time: p.end_time,
        location: p.location,
        level: p.level,
        notes: p.notes,
      };
      const same =
        existing.title === next.title &&
        existing.class_date === String(next.class_date).slice(0, 10) &&
        String(existing.start_time || "").slice(0, 5) === next.start_time &&
        (existing.location || "") === next.location &&
        (existing.level || "") === next.level &&
        (existing.notes || null) === (next.notes || null);
      if (same) {
        unchanged++;
        continue;
      }
      const res = await db(`schedules?id=eq.${encodeURIComponent(existing.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(next),
      });
      if (res.ok) updated++;
      continue;
    }

    const key = `${p.class_date}|${normTitle(p.title)}`;
    const legacy = legacyByKey.get(key);
    if (legacy && !usedLegacy.has(legacy.id)) {
      usedLegacy.add(legacy.id);
      // 신청 내역이 붙은 기존 행은 그대로 살리고 UID 만 채운다(정원은 앱 값 유지).
      const res = await db(`schedules?id=eq.${encodeURIComponent(legacy.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          gcal_uid: p.uid,
          title: p.title,
          class_date: p.class_date,
          start_time: p.start_time,
          end_time: p.end_time,
          location: p.location,
          level: p.level,
          notes: p.notes ?? cleanNotes(legacy.notes || ""),
        }),
      });
      if (res.ok) matched++;
      continue;
    }

    toCreate.push({
      gcal_uid: p.uid,
      title: p.title,
      class_date: p.class_date,
      start_time: p.start_time,
      end_time: p.end_time,
      location: p.location,
      level: p.level,
      capacity: null,
      notes: p.notes,
    });
  }

  // 3) 새 일정 — 한 번에 넣고, 유니크 충돌은 UID 로 다시 갱신
  for (let i = 0; i < toCreate.length; i += 100) {
    const chunk = toCreate.slice(i, i + 100);
    const res = await db(`schedules`, {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(chunk),
    });
    if (res.ok) {
      created += chunk.length;
      continue;
    }
    // 동시 실행 등으로 같은 UID 가 이미 들어갔다면 하나씩 갱신하고, 없으면 그때 넣는다.
    for (const row of chunk) {
      const patch = await db(`schedules?gcal_uid=eq.${encodeURIComponent(row.gcal_uid)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (patch.ok) {
        const changed = await patch.json().catch(() => []);
        if (Array.isArray(changed) && changed.length) {
          updated++;
          continue;
        }
      }
      const one = await db(`schedules`, {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(row),
      });
      if (one.ok) created++;
    }
  }

  // 4) 이번 .ics 에 없는 구글 일정 행 삭제 (앱 직접 등록 행은 그대로)
  const liveUids = new Set(parsed.map((p) => p.uid));
  const stale = rows.filter((r) => r.gcal_uid && !liveUids.has(r.gcal_uid));
  let deleted = 0;
  const keptWithRegistrations: string[] = [];
  if (stale.length) {
    const ids = stale.map((r) => r.id);
    let regIds = new Set<string>();
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const res = await db(`schedule_registrations?select=schedule_id&schedule_id=in.(${chunk.map((x) => `"${x}"`).join(",")})`);
      if (res.ok) {
        const list = await res.json();
        for (const r of list) regIds.add(r.schedule_id);
      }
    }
    const deletable = stale.filter((r) => !regIds.has(r.id)).map((r) => r.gcal_uid as string);
    for (const r of stale) if (regIds.has(r.id)) keptWithRegistrations.push(r.gcal_uid as string);
    for (let i = 0; i < deletable.length; i += 50) {
      const chunk = deletable.slice(i, i + 50);
      const res = await db(`schedules?gcal_uid=in.(${chunk.map((x) => encodeURIComponent(x)).join(",")})`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
      if (res.ok) deleted += chunk.length;
    }
  }

  await writeLastSync(nowSec);

  return json({
    ok: true,
    code: "synced",
    calendar: "수업일정",
    events: parsed.length,
    created,
    updated,
    matched,
    unchanged,
    deleted,
    kept_with_registrations: keptWithRegistrations.length,
    skipped: skipped.length,
    synced_at: new Date(nowSec * 1000).toISOString(),
  });
});
