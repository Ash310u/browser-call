# Build plan

Follows [ARCHITECTURE.md](ARCHITECTURE.md). Finish each step's check before starting the next.

## Step 1: Two-person call

Proves the riskiest part. No email, backend or final design.

- [x] Set up the pnpm workspace, TypeScript, tsdown, Vitest, Playwright and the Next.js example.
- [x] `core/transport.ts`: the only file that imports Trystero.
- [x] Join a room from a link, with camera and microphone.
- [x] Mute, camera on/off and leave.
- [x] Set resolution, frame rate and data rate on one connection.
- [x] Show live resolution, data rate, lost audio, and direct or relayed.
- [x] Accept optional TURN settings. Not yet tried with a real TURN server.

**Done when:** a 30-minute call is stable between two different networks, and changing the quality settings changes the measured video.

**If per-connection quality control fails:** replace Trystero inside `transport.ts` before continuing.

**Status:** built. Automated tests pass on one computer, using a local relay and the public relays, and confirm per-connection quality control. The 30-minute call between two networks is still to do.

## Step 2: Request, accept and join

- [x] `server/tokens.ts`: sign and check accept and join tokens.
- [x] `server/email.ts`: SMTP sending, plus request, invite and decline emails.
- [x] `server/handler.ts`: `/request`, `/accept`, `/decline`, `/join`.
- [x] `<CallButton>` with the name and email form.
- [x] Accept page with Accept, Decline and Copy join link.
- [x] Lobby: the host admits each guest, and media goes only to admitted people.
- [x] Tests for expired, altered and swapped tokens.

**Done when:** the full flow works with two real inboxes, and nobody receives media before being admitted.

**Status:** built and tested with a local email server. Still to do: two real inboxes.

## Step 3: Usable package

- [x] `useCall()`, with `<CallRoom>` built on it.
- [x] Separate browser and server entries, so secrets cannot reach the browser bundle.
- [x] Settings, colours, logo and text options.
- [x] Optional `getUser`.

**Done when:** a fresh Next.js app can add calls in about 10 minutes, using the packed package.

**Status:** built. The packed package installs and builds in a new Next.js app. Nobody else has timed the setup yet.

## Step 4: Full call features

- [x] Three or more people.
- [x] Camera places, with one reserved for the host.
- [x] Automatic quality by group size and connection.
- [x] Screen sharing and chat.
- [x] Reconnect, and the 2-minute wait for the host.

**Done when:** a call survives switching from Wi-Fi to mobile data, and a sixth person can talk without a camera place.

**Status:** built. Automated tests cut the connection and it returns, and a sixth person can talk. Still to do: a real switch from Wi-Fi to mobile data.

## Step 5: Real-device tests

- [ ] Test 3, 4, 5 and about 10 people on laptops and phones.
- [x] Test Chrome and Firefox, automatically.
- [ ] Test Safari on a Mac or iPhone.
- [ ] Test a network that blocks direct calls, with TURN.
- [ ] Set the final quality values and camera limits.

**Done when:** the limits in the documentation come from measurements.

## Step 6: Spam protection and release

- [x] Trap field, optional Turnstile and email test command.
- [x] Setup guides: Gmail, own domain, TURN. See [docs/guide.md](docs/guide.md).
- [x] First security review. A second person should repeat it before release.
- [x] Choose the licence: MIT.
- [ ] Choose the final name, then publish to npm.

**Done when:** someone else can install it and make a call without help.

## Not in the first release

Calendar booking, recording, accounts, payments, AI, media server, and support for frameworks other than Next.js.
