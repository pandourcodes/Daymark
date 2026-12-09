# Daymark development instructions

- Build a desktop-first daily task and consistency tracker. Use React, strict TypeScript, Vite, Tailwind, Electron, Lucide, Recharts, and SQLite. Use Supabase only for the authenticated social phase and keep services free to use.
- Follow DESIGN.md and the approved dashboard reference. Keep the navigation order and dashboard scope. Request approval before changing the approved layout.
- Keep task definitions separate from date-specific records. Preserve historical snapshots through edits, archive, and restore. Archived tasks pause until restored. Explicit task deletion removes all dates and historical records for that task. Use local calendar dates and reconcile missed days. A scheduled day succeeds only when every task is completed. Empty days are neutral.
- Store data locally by default. Keep Electron context isolation and sandboxing on, validate IPC input, and never ship service-role credentials. Restrict future social progress sharing to accepted friends and authorized group members. Keep task names private unless explicitly shared.
- Ship an empty workspace. Put sample data in clearly identified test or development fixtures. Favor reusable modules and keep platform services outside the UI.
- Test changed workflows, fix build errors, and update ROADMAP.md as features are implemented and verified. Keep changes inside the project and avoid destructive Git operations.
