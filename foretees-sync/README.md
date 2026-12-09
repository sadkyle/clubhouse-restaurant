# ForeTees sync (Pi)

Pulls the next 60 days of ForeTees golf tee times and dining reservations and events every hour from 6am to 10pm Eastern and sends them to the hub's `foretees-ingest` function.

Setup: copy this folder to the Pi, then `bash install.sh`. It asks for the ForeTees login once and runs a test pull.

On Windows instead: unzip this folder somewhere it can stay (like `C:\foretees-sync`) and double-click `setup.cmd`. It needs Node.js and Chrome, asks for the ForeTees login once, runs a test pull and adds a Task Scheduler job called "ForeTees sync" (hourly 6am to 10pm while you're signed in). The last run's output is in `logs\last-run.txt`. To stop it: Task Scheduler, delete "ForeTees sync". Moving to the Pi later: delete the task, copy the folder over, run `install.sh`.

- Run by hand: `npm run sync` (or `npm run check` for screenshots in `logs/`).
- Next run: `systemctl list-timers foretees-sync.timer`.
- Last run's output: `journalctl -u foretees-sync -n 50`.
- Failures are logged in the hub (`club.sync_runs`), flagged on the dashboard and emailed to Kyle.

Phones, emails and birthdays are dropped on the Pi before anything is sent.
