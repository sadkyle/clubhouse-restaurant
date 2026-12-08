// Supabase edge function: sevenshifts-day
// One day's 7shifts schedule for the hub dashboard. Signed-in hub users only.
// GET ?date=YYYY-MM-DD -> { shifts: [{ id, start, end, close, bd, roleId, role, dept, name, open }], roles: [{ id, name, dept }] }
// Times are club-local "HH:MM". Only names, roles and times leave this function (no wages, phones or emails).
import { createClient } from "npm:@supabase/supabase-js@2";

const TZ = "America/New_York";
const API = "https://api.7shifts.com/v2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

// Club-local clock for a UTC instant.
const local = (iso: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === "24" ? "00" : p.hour}:${p.minute}` };
};
// UTC offset ("-05:00") for the club on a given day.
const offset = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" }).formatToParts(d).find(x => x.type === "timeZoneName")?.value || "GMT-05:00";
  return name.replace("GMT", "") || "+00:00";
};
const nextDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);

// Roles and names change rarely: keep them for 10 minutes per warm instance.
let cache: { at: number; roles: any[]; depts: Record<string, string>; users: Record<string, string> } | null = null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") || "";
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: who } = await asUser.auth.getUser();
  if (!who?.user) return json({ error: "Sign in first" }, 401);

  const day = new URL(req.url).searchParams.get("date") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: "date=YYYY-MM-DD" }, 400);

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const sec = await admin.schema("club").from("integration_secrets").select("name, value").in("name", ["sevenshifts", "sevenshifts_company"]);
  const s = Object.fromEntries((sec.data || []).map((r: any) => [r.name, r.value]));
  if (!s.sevenshifts || !s.sevenshifts_company) return json({ error: "7shifts is not connected" }, 503);
  const H = { Authorization: `Bearer ${s.sevenshifts}`, "x-api-version": "2025-03-01" };
  const co = s.sevenshifts_company;
  const get = async (path: string) => {
    const out: any[] = [];
    let next: string | null = path;
    while (next) {
      const r = await fetch(`${API}${next}`, { headers: H });
      if (!r.ok) throw new Error(`7shifts ${r.status}`);
      const j = await r.json();
      out.push(...(j.data || []));
      const c = j.meta?.cursor?.next;
      next = c ? `${path}${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(c)}` : null;
    }
    return out;
  };

  try {
    if (!cache || Date.now() - cache.at > 10 * 60e3) {
      const [roles, depts, users] = await Promise.all([get(`/company/${co}/roles?limit=200`), get(`/company/${co}/departments?limit=200`), get(`/company/${co}/users?limit=500`)]);
      const dn = Object.fromEntries(depts.map((d: any) => [String(d.id), d.name]));
      cache = {
        at: Date.now(), depts: dn,
        roles: roles.map((r: any) => ({ id: String(r.id), name: r.name, dept: dn[String(r.department_id)] || "" })),
        users: Object.fromEntries(users.map((u: any) => [String(u.id), `${(u.preferred_first_name || u.first_name || "").trim()} ${(u.preferred_last_name || u.last_name || "").trim()}`.trim()])),
      };
    }
    const off = offset(day);
    const q = `/company/${co}/shifts?start%5Bgte%5D=${encodeURIComponent(`${day}T00:00:00${off}`)}&start%5Blte%5D=${encodeURIComponent(`${nextDay(day)}T00:00:00${offset(nextDay(day))}`)}&deleted=false&limit=200`;
    const raw = await get(q);
    const roleBy = Object.fromEntries(cache.roles.map(r => [r.id, r]));
    const shifts = raw
      // Published only. user_id 0 is an open shift nobody has picked up: kept so gaps show.
      .filter((x: any) => !x.deleted && !x.soft_deleted && !x.draft && (!x.publish_status || x.publish_status === "published") && local(x.start).day === day)
      .map((x: any) => {
        const r = roleBy[String(x.role_id)] || { name: "", dept: cache!.depts[String(x.department_id)] || "" };
        return {
          id: x.id, start: local(x.start).hm, end: local(x.end).hm, close: !!x.close, bd: !!x.business_decline,
          roleId: String(x.role_id || ""), role: r.name, dept: r.dept, open: !x.user_id,
          name: x.user_id ? cache!.users[String(x.user_id)] || "Unknown" : "Open shift",
        };
      })
      .sort((a: any, b: any) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
    return json({ shifts, roles: cache.roles });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
