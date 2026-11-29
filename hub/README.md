# Clubhouse hub

Reservations and table management for Applebrook, built to sit beside T's Tables (`/floorplans`) in one shell.

- Vite + React. `npm install`, `npm run dev`, `npm run build`.
- Data: Supabase project "Applebrook Golf Club Apps". Reservations live in the `reservations` schema (see `supabase/001_reservations.sql`). Rooms, tables, standard layouts and events are read from `floorplans.layouts` and never written from here.
- Deploys from this folder as its own Vercel project in the Applebrook Golf Club team.
- Permissions are off while testing. The header's "Test as" switch shows the app as an open tablet, service staff, booking staff, or a manager. Views: Host, Kitchen / Busser, Somm / Manager.
