// Writes the seed part of 010_packages.sql from packages-2026.mjs.
import { PACKAGES, PRESETS } from './packages-2026.mjs'
const q = s => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`)
const n = v => (v == null ? 'null' : String(v))
const rows = PACKAGES.map((p, i) => `  (${q(p.name)}, ${q(p.kind)}, ${n(p.price)}, ${n(p.addl)}, ${n(p.extra_price)}, ${n(p.min_guests)}, ${q(p.includes || '')}, ${q(JSON.stringify(p.courses))}::jsonb, ${i + 1})`)
console.log(`insert into fsheets.packages (name, kind, price, addl, extra_price, min_guests, includes, courses, sort)
select * from (values
${rows.join(',\n')}
) v(name, kind, price, addl, extra_price, min_guests, includes, courses, sort)
where not exists (select 1 from fsheets.packages);

insert into fsheets.settings (org_id, data) values ('00000000-0000-4000-8000-000000000001', ${q(JSON.stringify({ house: 0.2, foodTax: 0.06, bevTax: 0, estimate: 'range', font: 'Garamond', presets: PRESETS }))}::jsonb)
on conflict (org_id) do nothing;`)
