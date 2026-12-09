# Daymark

Daymark is a Windows-first task and consistency tracker. It keeps its SQLite database in Electron's Daymark user-data directory.

## Run locally

Use Node.js 22.12 or newer (Node 24 recommended).

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd start
```

Run `npm.cmd start -- --smoke-test` to exercise the desktop renderer with an in-memory SQLite database. Rebuild after editing renderer code. The desktop runtime supplies the SQLite bridge. Vite alone serves the frontend without desktop services.

The new workspace starts empty. Open **Tasks & Schedules** to create a task, or add one from **Today**. Use **Settings** to set your display name, enable reminders, or choose desktop cards under **Desktop widgets**. Enable the master switch, select the cards you want, and leave **Start at Windows sign-in** checked to load them when you sign in. You can also open these controls from **Widget settings** in the Daymark tray menu. Drag the handle above any desktop card to move it independently. Daymark remembers each card’s position. Under **Desktop widgets**, choose a widget design and adjust **Widget width** and **Checklist height**, then select **Apply widget layout**. The Premium designs section includes After Hours, Telemetry, Tideglass, and Vesper. These designs are available to try.

Choose a palette under **Settings → Appearance**. Graphite and Slate are standard dark themes. **Premium themes** includes Midnight Amber, Neon Forest, and seven palettes with atmospheric backgrounds. The app, reminder popups, and desktop cards share the selected palette. The application continues running in the tray when its main window is closed. Use **Quit Daymark** from the tray menu to exit. At the scheduled time, an audible desktop popup shows the number of unfinished tasks while Daymark is open or running in the tray. Save the time with **Save settings**. Use **Test reminder** to preview the popup separately.

Use **Analytics & Reports → Monthly report** to open a past month and export a PNG. Use **Calendar** or **Yearly Overview** to select a past date and correct recorded statuses. In **History**, use **Choose date** to browse dates or **Today** to return to the dashboard.

In **Tasks & Schedules**, **Archive** pauses a task and preserves its history. Open **Archived tasks** to restore it or delete it permanently. **Delete** removes the task and all its records.

New tasks start from the day you create them. Select **Include this task in past dates this month** during creation to add records for past dates that match the task’s schedule. Those entries start incomplete and can be updated in **History**.

## Windows installer

`npm.cmd run dist` builds an unsigned per-user MSI installer under `release\installer` (`Daymark 0.1.0.msi`). It may need network access on the first run to fetch packaging tools. When the unpacked package is available, launch `release\installer\win-unpacked\Daymark.exe` directly with its sibling files in place.

## Social setup

Friends, authentication, private groups, and challenges are pending. The local application requires no account or backend. Phase 7 requires a Supabase project URL and publishable key, database migrations with row-level security, and configured authentication redirects. Deploy the sharing policies before enabling the social UI. Service-role keys belong on the server. See ROADMAP.md.
