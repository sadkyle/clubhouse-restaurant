// Supabase edge function: guest-room-email
// Guest room confirmation and reminder emails through Resend. Switched off until guestrooms.settings.data.emails is true:
// while off it sends nothing and answers { ok: false, off: true }. Callers must be able to edit Guest Rooms.
// POST { stayId, kind: "confirmation" | "reminder" }
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

// T's Guest Room Confirmation letter.
function confirmation(s: any, rooms: string[], set: any) {
  const fee = set.cancelFee ?? 50, hrs = set.cancelHours ?? 24;
  return `Dear ${s.sponsor || "Member"},

Thank you for choosing to host your guests with us at Applebrook on ${longDate(s.check_in)}${s.check_out ? ` through ${longDate(s.check_out)}` : ""}. It is always a privilege to extend the same care and hospitality to your friends and family that you enjoy as a member.

Guest: ${s.guest}
Room${rooms.length > 1 ? "s" : ""}: ${rooms.join(", ")}

To help make their visit smooth and comfortable, here are a few details we'd like you to know:

- Overnight Security: Our security staff will be on duty throughout the night to ensure everyone's comfort and safety.
- Arrival and Departure: Guest check-in begins at 2:00 PM, and check-out is by 11:00 AM.
- Dining: A light continental breakfast will be served from 7:00 AM to 9:00 AM, and our clubhouse restaurants are available to your guests during our normal operating hours. Please check with the front desk regarding any days where our dining services will not be available.
- Billing: For your guests' convenience, all room charges will be applied directly to your member account.
- Cancellation Policy: If your guests cancel their reservation within ${hrs} hours of their anticipated arrival, a $${fee} per room cancellation fee will apply.
- Missed Reservations: If a guest does not arrive and no cancellation notice is received, the full room rate will be charged.

We are committed to making your guests feel welcome and comfortable during their stay, and our team is here to assist with any needs that arise. Please let us know if there is anything special we can do to make their visit even more memorable.

We look forward to hosting your guests!
Applebrook Golf Club
`;
}

// Reminder: asks only for what is still missing.
function reminder(s: any, rooms: string[]) {
  const missing = [!s.occupants?.trim() && "the names of everyone staying", !s.arrival?.trim() && "an expected arrival time", !s.guest_phone?.trim() && "a phone number for your guest"].filter(Boolean);
  return `Dear ${s.sponsor || "Member"},

A reminder that ${s.guest} arrives at Applebrook on ${longDate(s.check_in)} (${rooms.join(", ")}). Check-in begins at 2:00 PM and check-out is by 11:00 AM.
${missing.length ? `\nTo finish getting ready, could you send us ${missing.join(", ")}?\n` : ""}
We look forward to hosting your guests!
Applebrook Golf Club
`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const { data: ok } = await caller.schema("shell").rpc("can_edit", { tool: "guest-rooms" });
    if (!ok) return json({ error: "Sign in as a manager first." }, 403);
    const gr = caller.schema("guestrooms");
    const set = (await gr.from("settings").select("data").limit(1)).data?.[0]?.data || {};
    if (!set.emails) return json({ ok: false, off: true });

    const b = await req.json().catch(() => ({}));
    const { data: s } = await gr.from("stays").select("*").eq("id", b.stayId).maybeSingle();
    if (!s) return json({ error: "Stay not found." }, 404);
    const { data: sr } = await gr.from("stay_rooms").select("room_id").eq("stay_id", s.id);
    const ids = (sr || []).map((x: any) => x.room_id);
    const { data: rs } = ids.length ? await gr.from("rooms").select("id, name, sort").in("id", ids).order("sort") : { data: [] };
    const rooms = (rs || []).map((r: any) => r.name);
    const to = [s.sponsor_email, b.kind === "confirmation" ? s.guest_email : ""].map((x: string) => String(x || "").trim()).filter(x => EMAIL_RE.test(x));
    if (!to.length) return json({ error: "No email on this booking." }, 400);
    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) return json({ error: "Email isn't set up." }, 500);
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("ROOMS_FROM") || Deno.env.get("EXPORT_FROM") || "Applebrook Clubhouse <onboarding@resend.dev>", to,
        subject: b.kind === "reminder" ? "Your guests' upcoming stay at Applebrook" : "Guest Room Confirmation",
        text: b.kind === "reminder" ? reminder(s, rooms) : confirmation(s, rooms, set),
      }),
    }).catch(() => null);
    return json({ ok: !!r?.ok });
  } catch (e) {
    return json({ error: (e as Error).message || "Request failed." }, 500);
  }
});
