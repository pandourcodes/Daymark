# Daymark

Daymark is a desktop app for Windows and Ubuntu for recurring tasks and daily consistency. It works offline with a local SQLite database. An optional Supabase account adds private backups and optional task sharing with friends.

## Download and install

**[Download Daymark on itch.io](https://pandourcodes.itch.io/daymark)**

| Platform | Installation |
| --- | --- |
| Windows (x64) | Download `Daymark-0.4.15-x64-Setup.exe`, run it, then open Daymark from the Start menu. |
| Ubuntu / Debian (amd64) | Download `Daymark-0.4.15-amd64.deb` and run the commands below. Open Daymark from the app menu after installation. |

```bash
cd ~/Downloads
sudo apt install ./Daymark-0.4.15-amd64.deb
```

The Linux package targets 64-bit Intel and AMD systems. The My Day edge widget uses X11 on Linux. On Wayland, you can still use the main app and receive desktop reminders while Daymark runs.

## Features

- Schedule one-time, daily, weekday, weekend, or custom recurring tasks. Review and correct earlier days without changing the original schedule.
- Track streaks and completion in monthly and yearly heatmaps. Export monthly reports as PNG images.
- Hover over the Daymark logo at the edge of the desktop to open My Day. Use the grip to move it along either edge, or drag a corner to resize it. Choose one of five appearances in Settings.
- Get a desktop reminder every 30 minutes, 1 hour, 2 hours, or 5 hours when today’s tasks are unfinished. Reminders work while Daymark is open or running in the Windows tray.
- Share today’s tasks and completion with accepted friends. Choose what to share by default and adjust access for individual friends under **Friends → Sharing**.

## Develop locally

Use Node.js 22.12 or newer. Node.js 24 is recommended.

```sh
npm ci
npm test
npm run build
npm start
```

The app starts with an empty workspace. Create a recurring task under **Tasks & Schedules**, or enable the desktop widget under **Settings → My Day widget**.

Run `npm start -- --smoke-test` after building to exercise Electron, the task workflow, the widget, and reminder delivery with isolated data. Run `npm run dist` to build an unsigned per-user Windows x64 MSI under `release/installer`. Packaging may download Electron and installer tooling. The branded setup executable wraps the same MSI. To build it with NSIS, compile `build/setup.nsi` with `APP_VERSION` set to the package version and `LOGO_PATH`, `MSI_PATH`, and `SETUP_PATH` set to absolute Windows paths for the icon, MSI, and output EXE.

On Linux, run `npm run dist:linux` to build a Debian package with electron-builder.

## Architecture

- **Renderer:** React and TypeScript handle the dashboard, history, analytics, settings, and desktop widget.
- **Desktop:** Electron owns the SQLite filesystem and Windows integration. An isolated preload exposes app-specific commands to the renderer.
- **Data:** Task definitions are versioned separately from date-specific completion records. Archiving pauses a task and preserves its history. Deleting a task removes its records.
- **Online services:** Supabase Auth handles sign-in. The [social migration](supabase/social.sql) exposes a scoped RPC for friend requests, daily sharing, and registered-account backups.

## Optional Supabase setup

1. Apply [the social migration](supabase/social.sql) to your Supabase project. Enable anonymous sign-ins if you want guest accounts.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in a local `.env.local` file. Variables prefixed with `VITE_` ship in the desktop build. Use only your publishable key there.
3. For Google sign-in, configure a Google OAuth Web client with the callback URI provided by Supabase. Store the client secret in Supabase, add `http://127.0.0.1:43871/daymark-auth` to the Supabase redirect allowlist, and set `VITE_DAYMARK_GOOGLE_AUTH=true`. The app opens the system browser and uses a loopback PKCE callback.
4. For email registration, configure email delivery and confirmations in Supabase before setting `VITE_DAYMARK_EMAIL_AUTH=true`.
5. Rebuild and test with separate accounts. `npm start -- --social-smoke-test` uses isolated local data and creates a guest account on the configured project. Use a development project for this check.

Registered accounts have separate local workspaces and private task backups. Guest and offline workspaces stay on the device.

### Optional online account limit

Apply [the signup limit migration](supabase/signup-limit.sql) to a dedicated Daymark Supabase project to cap online accounts at 500, with new signups paused at 350 MB of database usage. Registered and guest accounts share the cap. Existing accounts can keep signing in, and offline mode remains available. The cap covers account creation, so check database and egress usage separately. To remove the cap, drop the `daymark_auth_capacity` trigger on `auth.users` and drop `public.daymark_signup_open()`.
