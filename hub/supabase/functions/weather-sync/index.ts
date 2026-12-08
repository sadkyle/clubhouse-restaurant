// Supabase edge function: weather-sync
// Pulls the National Weather Service forecast and active alerts for the club's point and keeps them in club.weather.
// Run by pg_cron every 2 minutes: alerts every run, the forecast when it is 30 minutes old or more.
// The dashboard can also call it to refresh a stale cache; it only ever writes public weather data.
import { createClient } from "npm:@supabase/supabase-js@2";

const LAT = 39.9993, LON = -75.5342;            // 100 Line Road, Malvern PA 19355
const UA = "ApplebrookClubhouseHub (kpesce@applebrookgolfclub.com)";
const FORECAST_EVERY = 30 * 60 * 1000;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function nws(url: string) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/geo+json" } });
  if (!r.ok) throw new Error(`NWS ${r.status} for ${url}`);
  return r.json();
}
// "5 to 10 mph" -> 10
const mph = (s: string) => Math.max(0, ...String(s || "").match(/\d+/g)?.map(Number) ?? [0]);
// ISO 8601 interval "2026-12-07T15:00:00+00:00/PT3H" -> [startMs, hours]
function span(v: string): [number, number] {
  const [a, d] = v.split("/");
  const m = d.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/);
  return [Date.parse(a), (Number(m?.[1] || 0) * 24) + Number(m?.[2] || 0) || 1];
}

async function forecast() {
  const pt = await nws(`https://api.weather.gov/points/${LAT},${LON}`);
  const [hourly, grid] = await Promise.all([nws(pt.properties.forecastHourly), nws(pt.properties.forecastGridData)]);
  // Gusts come from the raw grid in km/h; spread each interval over its hours.
  const gust = new Map<number, number>();
  for (const g of grid.properties.windGust?.values || []) {
    const [t0, h] = span(g.validTime);
    for (let i = 0; i < h; i++) gust.set(t0 + i * 3600e3, Math.round((g.value || 0) * 0.621371));
  }
  const hours = hourly.properties.periods.map((p: any) => {
    const t = Date.parse(p.startTime);
    return {
      t: p.startTime,
      temp: p.temperatureUnit === "C" ? Math.round(p.temperature * 9 / 5 + 32) : p.temperature,
      pop: p.probabilityOfPrecipitation?.value ?? 0,
      wind: mph(p.windSpeed),
      dir: p.windDirection || "",
      gust: gust.get(t) ?? null,
      sky: p.shortForecast || "",
      day: !!p.isDaytime,
    };
  });
  return { hours, updated: hourly.properties.updateTime || hourly.properties.generatedAt || null };
}

async function alerts() {
  const a = await nws(`https://api.weather.gov/alerts/active?point=${LAT},${LON}`);
  return (a.features || []).map((f: any) => {
    const p = f.properties;
    return { id: p.id, event: p.event, headline: p.headline, severity: p.severity, urgency: p.urgency, onset: p.onset, ends: p.ends || p.expires, area: p.areaDesc };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).schema("club");
    const { data: row } = await db.from("weather").select("forecast_at").eq("id", 1).maybeSingle();
    const patch: Record<string, unknown> = { id: 1 };
    const errs: string[] = [];
    try { patch.alerts = await alerts(); patch.alerts_at = new Date().toISOString(); } catch (e) { errs.push(String(e)); }
    const stale = !row?.forecast_at || Date.now() - Date.parse(row.forecast_at) >= FORECAST_EVERY - 60e3;
    if (stale) {
      try { patch.forecast = await forecast(); patch.forecast_at = new Date().toISOString(); } catch (e) { errs.push(String(e)); }
    }
    patch.error = errs.join("; ") || null;
    const { error } = await db.from("weather").upsert(patch);
    if (error) throw error;
    return json({ ok: !errs.length, forecast: stale, errors: errs });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
