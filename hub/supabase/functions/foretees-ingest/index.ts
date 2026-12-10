// Supabase edge function: foretees-ingest
// The Pi posts one daily ForeTees pull here (golf tee times, dining reservations and events) with its sync key.
// Golf replaces the days it covers in club.tee_sheet. Dining upserts reservations by ForeTees id, adds allergies
// and ForeTees notes to matching members, and puts club dining events on the Club Calendar.
// Phones, emails and birthdays are dropped on the Pi and never arrive here.
import { createClient } from "npm:@supabase/supabase-js@2";
import { teeRows, resFields, resUpdate, resInsert, personPatch, eventFields, sameEvent } from "./map.js";

const ALERT_TO = "kpesce@applebrookgolfclub.com";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const must = async <T>(p: PromiseLike<{ data: T; error: any }>) => { const { data, error } = await p; if (error) throw new Error(error.message); return data };
const chunks = <T>(a: T[], n = 200) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

// The Pi runs hourly: email only when a failure follows a good run, not every hour it keeps failing.
async function firstFail(club: any) {
  const { data } = await club.from("sync_runs").select("ok").eq("source", "foretees").order("started_at", { ascending: false }).limit(1);
  return !data?.length || data[0].ok;
}

async function alert(subject: string, text: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>", to: [ALERT_TO], subject, text }),
  }).catch(() => {});
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const club = db.schema("club"), res = db.schema("reservations"), fp = db.schema("floorplans");

  const key = req.headers.get("x-sync-key") || "";
  const keys = await must(club.from("sync_keys").select("key_hash"));
  const hash = await sha256(key);
  if (!key || !(keys as any[]).some(k => k.key_hash === hash)) return json({ error: "bad key" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const now = new Date().toISOString();
  const stats: Record<string, unknown> = { range: body.range };

  // The Pi hit a wall (login, page change). Log it, email Kyle, done.
  if (body.error) {
    const first = await firstFail(club);
    await club.from("sync_runs").insert({ ok: false, error: String(body.error).slice(0, 2000), stats: { step: body.step || "" } });
    if (first) await alert("ForeTees sync failed", `The ForeTees pull failed at ${body.step || "an unknown step"}:\n\n${body.error}\n\nNo more emails until it works again.`);
    return json({ ok: false, logged: true });
  }

  try {
    const from = body.range?.from, to = body.range?.to;
    if (!from || !to) throw new Error("range missing");

    // Golf: replace the covered days.
    if (body.golf) {
      const rows = teeRows(body.golf.rows, now).filter(r => r.day >= from && r.day <= to);
      await must(club.from("tee_sheet").delete().gte("day", from).lte("day", to).in("source", ["foretees", "sample"]));
      for (const c of chunks(rows)) await must(club.from("tee_sheet").insert(c));
      stats.teeTimes = rows.length;
      stats.golfers = rows.reduce((s, r) => s + r.players, 0);
    }

    if (body.dining) {
      const cfg = await must(fp.from("layouts").select("data").eq("kind", "config").order("updated_at", { ascending: false }).limit(1));
      const c = (cfg as any[])[0]?.data || { rooms: {} };
      const rooms = Object.entries(c.rooms || {}).filter(([, v]: any) => !v.gone).map(([k, v]: any) => ({ key: k, name: v.name }));
      const settings = (await must(res.from("settings").select("data").eq("id", 1)) as any[])[0]?.data || {};
      const dietList: string[] = (settings.dietaryList || []).map((x: any) => (typeof x === "string" ? x : x.name)).filter(Boolean);

      const list: any[] = body.dining.reservations || [];
      // Members on these reservations, by member number.
      const nums = [...new Set(list.flatMap(r => (r.details || []).map((d: any) => String(d.member?.memNum || "").trim())).filter(Boolean))];
      const people: any[] = [];
      for (const c of chunks(nums)) people.push(...await must(club.from("members").select("id, member_number, dietary, allergens, ft_notes").in("member_number", c)) as any[]);
      const byNum: Record<string, string> = Object.fromEntries(people.map(p => [p.member_number, p.id]));

      const places = await must(club.from("places").select("name, aliases").eq("kind", "private")) as any[];
      const fields = list.map(r => resFields(r, rooms, byNum, now, places)).filter(Boolean) as any[];
      const ids = fields.map(f => f.ft_id);
      const existing: any[] = [];
      for (const c of chunks(ids)) existing.push(...await must(res.from("reservations").select("id, ft_id, room, tables, status, kind, account_id, cancelled_by").in("ft_id", c)) as any[]);
      const byFt = new Map(existing.map(e => [Number(e.ft_id), e]));

      let added = 0, updated = 0;
      for (const f of fields) {
        const cur = byFt.get(f.ft_id);
        let id: string;
        if (cur) {
          await must(res.from("reservations").update(resUpdate(cur, f)).eq("id", cur.id));
          id = cur.id; updated++;
          if (["seated", "partial", "finished"].includes(cur.status)) continue;   // diners are staff's once seated
          await must(res.from("diners").delete().eq("reservation_id", id));
        } else {
          const row = (await must(res.from("reservations").insert(resInsert(f)).select("id")) as any[])[0];
          id = row.id; added++;
        }
        if (f.diners.length) await must(res.from("diners").insert(f.diners.map((d: any) => ({ reservation_id: id, name: d.name, person_id: byNum[d.num] || null, position: d.position }))));
      }
      // Gone from ForeTees inside the pulled range (and the pull was complete): cancel ours.
      if (body.dining.complete) {
        const ours = await must(res.from("reservations").select("id, ft_id").eq("source", "foretees").gte("service_date", from).lte("service_date", to).in("status", ["reserved", "waitlist"])) as any[];
        const seen = new Set(ids);
        const gone = ours.filter(o => !seen.has(Number(o.ft_id))).map(o => o.id);
        for (const c of chunks(gone)) await must(res.from("reservations").update({ status: "cancelled", cancelled_by: "foretees", synced_at: now }).in("id", c));
        stats.removed = gone.length;
      }
      stats.reservations = fields.length; stats.added = added; stats.updated = updated;

      // Member profiles: allergies added, ForeTees notes replaced.
      const pById = new Map(people.map(p => [p.member_number, p]));
      let touched = 0;
      const seenNum = new Set<string>();
      for (const r of list) for (const d of r.details || []) {
        const n = String(d.member?.memNum || "").trim();
        if (!n || seenNum.has(n) || !pById.has(n)) continue;
        seenNum.add(n);
        const p = pById.get(n);
        const patch = personPatch(p, d.member, dietList);
        if (Object.keys(patch).length) { await must(club.from("members").update(patch).eq("id", p.id)); touched++; }
      }
      stats.members = touched;

      // Club dining events onto the Club Calendar, linked by ForeTees id or by matching a hand-made event.
      const evs = (body.dining.events || []).map(eventFields).filter(Boolean) as any[];
      if (evs.length) {
        const cover: Record<number, number> = {};
        for (const f of fields) if (f.ft_event_id && !f.cancelled) cover[f.ft_event_id] = (cover[f.ft_event_id] || 0) + f.party_size;
        const hub = await must(club.from("events").select("id, title, start_date, ft_event_id, source").gte("start_date", from).lte("start_date", to)) as any[];
        let made = 0, linked = 0;
        for (const e of evs) {
          const guests = cover[e.ft_event_id] ? String(cover[e.ft_event_id]) : "";
          const mine = hub.find(h => Number(h.ft_event_id) === e.ft_event_id)
          if (mine) {
            const up: any = mine.source === "foretees" ? { title: e.title, start_date: e.start_date, end_date: e.end_date, start_time: e.start_time, end_time: e.end_time } : {};
            if (guests) up.guest_count = guests;
            if (Object.keys(up).length) await must(club.from("events").update(up).eq("id", mine.id));
            continue;
          }
          const twin = hub.find(h => !h.ft_event_id && sameEvent(h, e));
          if (twin) { await must(club.from("events").update({ ft_event_id: e.ft_event_id, ...(guests ? { guest_count: guests } : {}) }).eq("id", twin.id)); twin.ft_event_id = e.ft_event_id; linked++; continue; }
          await must(club.from("events").insert({ ...e, rooms: [], guest_count: guests, notes: "From ForeTees Dining", source: "foretees" }));
          made++;
        }
        stats.events = evs.length; stats.eventsAdded = made; stats.eventsLinked = linked;
      }
    }

    await club.from("sync_runs").insert({ ok: true, stats });
    return json({ ok: true, stats });
  } catch (e) {
    const msg = (e as Error).message;
    const first = await firstFail(club);
    await club.from("sync_runs").insert({ ok: false, error: msg.slice(0, 2000), stats: { ...stats, step: "ingest" } });
    if (first) await alert("ForeTees sync failed", `The ForeTees pull reached the hub but could not be saved:\n\n${msg}\n\nNo more emails until it works again.`);
    return json({ ok: false, error: msg }, 500);
  }
});
