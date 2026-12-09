// Supabase edge function: shell-pin
// Public, no sign-in needed.
//   pin:   checks the host stand PIN and returns a session for the shared host stand account.
//          Ten wrong tries lock the keypad for five minutes.
//   reset: emails a set-password link to a hub user. Always answers ok so emails can't be probed.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ORIGINS = ["https://clubhouse-hub-ten.vercel.app", "https://clubhouse-hub-applebrook-golf-club.vercel.app", "http://localhost:4173", "http://localhost:5173"];
const STAFF_EMAIL = "host-stand@example.com";
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const sh = admin.schema("shell");
    // Secrets live in the one locked-down table, club.integration_secrets (name, value).
    const secrets = () => admin.schema("club").from("integration_secrets");
    const b = await req.json().catch(() => ({}));

    if (b.action === "pin") {
      const { data: sec } = await secrets().select("name, value");
      const get = (k: string) => (sec || []).find((s) => s.name === k)?.value;
      if (!get("pin_hash")) return json({ error: "No host stand PIN is set." }, 400);
      const fail = JSON.parse(get("pin_fail") || '{"n":0,"until":0}');
      if (fail.until > Date.now()) return json({ error: "Too many tries. Wait a few minutes." }, 429);
      const ok = (await sha(get("pin_salt") + String(b.pin || ""))) === get("pin_hash");
      if (!ok) {
        const n = fail.n + 1;
        const next = n >= 10 ? { n: 0, until: Date.now() + 5 * 60000 } : { n, until: 0 };
        await secrets().upsert({ name: "pin_fail", value: JSON.stringify(next), updated_at: new Date().toISOString() });
        return json({ error: "Wrong PIN." }, 401);
      }
      await secrets().upsert({ name: "pin_fail", value: JSON.stringify({ n: 0, until: 0 }), updated_at: new Date().toISOString() });
      const pub = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
      const { data, error } = await pub.auth.signInWithPassword({ email: STAFF_EMAIL, password: get("staff_password")! });
      if (error || !data?.session) return json({ error: error?.message || "Couldn't sign in." }, 500);
      return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
    }

    if (b.action === "reset") {
      const email = String(b.email || "").trim().toLowerCase();
      const origin = ORIGINS.includes(b.origin) ? b.origin : ORIGINS[0];
      const { data: row } = await sh.from("users").select("name, email, role").ilike("email", email).maybeSingle();
      if (row && row.role !== "staff") {
        const { data } = await admin.auth.admin.generateLink({ type: "recovery", email: row.email });
        const t = data?.properties?.hashed_token;
        const key = Deno.env.get("RESEND_API_KEY");
        if (t && key) {
          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>",
              to: [row.email],
              subject: "Reset your Applebrook Clubhouse password",
              text: `Hi ${row.name || ""},\n\nOpen this link to set a new password:\n\n${origin}/set-password?t=${t}&k=recovery\n\nIf you didn't ask for this, ignore this email.\n`,
            }),
          }).catch(() => null);
        }
      }
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Request failed." }, 500);
  }
});
