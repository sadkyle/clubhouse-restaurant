// Supabase edge function: invoice-send
// Emails an invoice link through Resend. Callers must be able to edit Function Sheets. The link always comes back too.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const ORIGINS = ["https://clubhouse-hub-ten.vercel.app", "https://clubhouse-hub-applebrook-golf-club.vercel.app", "http://localhost:4173", "http://localhost:5173"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") || "";
    // Run as the caller so the database rules decide who can see the invoice.
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: ok } = await caller.schema("shell").rpc("can_edit", { tool: "function-sheets" });
    if (!ok) return json({ error: "Sign in as a manager first." }, 403);
    const b = await req.json().catch(() => ({}));
    const to = String(b.to || "").trim();
    if (!EMAIL_RE.test(to)) return json({ error: "Enter a valid email." }, 400);
    const { data: inv } = await caller.schema("fsheets").from("invoices").select("id, token, head, day").eq("id", b.id).maybeSingle();
    if (!inv) return json({ error: "Invoice not found." }, 404);
    const origin = typeof b.origin === "string" && (ORIGINS.includes(b.origin) || /^https:\/\/clubhouse-hub-[a-z0-9-]+\.vercel\.app$/.test(b.origin)) ? b.origin : ORIGINS[0];
    const link = `${origin}/invoice/${inv.token}`;
    const title = inv.head?.title || "your event";
    let emailed = false;
    const key = Deno.env.get("RESEND_API_KEY");
    if (key) {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>", to: [to],
          subject: `Invoice: ${title}`,
          text: `Hello,\n\nHere is the invoice for ${title}${inv.day ? ` on ${inv.day}` : ""}:\n\n${link}\n\nThank you,\nApplebrook Golf Club\n`,
        }),
      }).catch(() => null);
      emailed = !!r?.ok;
    }
    return json({ ok: true, emailed, link });
  } catch (e) {
    return json({ error: (e as Error).message || "Request failed." }, 500);
  }
});
