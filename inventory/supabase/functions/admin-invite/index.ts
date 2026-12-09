// Supabase Edge Function: admin-invite
// Creates an account for an email and returns a one-time invite link.
// The person opens the link and picks their own password. Admins only.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const caller = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: who } = await caller.auth.getUser();
    if (!who?.user) return json({ error: "Not signed in." }, 401);

    const admin = createClient(url, svc);
    const { data: me } = await admin.schema("public").from("profiles").select("is_admin").eq("id", who.user.id).maybeSingle();
    if (!me?.is_admin) return json({ error: "Admins only." }, 403);

    const { email, name, perms, is_test, redirectTo } = await req.json();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email." }, 400);

    const { data, error } = await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: { redirectTo, data: { name } },
    });
    if (error || !data?.user || !data?.properties?.action_link) {
      return json({ error: error?.message || "Couldn't create the invite." }, 400);
    }

    const { error: pe } = await admin.schema("public").from("profiles").upsert({
      id: data.user.id,
      email,
      name: name || "",
      perms: perms ?? {},
      is_test: !!is_test,
      is_admin: false,
      disabled: false,
    });
    if (pe) return json({ error: "Invite made but the profile didn't save: " + pe.message }, 400);

    return json({ link: data.properties.action_link });
  } catch (e) {
    return json({ error: (e as Error).message || "Request failed." }, 500);
  }
});
