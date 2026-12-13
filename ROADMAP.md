# Daymark roadmap

- [x] Phase 1 — React dashboard and desktop shell. Launched the unpacked Windows app and inspected the empty dashboard.
- [x] Phase 2 — Versioned task definitions, categories, recurrence, status, archive and restore, deletion across all dates, and SQLite storage.
- [x] Phase 3 — Local date reconciliation, historical edits, and streak calculations.
- [x] Phase 4 — Calendar heatmap, history, and yearly overview. The styled History calendar and its Today shortcut passed renderer tests. Added opt-in current-month backfill with tests for scheduled dates and historical corrections.
- [x] Phase 5 — Analytics, monthly reports, and PNG export implemented. Verified the report view and rendered totals with test data. Verified a complete 1080×1080 PNG written by the Windows app using an isolated test destination. The interactive Save dialog still needs a manual check.
- [x] Phase 6 — Scheduled tray reminders, app themes, and Windows sign-in startup. My Day replaces the separate desktop cards with a right-edge panel for daily tasks and activity history. The panel supports pinning, temporary hiding, and restoring from the tray or Settings. Verified expansion, pinning, History, task creation, completion, temporary hide, and restore in the packaged Windows app. Added live theme matching, direct date selection in widget History, and reduced-motion-aware widget and task animations. Verified theme sync and date selection in the Windows smoke test.
- [ ] Phase 7 — Implemented guest and email/password access, unique usernames, friend requests, private weekly challenges, and score-only sharing. Local PostgreSQL checks covered the social workflow and access controls. Verified hosted guest sign-in in Electron and two-guest friend requests, private invites, and score sharing on Supabase. Added the Windows Google OAuth flow and verified the loopback callback and cancellation locally. Enabled the hosted Google provider and verified a real Google sign-in returning to Daymark and loading its social profile. Email delivery remains pending. Added first-run account setup, optional offline use, 14-day username changes, separate friends and requests views, opt-in friend sharing, and percentage leaderboards with flexible private challenge lengths. Verified hosted guest challenges and privacy enforcement. Added separate per-account workspaces, private cloud task backups, profile photos, and detailed progress bars and task lists for active challenges. Verified workspace isolation, restore, and sign-out in Electron. Simplified challenge cards and enabled automatic daily task visibility among active challenge members, including common-challenge activity among accepted friends. Added a named membership list, owner handoff on leave, single-challenge leaderboard selection, status rows, and signed-out access from Friends & Challenges, Settings, and the profile menu. My Day stays hidden while the main window is visible, including while Windows dropdowns take focus. Verified widget restoration, account isolation, and challenge privacy in Windows and PostgreSQL checks.
- [ ] Phase 8 — Production build and 24 automated tests passed. Built the unsigned x64 MSI and verified its embedded app and widget helper against the current unpacked build. The download is 103.7 MiB and the unpacked payload is 311.6 MiB. Clean install and upgrade still need a live check because this environment cannot access the Windows Installer service.

- [x] Daymark 0.4.4 — Profile photos update the header after upload and removal. My Day supports five appearances and independent window width and height, with legacy settings retained. Verified photo changes and widget resizing with the Windows smoke checks.

- [x] Daymark 0.4.5 — My Day uses draggable edges and corners and saves its size. Appearance choices use visual previews. Verified resize bounds, size retention, and the widget smoke flow.

- [x] Daymark 0.4.6 — My Day uses a fixed gray, red, and green activity palette. Completion times use light badges in Paper. Verified rendered colors across all five widget appearances.

- [x] Daymark 0.4.7 — Task reminders now check every two hours while enabled and show a sidebar popup with a short chime when tasks are unfinished. Verified the scheduler and Windows popup.

- [x] Daymark 0.4.8 — Added the Daymark logo to the app, system tray, and Windows packaging. The branded setup executable wraps the MSI to retain the existing upgrade path.

- [x] Daymark 0.4.9 — Same-day category edits now update Today for tasks in every completion state. Existing stale categories are reconciled for today, and past snapshots and completion times are preserved.

- My Day now appears on the Windows desktop, opens from a logo tab, and remembers the edge and vertical position selected with its drag grip. Settings controls whether the widget appears. Verified foreground-helper output and the Electron widget flow.

- My Day supports Desktop only, Always show, and Off. The Supabase beta caps online accounts at 100 and preserves existing sign-in and offline access.

- Ubuntu amd64 packaging, Linux desktop reminder notifications, and X11 My Day integration are implemented. Verified the package layout and Windows regression tests. A live Ubuntu desktop test is pending.

- Daymark 0.4.14 adds reminder intervals of 30 minutes, 1 hour, 2 hours, and 5 hours. Friend sharing is now under Friends → Sharing.

- Friends sharing defaults and per-friend task and progress permissions are supported by the social SQL migration.

- Same-day task renames now update My Day and Today for every completion state while preserving past task names.
