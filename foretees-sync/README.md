# ForeTees sync (Pi)

Pulls the next 60 days of ForeTees golf tee times and dining reservations and events every hour from 6am to 10pm Eastern and sends them to the hub's `foretees-ingest` function.

Setup: copy this folder to the Pi, then `bash install.sh`. It asks for the ForeTees login once and runs a test pull.

- Run by hand: `npm run sync` (or `npm run check` for screenshots in `logs/`).
- Next run: `systemctl list-timers foretees-sync.timer`.
- Last run's output: `journalctl -u foretees-sync -n 50`.
- Failures are logged in the hub (`club.sync_runs`), flagged on the dashboard and emailed to Kyle.

Phones, emails and birthdays are dropped on the Pi before anything is sent.
