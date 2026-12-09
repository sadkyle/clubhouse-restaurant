// Supabase edge function: shell-admin
// Owner-only user management for the hub shell: list users, invite, resend an invite, set the host stand PIN.
// Invite links go out through Resend. The link also comes back to the owner so it can be shared by hand.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ORIGINS = ["https://clubhouse-hub-ten.vercel.app", "https://clubhouse-hub-applebrook-golf-club.vercel.app", "http://localhost:4173", "http://localhost:5173"];
const DEFAULT_ORIGIN = ORIGINS[0];
// Tool keys, plus "hub" (the home screen) and "dashboard" (the manager dashboard), which are granted like tools.
const TOOLS = ["hub", "dashboard", "calendar", "floorplans", "reservations", "function-sheets", "package-library", "inventory", "winemenu"];
const STAFF_EMAIL = "host-stand@example.com";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const pickOrigin = (o: unknown) => (typeof o === "string" && ORIGINS.includes(o) ? o : DEFAULT_ORIGIN);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const rand = (n = 24) => hex(crypto.getRandomValues(new Uint8Array(n)).buffer);

async function sendMail(to: string, subject: string, text: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>", to: [to], subject, text }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

function cleanApps(role: string, apps: unknown) {
  const list = Array.isArray(apps) ? apps.filter((a) => TOOLS.includes(String(a))).map(String) : [];
  return role === "public" ? list.filter((a) => a !== "reservations") : list;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who } = await admin.auth.getUser(token);
    if (!who?.user) return json({ error: "Sign in first." }, 401);
    const sh = admin.schema("shell");
    // Secrets live in the one locked-down table, club.integration_secrets (name, value).
    const secrets = () => admin.schema("club").from("integration_secrets");
    const { data: me } = await sh.from("users").select("role").eq("id", who.user.id).maybeSingle();
    if (me?.role !== "owner") return json({ error: "Owner only." }, 403);

    const b = await req.json().catch(() => ({}));
    const origin = pickOrigin(b.origin);

    if (b.action === "list") {
      const { data: rows, error } = await sh.from("users").select("id, name, email, role, apps, created_at").neq("role", "staff").order("created_at");
      if (error) return json({ error: error.message }, 400);
      const out = [];
      for (const r of rows || []) {
        const { data: u } = await admin.auth.admin.getUserById(r.id);
        out.push({ ...r, joined: !!u?.user?.last_sign_in_at });
      }
      const { data: pin } = await secrets().select("name").eq("name", "pin_hash").maybeSingle();
      return json({ users: out, pinSet: !!pin });
    }

    if (b.action === "invite") {
      const email = String(b.email || "").trim().toLowerCase();
      const name = String(b.name || "").trim().slice(0, 80);
      const role = b.role === "public" ? "public" : "manager";
      const apps = cleanApps(role, b.apps);
      if (!name) return json({ error: "Add a name." }, 400);
      if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email." }, 400);

      // Someone who already has an account (for example from the inventory app) just gets added.
      let existing = null;
      for (let page = 1; page < 20 && !existing; page++) {
        const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
        const users = data?.users || [];
        existing = users.find((u) => (u.email || "").toLowerCase() === email) || null;
        if (users.length < 200) break;
      }
      if (existing) {
        // Sign-ups land in the list with no tools; only someone who already has tools counts as a user.
        const { data: already } = await sh.from("users").select("id, apps, role").eq("id", existing.id).maybeSingle();
        if (already && (already.role === "owner" || (already.apps || []).length)) return json({ error: "That person is already a user." }, 400);
        const { error } = await sh.from("users").upsert({ id: existing.id, name, email, role, apps });
        if (error) return json({ error: error.message }, 400);
        const emailed = await sendMail(email, "You've been added to the Applebrook Clubhouse hub", `Hi ${name},\n\nYou now have access to the Applebrook Clubhouse hub. Sign in with your existing email and password:\n\n${origin}/sign-in\n`);
        return json({ ok: true, existing: true, emailed, link: `${origin}/sign-in` });
      }

      const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { name } } });
      if (error || !data?.user || !data?.properties?.hashed_token) return json({ error: error?.message || "Couldn't create the invite." }, 400);
      const { error: ie } = await sh.from("users").upsert({ id: data.user.id, name, email, role, apps });
      if (ie) return json({ error: ie.message }, 400);
      const link = `${origin}/set-password?t=${data.properties.hashed_token}&k=invite`;
      const emailed = await sendMail(email, "Your Applebrook Clubhouse invite", `Hi ${name},\n\nYou've been invited to the Applebrook Clubhouse hub. Open this link to set your password:\n\n${link}\n`);
      return json({ ok: true, emailed, link });
    }

    if (b.action === "resend") {
      const { data: row } = await sh.from("users").select("id, name, email").eq("id", b.id).maybeSingle();
      if (!row) return json({ error: "User not found." }, 404);
      const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email: row.email });
      if (error || !data?.properties?.hashed_token) return json({ error: error?.message || "Couldn't make a new link." }, 400);
      const link = `${origin}/set-password?t=${data.properties.hashed_token}&k=recovery`;
      const emailed = await sendMail(row.email, "Your Applebrook Clubhouse invite", `Hi ${row.name},\n\nOpen this link to set your password for the Applebrook Clubhouse hub:\n\n${link}\n`);
      return json({ ok: true, emailed, link });
    }

    if (b.action === "set_pin") {
      const pin = String(b.pin || "");
      if (!/^\d{4,8}$/.test(pin)) return json({ error: "Use 4 to 8 digits." }, 400);
      const { data: sec } = await secrets().select("name, value");
      const get = (k: string) => (sec || []).find((s) => s.name === k)?.value;
      let staffId = get("staff_user_id");
      let staffPw = get("staff_password");
      if (!staffId || !staffPw) {
        staffPw = rand(24);
        const { data: made, error } = await admin.auth.admin.createUser({ email: STAFF_EMAIL, password: staffPw, email_confirm: true, user_metadata: { name: "Host stand" } });
        if (error || !made?.user) return json({ error: error?.message || "Couldn't set up the host stand account." }, 400);
        staffId = made.user.id;
        // Keep the host stand account out of the inventory app.
        await sh.from("users").upsert({ id: staffId, name: "Host stand", email: STAFF_EMAIL, role: "staff", apps: ["reservations"], disabled: true });
      }
      const salt = rand(16);
      const rows = [
        { name: "staff_user_id", value: staffId },
        { name: "staff_password", value: staffPw },
        { name: "pin_salt", value: salt },
        { name: "pin_hash", value: await sha(salt + pin) },
        { name: "pin_fail", value: JSON.stringify({ n: 0, until: 0 }) },
      ].map((r) => ({ ...r, updated_at: new Date().toISOString() }));
      const { error: se } = await secrets().upsert(rows);
      if (se) return json({ error: se.message }, 400);
      await sh.from("users").upsert({ id: staffId, name: "Host stand", email: STAFF_EMAIL, role: "staff", apps: ["reservations"] });
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Request failed." }, 500);
  }
});
