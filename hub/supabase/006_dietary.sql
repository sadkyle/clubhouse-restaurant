-- Tweak round 6: dietary items with a level, preferred name, extra phone.
-- dietary: [{ "name": "Gluten", "level": "allergy" | "intolerance" | "preference" }]
-- allergens stays in step with the allergy-level names so every alert keeps working.
alter table reservations.people add column if not exists dietary jsonb not null default '[]'::jsonb;
alter table reservations.people add column if not exists preferred_name text not null default '';
alter table reservations.people add column if not exists alt_phone text not null default '';
alter table reservations.people add column if not exists prefer_alt_phone boolean not null default false;
update reservations.people
   set dietary = (select coalesce(jsonb_agg(jsonb_build_object('name', a, 'level', 'allergy')), '[]'::jsonb) from unnest(allergens) a)
 where dietary = '[]'::jsonb and coalesce(array_length(allergens, 1), 0) > 0;
notify pgrst, 'reload schema';
