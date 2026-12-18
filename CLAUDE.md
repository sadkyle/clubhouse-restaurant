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

## Project map

Decisions and logged tweaks live in the plan doc. This section is the technical map; update it in the same commit as any change it describes.

### Hosting and data
- Hub: clubhouse-hub-ten.vercel.app, Vercel project `prj_aLom1h8nwKKBwRgrkH3u9XVpkc2n`, team `team_GhoTZ2jHIE3SerUIxW8n6GPq`. Pushes to main deploy.
- T's Tables: clubhouse-restaurant-floorplans.vercel.app, project `prj_DX3D6Amtmhdxfu7cngjxXsJ9g0vt`. Ignored Build Step (`git diff --quiet HEAD^ HEAD ./`): it rebuilds only when the newest commit touches `floorplans/`; if a floorplans change ships inside a multi-commit push, start its production deploy by hand.
- Inventory (`sadkyle/applebrook-inventory`, applebrook-inventory.vercel.app) and Wine Menu (`sadkyle/applebrook-winemenu`, applebrook-winemenu.vercel.app) live in their own repos with their own pass rules ("build this pass"; never touch LCB codes or SKUs).
- Supabase `rwwequdlmndyitlsyhjb`. Schemas: shell, club, fsheets, reservations, floorplans, inventory, winemenu, guestrooms, public.
  - `club.members` (shared member list; client `members()` in `lib/supabase.js`), `club.events` (start_time/end_time, member_id, draft, floor_id), `club.floor_times`, `club.places`, `club.event_tags`, `club.tee_sheet`.
  - `fsheets.sheets` (one per event day; `data.fill[cellId]` holds template fill-ins, `data.style` { font, size } overrides the template for that sheet), `fsheets.weeks` (Hurricane Sheet per Monday: `{ edits: { "eventId:day": { time, text, hidden, hl } }, extra: [{ id, day, time, text, hl, at }] }`, published_at), `fsheets.packages` (category groups food packages in the wizard and library), `fsheets.settings` (presets, distribution, emailPackets, `templates` [{ id, name, layout }] and `template` = the one in use), `fsheets.invoices`, `fsheets.archive` (copies of deleted work that had been published or sent: kind sheet, event, invoice, floor_plan).
  - `guestrooms.rooms` (7 rooms: setup, tier, rate, status), `guestrooms.stays` (hold, confirmed, checked_in, checked_out, canceled; member_id sponsor, guest_id in the Guest Book, no_show, heard_from, cancel_fee, invoice_id), `guestrooms.stay_rooms` (room and rate per stay; a trigger blocks double-booking), `guestrooms.settings` (cancelFee, cancelHours, emails off). RPCs: `set_room_status` (anyone with the tool), `overnights_on(day)` (dashboard and the dining Overnight marker). Guest room invoices are `fsheets.invoices` rows with `stay_id`.
  - Rules: reads `shell.can_use(tool)`, writes `shell.can_edit(tool)`, package library `shell.has_perm('package-library')`, invoices managers only. Members: read with Reservations, Function Sheets or Calendar; write with Reservations.
  - RPCs: `fsheets.delete_sheet(event, day, event_too, floor, invoices[])` (managers only; archives anything in a published week or a sent invoice, deletes the rest), `fsheets.day_published(day)`.
  - Edge functions: shell-admin, invoice-send, guest-room-email (Resend; does nothing while guestrooms settings has emails off), foretees-ingest (verify_jwt off, sync key auth; source in `hub/supabase/functions/`). `packet-send` is not written yet; `fsheets/send.js` only calls it when `emailPackets` is on.
- Migrations that move or drop tables go through apply_migration, which asks Kyle to approve: tell him to watch for the prompt.

### Routes (hub)
- `/` tiles, `/settings` (owner), `/sign-in`, `/set-password`, `/calendar`.
- `/function-sheets` Hurricane Sheet (`?week=` a Monday; + New event asks Event wizard or Blank sheet, both make a draft event first); `/function-sheets/<event id>?day=` editor (`&build=1` opens the Event Wizard); `/events`, `/packages`, `/settings`, `/settings/layout` (template designer), `/packet?week=`, `/invoices`, `/invoices/<id>`; `/invoice/<token>` public invoice.
- `/guest-rooms` board (left third: rooms for the chosen night, live status tonight; right: month calendar with a pip per booked room, navigated like the Club Calendar); `/guest-rooms/invoices/<id>` invoice (Send greyed while emails are off).
- `/reservations/` (`?date=`), `/floorplans/` (build-time copy of T's Tables with `floorplans-gate.js`).

### Behavior worth knowing
- Events block rooms only between start and end time; no times means all day. Draft events (blank sheets without a title and time) stay off the calendar, dashboard and room blocking. Event-blocked rooms can be booked with a manager PIN (saved as approved_by).
- Guest Rooms: full access is managers with the tool (reception and managers); anyone else with it sees the board and changes room status only. Check in sets rooms Occupied, check out Vacant. A no-show bills every night until Heard from guest (at least one night); a late cancel bills cancelFee per room.
- Function Sheets menu table: one line shows only when a table is empty. Enter on a dish goes to its description, Enter on the description adds the next dish, Shift+Enter is a line break, Backspace on an empty line removes it, Tab off the last box of the last line adds one. Drag handle and remove sit in a thin column between time and menu (`td.fgrip`, `col.gcol`), zero width in print and absent read-only and in Word. Dragging (menu lines by the handle, charges rows anywhere) uses `startRowDrag` in Paper.jsx: the row lifts and follows the pointer, the others slide aside, it settles on release; a moved menu line joins the time block of the line above where it lands. Prices and range "to" prices fill in to two decimals with commas on leaving the box (`fmtPrice`); anything not a plain number stays as typed. A time on any row splits it into a new time block (`blocks` stay the stored shape); clearing it joins the row back. Heading on the toolbar flips the current row.
- Sheet templates (`fsheets/layout.js`): sections are grid boxes (rows of cells, each a field, fill-in or fixed text; widths are percents of the row, a section renders as one table whose columns are every cell edge), the two menus (column labels and widths) and charges. `Paper` and `buildDocx` both render from `activeLayout(st)`, so the editor, print, packet, invoices and Word all follow the template in use, past sheets included. Paper is true scale (pt x 4/3 px, page size and margins from the template); on screen it shows at `zoom: var(--sz)`, set by the zoom control bottom right (`ZoomControl` in Paper.jsx: 50% to 200% in 10% steps, tap the percent for 80%, kept in localStorage `fs.zoom`; on the editor, designer, packet and invoices; print stays true size). The editor toolbar's Font and Size change only that sheet (`data.style`, applied by `sheetLayout`, carried to print and Word); picking the template's value drops the override. Designer: click to select, drag a box to move (beside, above, below), drag an edge to resize (snaps to other rows' edges, then a 24-step grid when Snap is on), undo/redo, saves as you go plus Save (and Ctrl+S) with a Saved toast (`Toast` in ui.jsx), Save as, Start from a copy, Rename, Reset to default, Use for all sheets.
- Event Wizard (`fsheets/Builder.jsx`): a step bar runs across the top once a path is chosen; any step opens on a click and nothing is locked (Next always works), and the review screen flags empty header fields (event, date, timing, location, guest count, contact, phone, email; `flagBlank` on Paper, screen only). Rooms, packages and bar packages are one-line pick lists; rooms A to Z, food packages folded by category (`CATEGORIES` order, then others A to Z, uncategorized as Other; `groupPackages`). Private event or Clubhouse event (for now just closes onto the blank sheet). Cancel or the X on a wizard started from + New event asks "Are you sure you want to cancel this event?"; Yes deletes the draft event and goes back to the Hurricane Sheet (`isNew`/`onDiscard`); opened from an existing sheet it just closes. Setup and contact fields run about half the modal wide. Private: setup (primary contact from the member list, Sponsored event toggle opens a sponsoring member search and makes the contact typed-in, event name, date, start and end as typed text (`parseTime`: 6, 6pm, 630, 18:30; no am/pm reads 7 to 11 as morning and 12, 1 to 6 as afternoon, an end time takes the first reading after the start; end fills in 3 hours after start) > contact (the same primary contact field, then phone and email filled from the member) > rooms (rooms held by another event overlapping the time are disabled) plus guest count > one main package or Start from scratch, plus add-on packages (each its own time block, before the main; Meetings holds Full Day Meeting and Half Day Meeting) > course picks for the main package > dietary needs (Reservations' dietaryList or `DIET_DEFAULTS`; dishes whose package item `contains` clashes are flagged with a special-prep note that lands under the dish; needs go into Setup notes) > beverages (main package's Includes shown, bar package and hours, special requests as a bev line) > additional needs (saved charges checklist, setup notes). Finish lands in the editor's review mode: only time boxes open, header Edit, Save (toast), Share (Word file through the device share sheet, shown where the browser supports it), Print, Word. A sheet that already has menus keeps them and the wizard's blocks land after.
- Package library items have one price: in a package with a base price it's a supplement (`supp`), without one it's the item's own price pp (`price`); saving moves the number to the right key. Each food package has a Category dropdown (New category adds one). Each item has a Contains tag list (`contains`, from `CONTAINS` in Builder.jsx) used by the wizard's dietary flags.
- Hurricane Sheet cover: date rows have a D9D9D9 fill and run 14 pt (screen, print, Word).
- Hub top bar (`.shell .shellbar`) is 48px with 14px buttons, sized for PC; Reservations keeps its iPad-size `.hdr`.
- Function Sheets is sized for a desktop: `body.fspc` (set while the tool is open) tightens its modals, buttons, fields and lists and centers modal titles; other tools keep their sizes. Every More in Function Sheets (Hurricane Sheet, editor, invoice, designer) is a dropdown (`DotMenu` with `button`), not a modal; the editor's Tax exempt and the invoice status are ticked items in it.
- Delete function sheet (editor More, managers only): confirm, then a checklist of what's attached (calendar event with its other day sheets, floor plan, that day's invoices) with Delete and Delete all; runs `fsheets.delete_sheet`.
- Function Sheets: autofill to the Hurricane Sheet is one way. Unpublished weeks and brand-new sheets autosave; published weeks open read-only behind Edit and save on Save/Done. Cloud is the master while Kyle tests; H drive becomes master when T takes over.

### Code map (hub/src)
- `shell/`: Shell.jsx (routes, tiles), Settings.jsx, Calendar.jsx, EventSheet.jsx, Dashboard.jsx.
- `rooms/`: GuestRooms.jsx (board, booking, stay card, settings), data.js, rooms.css.
- `fsheets/`: FSheets.jsx (routes, All events), Hurricane.jsx + hurricane.js, NewSheet.jsx (New event: Blank sheet or Event wizard), SheetEditor.jsx (editor, Heading/Menus toolbar, Menus panel, charge sheets, delete flow), Paper.jsx (the sheet from the template: grid boxes, menu table, charges, Cell), layout.js (template model and edits), Designer.jsx (template designer), Builder.jsx (Event Wizard), Library.jsx, FsSettings.jsx, Invoices.jsx, Packet.jsx, docx.js, model.js, send.js.
- Reservations: App.jsx, `lib/floor.js`, Booking.jsx, BookingModal.jsx, `lib/store.js`. `ui.jsx`: Sheet, SaveAsk, ExitApp, PinSheet, useDragBox, Toast, DotMenu (dots or a labelled button; head, sep, check items). `lib/unsaved.js`: save prompts and close handling. `lib/access.js`: canUse, canEdit, hasPerm.

### Testing
- Playwright against `vite preview` on 4173 with an in-memory PostgREST mock (mock.py, seed.py with a stand-in for `delete_sheet`), plus a Function Sheets pass (menu lines, delete, designer), a regression pass (packet, invoices, public stay invoice, Guest Rooms board, settings) and a Word packet check; Word files checked by converting with LibreOffice. The scripts live outside the repo, so rebuild them in a new session. Cloud sessions can't reach the live hub URL; check deploys through Vercel.
