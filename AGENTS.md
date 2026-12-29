## Agent usage preference

The user explicitly enabled multi-agent work on 2026-12-29, replacing the previous single-agent preference. Use sub-agents for independent tasks that benefit from parallel work. The primary agent remains responsible for integration and final verification. This preference applies until the user changes it.

## Project conventions

- Build a website used directly in the browser by the owner's acquaintances. No native/mobile/desktop app, account system, password gate, or login is required.
- Keep public provider operations bounded by server-side input validation and shared rate limits in production; pages remain publicly accessible.
- Follow `PLAN.md`; repository setup does not imply implementing every phase.
- Use npm and keep `package-lock.json` in version control.
- Keep provider credentials and service modules on the server. Never use `NEXT_PUBLIC_*` for secrets.
- Run `npm run check` before handing off changes.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
