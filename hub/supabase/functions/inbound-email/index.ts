// Supabase edge function: inbound-email
// Resend posts here when mail reaches the hub's receiving address. The function never trusts the webhook itself:
// it fetches the email back from Resend by id (only our API key can), keeps the raw files in the private 'inbound'
// bucket, logs it in club.inbound_emails, and routes it by the address it was sent to:
//   golf@...          -> tee sheet into club.tee_sheet (same rows the Pi pull writes)
//   calendar@...      -> Outlook club calendar snapshot from Power Automate into club.events
//   clubessential@... -> kept for the nightly file import (not built yet)
// A logged email can be run again: POST { "rerun": "<inbound_emails id>" } with the sync key header.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx@0.18.5";
import { parseTeeSheet } from "./golfparse.js";
import { teeRows } from "./teerows.js";
import { findSnapshot, plan, windowOf } from "./calendar.js";

const TZ = "America/New_York";
const ALERT_TO = "kpesce@applebrookgolfclub.com";
const RESEND = "https://api.resend.com";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const addr = (s: string) => (String(s || "").match(/[^\s<>"]+@[^\s<>"]+/) || [""])[0].toLowerCase();
const localDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const safe = (n: string) => n.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");

async function alert(subject: string, text: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return;
  await fetch(`${RESEND}/emails`, {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>", to: [ALERT_TO], subject, text }),
  }).catch(() => {});
}

function routeOf(to: string[], subject: string) {
  const locals = to.map(t => addr(t).split("@")[0]);
  if (locals.some(l => l.startsWith("golf") || l.includes("teesheet"))) return "golf";
  if (locals.some(l => l.startsWith("clubessential"))) return "clubessential";
  if (locals.some(l => l.startsWith("calendar"))) return "calendar";
  if (/tee\s*(sheet|time)/i.test(subject)) return "golf";
  return "unrouted";
}

// Outlook snapshot: reconcile the window into club.events.
async function calendar(db: any, row: any, files: { name: string; bytes: Uint8Array }[], html: string) {
  const club = db.schema("club");
  const snap = findSnapshot(files, html);
  if (!snap) {
    const err = "No calendar data in the email";
    await club.from("inbound_emails").update({ status: "unreadable", error: err }).eq("id", row.id);
    await alert("Outlook calendar email not read", `${err}.\n\nSubject: ${row.subject}\nThe Power Automate flow may have changed.`);
    return { ok: false, error: err };
  }
  const today = localDay();
  const win = windowOf(snap, today);
  const { data: existing, error: xe } = await club.from("events")
    .select("id,title,source,start_date,end_date,start_time,end_time,outlook_id")
    .or(`outlook_id.not.is.null,and(start_date.lte.${win.to},end_date.gte.${win.from})`);
  if (xe) throw new Error(xe.message);
  const oids = (existing || []).filter((e: any) => e.source === "outlook").map((e: any) => e.id);
  const withSheet = new Set<string>();
  for (let i = 0; i < oids.length; i += 200) {
    const { data } = await db.schema("fsheets").from("sheets").select("event_id").in("event_id", oids.slice(i, i + 200));
    for (const s of data || []) withSheet.add(s.event_id);
  }
  const rows = (existing || []).map((e: any) => ({ ...e, has_sheet: withSheet.has(e.id) }));
  const p = plan(snap, rows, win);

  // An empty snapshot against a full calendar is a broken flow, not a cleared calendar.
  const linked = rows.filter((e: any) => e.outlook_id && e.start_date >= win.from && e.start_date <= win.to).length;
  if (!p.items && !p.hidden && linked > 3) {
    const err = `Empty calendar snapshot, ${linked} Outlook items left as they were`;
    await club.from("inbound_emails").update({ status: "error", error: err }).eq("id", row.id);
    await alert("Outlook calendar email was empty", `${err}.\n\nSubject: ${row.subject}`);
    return { ok: false, error: err };
  }

  for (let i = 0; i < p.insert.length; i += 200) { const { error } = await club.from("events").insert(p.insert.slice(i, i + 200)); if (error) throw new Error(error.message); }
  for (const u of p.update) { const { error } = await club.from("events").update(u.patch).eq("id", u.id); if (error) throw new Error(error.message); }
  for (const d of p.drop) {
    const q = d.how === "delete" ? club.from("events").delete()
      : d.how === "detach" ? club.from("events").update({ source: "hub", outlook_id: null, outlook_series: null })
      : club.from("events").update({ outlook_id: null, outlook_series: null });
    const { error } = await q.eq("id", d.id);
    if (error) throw new Error(error.message);
  }
  const stats = { via: "email", inbound: row.id, window: win, items: p.items, private: p.hidden, skipped: p.skipped,
    added: p.insert.length, updated: p.update.length, removed: p.drop.filter((d: any) => d.how !== "unlink").length, unlinked: p.drop.filter((d: any) => d.how === "unlink").length };
  await club.from("inbound_emails").update({ status: "imported", error: null, stats }).eq("id", row.id);
  await club.from("sync_runs").insert({ source: "outlook", ok: true, stats });

  // Resend's free plan takes 100 emails a day. Flag a busy day once, at 51.
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await club.from("inbound_emails").select("id", { count: "exact", head: true }).eq("route", "calendar").gte("received_at", since);
  if (count === 51) await alert("Outlook calendar: busy day", "The club calendar flow has sent 51 updates in the last 24 hours. Resend's free plan takes 100 emails a day in total, so the flow should move to the daily run only if this keeps up.");
  return { ok: true, stats };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const club = db.schema("club");
  const store = db.storage.from("inbound");
  const key = Deno.env.get("RESEND_API_KEY") || "";
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  let row: any;
  const files: { name: string; bytes: Uint8Array }[] = [];
  let html = "";

  if (body.rerun) {
    // Run a logged email again (after a parser fix). Same sync key as the Pi.
    const hashes = ((await club.from("sync_keys").select("key_hash")).data || []).map((k: any) => k.key_hash);
    if (!hashes.includes(await sha256(req.headers.get("x-sync-key") || ""))) return json({ error: "bad key" }, 401);
    row = (await club.from("inbound_emails").select("*").eq("id", body.rerun).single()).data;
    if (!row) return json({ error: "not found" }, 404);
    for (const f of row.files || []) {
      const { data } = await store.download(`${row.id}/${f.path}`);
      if (!data) continue;
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (f.path === "body.html") html = new TextDecoder().decode(bytes); else files.push({ name: f.name, bytes });
    }
  } else {
    if (body.type !== "email.received" || !body.data?.email_id) return json({ ok: true, ignored: body.type || "unknown" });
    const id = String(body.data.email_id);
    const seen = (await club.from("inbound_emails").select("id").eq("resend_id", id).maybeSingle()).data;
    if (seen) return json({ ok: true, duplicate: true });
    // Fetch it back from Resend: proves it's real and gets the body.
    const r = await fetch(`${RESEND}/emails/receiving/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!r.ok) {
      const err = `Resend ${r.status}: ${(await r.text()).slice(0, 300)}`;
      await club.from("inbound_emails").insert({ resend_id: id, status: "error", error: err, subject: String(body.data.subject || "") });
      await alert("Hub inbound email failed", `An email reached the hub but could not be read from Resend.\n\n${err}`);
      return json({ ok: false, error: err });
    }
    const em = await r.json();
    const to: string[] = [].concat(em.to || body.data.to || []);
    const subject = String(em.subject || body.data.subject || "");
    const from = addr(em.from || body.data.from || "");
    const route = routeOf(to, subject);
    row = (await club.from("inbound_emails").insert({ resend_id: id, from_addr: from, to_addr: to.map(addr).join(", "), subject, route }).select("*").single()).data;
    html = String(em.html || "");
    const saved: any[] = [];
    if (html) { await store.upload(`${row.id}/body.html`, new Blob([html], { type: "text/html" }), { upsert: true }); saved.push({ name: "body.html", path: "body.html" }); }
    const al = await fetch(`${RESEND}/emails/receiving/${encodeURIComponent(id)}/attachments`, { headers: { Authorization: `Bearer ${key}` } });
    if (al.ok) {
      for (const a of (await al.json()).data || []) {
        if (a.content_disposition === "inline" && /^image\//.test(a.content_type || "")) continue; // logos and signatures
        const d = await fetch(a.download_url);
        if (!d.ok) continue;
        const bytes = new Uint8Array(await d.arrayBuffer());
        const path = `${saved.length}-${safe(a.filename || "file")}`;
        await store.upload(`${row.id}/${path}`, new Blob([bytes], { type: a.content_type || "application/octet-stream" }), { upsert: true });
        saved.push({ name: a.filename || path, path, type: a.content_type, size: bytes.length });
        files.push({ name: a.filename || path, bytes });
      }
    }
    await club.from("inbound_emails").update({ files: saved }).eq("id", row.id);
    row.files = saved;

    // Only listed senders, once a list is set for the route (club.integration_secrets 'inbound_senders_<route>').
    const allow = (await club.from("integration_secrets").select("value").eq("name", `inbound_senders_${route}`).maybeSingle()).data?.value;
    if (allow && !allow.toLowerCase().split(/[\s,]+/).includes(from)) {
      await club.from("inbound_emails").update({ status: "rejected", error: `sender ${from} not on the list` }).eq("id", row.id);
      return json({ ok: true, rejected: true });
    }
  }

  try {
    if (row.route === "golf") {
      const p = parseTeeSheet(XLSX, { files, html, subject: row.subject, fallbackDay: localDay(new Date(row.received_at)) });
      const now = new Date().toISOString();
      const rows = teeRows(p.rows, now).filter((r: any) => r.players > 0);
      const days = [...new Set(teeRows(p.rows, now).map((r: any) => r.day))].sort();
      if (!days.length) {
        const err = `No tee sheet found in ${files.length ? files.map(f => f.name).join(", ") : "the email body"}`;
        await club.from("inbound_emails").update({ status: "unreadable", error: err }).eq("id", row.id);
        await club.from("sync_runs").insert({ ok: false, error: err, stats: { via: "email", inbound: row.id } });
        await alert("Golf tee sheet email not read", `${err}.\n\nSubject: ${row.subject}\nIt's saved in the hub, so it can be run again once the reader handles this layout.`);
        return json({ ok: false, error: err });
      }
      // Same rule as the Pi pull: the days in this tee sheet are replaced whole.
      const { error: de } = await club.from("tee_sheet").delete().in("day", days).in("source", ["foretees", "sample"]);
      if (de) throw new Error(de.message);
      for (let i = 0; i < rows.length; i += 200) { const { error } = await club.from("tee_sheet").insert(rows.slice(i, i + 200)); if (error) throw new Error(error.message); }
      const stats = { via: "email", inbound: row.id, from: p.from, days, teeTimes: rows.length, golfers: rows.reduce((s: number, r: any) => s + r.players, 0) };
      await club.from("inbound_emails").update({ status: "imported", error: null, stats }).eq("id", row.id);
      await club.from("sync_runs").insert({ ok: true, stats });
      return json({ ok: true, stats });
    }
    if (row.route === "calendar") return json(await calendar(db, row, files, html));
    await club.from("inbound_emails").update({ status: row.route === "unrouted" ? "unrouted" : "stored" }).eq("id", row.id);
    return json({ ok: true, route: row.route });
  } catch (e) {
    const err = (e as Error).message;
    await club.from("inbound_emails").update({ status: "error", error: err }).eq("id", row.id);
    await alert("Hub inbound email failed", `${row.subject}\n\n${err}`);
    return json({ ok: false, error: err }, 500);
  }
});
