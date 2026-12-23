# browser-call

Video calls for any small site, direct between browsers. No media server, database or login.

Early development: only the two-person call exists so far. See the [architecture](ARCHITECTURE.md) and the [plan](PLAN.md).

## Run the demo

Needs Node.js 22 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000, start a call, and open its link in a second browser window.

Other devices need the page on HTTPS, because browsers block the camera and microphone without it.

## Test

```bash
pnpm typecheck
pnpm test
pnpm --filter example-nextjs exec playwright install chromium-headless-shell  # once
pnpm test:e2e
PUBLIC_RELAYS=1 pnpm test:e2e   # uses the real public relays
```
