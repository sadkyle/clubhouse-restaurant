# Working rules for this repo

Kyle tests everything on his own device. These rules apply to every build in `hub/` and `floorplans/`.

## Screens and modals

- No clutter on the first pass. Each screen shows only the basics; everything else sits one tap away (a "More" link, a dropdown, a second step).
- A dropdown replaces any row of more than a handful of buttons.
- No helper text, hints or instruction lines on screen ("comma separated", "tap to…", subtitles that repeat the title). If a screen isn't clear without them, fix the screen.
- Field counts flex when the fields are genuinely needed. Ask whether each field earns its place before adding it.
- Every modal can be clicked and dragged by its header (`useDragBox` in `hub/src/ui.jsx`).
- Data imported from Clubessential (name, member number, type, status, birthday, phone, email) is read-only everywhere, managers included. Local additions (preferred name, extra phone, dietary, preferences, notes) are editable.
- Anything on screen works. No placeholder buttons or inert controls.

## Before anything ships

- Check every screen or modal that this change touched against the rules above, including older screens that were only rewired. Screens the change didn't touch don't need a recheck.
- Run the Playwright pass against `vite preview` and look at the screenshots of the changed screens.

## Process

- Nothing gets built until Kyle says "build". Tweaks are logged in the plan doc first (Google Doc `1GmxFc_YZuQz4bjGz6icnGJg5W93lOtGdbw2NNEaeAEA`).
- `floorplans/index.html` (T's Tables) is edited only from its own chat.
- Migrations live in `hub/supabase/` and are numbered in order.
- No em dashes in UI copy.
