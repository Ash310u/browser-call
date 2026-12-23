# browser-call

Video calls for any small site, direct between browsers. No media server, database or login.

A visitor asks for a call, you accept by email, and you talk in the browser.

- [Setup guide](docs/guide.md)
- [Architecture](ARCHITECTURE.md)
- [Plan and progress](PLAN.md)

Not released yet. It still needs testing on real networks, phones and Safari.

## Run the demo

Needs Node.js 22 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

1. Open http://localhost:3000 and request a call.
2. The email appears in the terminal. Open its Accept link and accept.
3. Open the join link from the second email in another browser, then admit the guest.

To send real emails, copy `examples/nextjs/.env.example` to `examples/nextjs/.env.local` and fill it in.

Other devices need the page on HTTPS, because browsers block the camera and microphone without it.

## Test

```bash
pnpm typecheck
pnpm test
pnpm --filter example-nextjs exec playwright install chromium-headless-shell firefox  # once
pnpm test:e2e
PUBLIC_RELAYS=1 pnpm test:e2e   # uses the real public relays
```

## Licence

[MIT](LICENSE)
