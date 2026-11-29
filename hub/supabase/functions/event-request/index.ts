// Supabase edge function: event-request
// Emails a large-party request to the event planner address in reservations.settings.
// Uses the project's RESEND_API_KEY. The recipient is fixed by settings, so callers can't redirect it.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const clean = (v: unknown, n = 300) => String(v ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "reservations" } });
  const { data } = await admin.from("settings").select("data").eq("id", 1).single();
  const to = String(data?.data?.eventRequestEmail || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: "No event request address in settings" }, 500);
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return json({ error: "Email isn't set up on the server" }, 500);

  const lines = [
    `Name: ${clean(b.name)}`,
    `Party: ${clean(b.party, 6)}`,
    `Date: ${clean(b.date, 20)} at ${clean(b.time, 20)}`,
    b.room ? `Room asked for: ${clean(b.room)}` : "",
    b.phone ? `Phone: ${clean(b.phone, 40)}` : "",
    b.email ? `Email: ${clean(b.email, 120)}` : "",
    b.notes ? `Notes: ${clean(b.notes, 2000)}` : "",
    "",
    `Sent from the host stand (${clean(b.from, 60)}).`,
  ].filter((l, i, a) => l !== "" || i === a.length - 2);

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>",
      to: [to],
      subject: `Event request: ${clean(b.name, 80)}, ${clean(b.party, 6)} guests, ${clean(b.date, 20)}`,
      text: lines.join("\n"),
    }),
  });
  if (!r.ok) {
    let msg = "Email service refused the message";
    try { const j = await r.json(); if (j?.message) msg = j.message; } catch { /* keep default */ }
    return json({ error: msg }, 502);
  }
  return json({ ok: true });
});
