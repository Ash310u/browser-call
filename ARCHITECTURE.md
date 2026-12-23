# Architecture

A library that adds browser video calls to an existing web app. It needs one route in that app and an email account. It needs no database, media server, or login.

Made for small sites: teachers, freelancers, portfolios and small businesses.

Status: agreed design. Progress and build steps are in [PLAN.md](PLAN.md). The package name `browsercall` is a placeholder.

## Parts

| Part | Runs in | Job |
|---|---|---|
| `browsercall/react` | Browser | `<CallButton>` and `<CallRoom>` |
| `browsercall` (core) | Browser | Room, lobby, media, quality, camera places |
| `browsercall/server` | The developer's backend | Signs links, sends email, returns room credentials |
| Nostr relays (public) | Internet | Pass encrypted setup messages between browsers |
| STUN / optional TURN | Internet | Find addresses / relay media when direct calls are blocked |

Media goes directly between browsers. If TURN is configured and needed, it relays encrypted media.

## Stack

| Need | Choice | Why |
|---|---|---|
| Language | TypeScript | Library users get types |
| UI | React; Next.js demo app | First supported framework |
| Connections and signalling | Trystero, version pinned | WebRTC mesh, encrypted signalling, verified host and roles |
| Signed links | jose | Expiring signed tokens (JWT) |
| Email | Nodemailer | Works with any SMTP account |
| Styling | Plain CSS with variables | No styling dependency for library users |
| Build | tsdown, pnpm workspace | One npm package with separate browser and server entries |
| Tests | Vitest, Playwright | Logic, and real browsers with fake cameras |

Trystero is pre-1.0, so only `core/transport.ts` may import it. That keeps it replaceable.
Nodemailer needs the Node.js runtime, not an edge runtime.

## Backend route

All four are POST requests.

| Endpoint | Input | Does |
|---|---|---|
| `/request` | Name, email and optional reason | Emails the host an Accept link |
| `/accept` | Accept token, host's `userId` | Emails the customer a join link; returns room credentials and the join link |
| `/decline` | Accept token | Emails the customer a polite decline |
| `/join` | Join token | Checks signature and expiry; returns room credentials |

- Tokens sit after `#` in links, so they are not sent to servers when a link opens. The page then POSTs the token.
- Opening an Accept link does nothing by itself. The host must click a button.
- `requestId` is random. The waiting room's password is an HMAC of `requestId` using `CALL_SECRET`, so nothing is stored.
- Accept links last 24 hours and join links 30 minutes by default.
- Accept and join tokens have different purposes and cannot be swapped.
- Room credentials are the room ID, waiting room password, ICE server list and settings. They never include the call's own password.

## Login

The framework has no login. By default, `<CallButton>` asks for a name and email. A site with its own login can pass `getUser` to supply them instead, or put the button behind its login.

## Email

- Any SMTP account works. The guide uses Gmail with an app password, which needs no DNS setup.
- Emails are sent from the owner's real address, kept short, with one link.
- Customers are emailed only after the host accepts or declines, so a request alone cannot send email to a stranger.
- After accepting, the host also gets a **Copy join link** button in case the email is slow or lost.
- Later: hidden trap field, optional Turnstile check, email test command, and a guide to SPF, DKIM and DMARC.

## Host and admission

- The host's browser creates its identity when accepting. Its `userId` is part of the room ID, so guests can verify the host.
- There are two rooms. Guests knock in the **lobby**. The host's browser makes the **call's** password and gives it only to people it admits, so others cannot connect to the people talking.
- The host also signs the list of admitted people. Browsers send media and chat only to people on it, which is how removing someone works.
- Guests keep their identity for the browser tab, so a reload does not need admitting again. The host can also reload and return.
- Accepting again on another device creates a new room and sends a new link.
- If the host disconnects, the call continues for 2 minutes, then closes. **End call** closes it immediately.

## Media rules

- Participants: unlimited by default (`maxParticipants: null`).
- Cameras: at most 5 sent at once (`maxCameras: 5`), first come first served, with one place reserved for the host. Larger rooms get fewer places.
- Guests ask the host's browser for a camera place. No answer is not a refusal: the guest keeps the camera and asks again. Others send audio only.
- Microphone, camera and screen are separate streams, so each can stop independently.
- Everyone's first track is audio, silent if they have no microphone. Chrome rejects two sides that start at once with different track types.
- Quality drops as people join or a connection weakens. Audio is protected first.
- One person shares a screen at a time, and cameras shrink or pause.

Starting quality values, to be tuned by testing:

| People, all with cameras on | Resolution | Frames/sec | Maximum per connection |
|---|---|---|---|
| 2-3 | 1280x720 | 30 | 1.5 Mbps |
| 4 | 854x480 | 25-30 | 0.8 Mbps |
| 5 | 640x360 | 20-25 | 0.5 Mbps |
| Around 10, with 2-3 cameras | 640x360 | 15 | 0.3 Mbps |
| Screen share | Up to 1080p | 5-15 | About 2 Mbps |

Trystero's `getPeers()` exposes each `RTCPeerConnection`, which is where these limits are applied.

## Customisation

1. Settings, such as `maxCameras` and `chat`.
2. Colours, logo, text and emails.
3. Own UI with `useCall()`. Our `<CallRoom>` uses the same hook.
4. Own services (email API, relay, signalling), after the first release.

## Folders

```text
packages/browsercall/src/
  core/    session (whole flow), call (people, media, chat), transport (Trystero),
           media, places, quality, stats, api
  react/   CallButton, CallRoom, useCall, text, styles.css
  server/  handler, tokens, email, turn, cli
examples/nextjs/
docs/guide.md
```

## Known limits

- Without TURN, calls fail on networks that block direct connections. VPN browser extensions often cause this, because they stop WebRTC going around the VPN.
- People in a direct call can see each other's IP addresses.
- Links are reusable until they expire, and a guest who already has the lobby password can return to the lobby. The host still decides who is admitted.
- Whoever has the Accept link can host that call, so it must not be forwarded.
- A removed person receives nothing more, but knows the call's password, so a changed browser could still see names and IP addresses until the call ends.
- Chat sent while someone is reconnecting does not reach them.
- Public relays have no uptime guarantee. `relayConfig` allows a private one.
- The request form is public by default, so bots can fill the host's inbox until the spam checks are added. Rate limiting is the developer's job.
- Browser rules like camera places rely on participants running unmodified code.
