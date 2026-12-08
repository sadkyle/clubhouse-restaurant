// Supabase edge function: inbound-email
// Resend posts here when mail reaches the hub's receiving address. The function never trusts the webhook itself:
// it fetches the email back from Resend by id (only our API key can), keeps the raw files in the private 'inbound'
// bucket, logs it in club.inbound_emails, and routes it by the address it was sent to:
//   golf@...          -> tee sheet into club.tee_sheet (same rows the Pi pull writes)
//   clubessential@... -> kept for the nightly file import (not built yet)
// A logged email can be run again: POST { "rerun": "<inbound_emails id>" } with the sync key header.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx@0.18.5";
import { parseTeeSheet } from "./golfparse.js";
import { teeRows } from "./teerows.js";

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
  if (/tee\s*(sheet|time)/i.test(subject)) return "golf";
  return "unrouted";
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
    await club.from("inbound_emails").update({ status: row.route === "unrouted" ? "unrouted" : "stored" }).eq("id", row.id);
    return json({ ok: true, route: row.route });
  } catch (e) {
    const err = (e as Error).message;
    await club.from("inbound_emails").update({ status: "error", error: err }).eq("id", row.id);
    await alert("Hub inbound email failed", `${row.subject}\n\n${err}`);
    return json({ ok: false, error: err }, 500);
  }
});
