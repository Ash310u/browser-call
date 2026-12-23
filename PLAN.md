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

- [ ] `server/tokens.ts`: sign and check accept and join tokens.
- [ ] `server/email.ts`: SMTP sending, plus request, invite and decline emails.
- [ ] `server/handler.ts`: `/request`, `/accept`, `/decline`, `/join`.
- [ ] `<CallButton>` with the name and email form.
- [ ] Accept page with Accept, Decline and Copy join link.
- [ ] Lobby: the host admits each guest, and media goes only to admitted people.
- [ ] Tests for expired, altered and swapped tokens.

**Done when:** the full flow works with two real inboxes, and nobody receives media before being admitted.

## Step 3: Usable package

- [ ] `useCall()`, with `<CallRoom>` built on it.
- [ ] Separate browser and server entries, so secrets cannot reach the browser bundle.
- [ ] Settings, colours, logo and text options.
- [ ] Optional `getUser`.

**Done when:** a fresh Next.js app can add calls in about 10 minutes, using the packed package.

## Step 4: Full call features

- [ ] Three or more people.
- [ ] Camera places, with one reserved for the host.
- [ ] Automatic quality by group size and connection.
- [ ] Screen sharing and chat.
- [ ] Reconnect, and the 2-minute wait for the host.

**Done when:** a call survives switching from Wi-Fi to mobile data, and a sixth person can talk without a camera place.

## Step 5: Real-device tests

- [ ] Test 3, 4, 5 and about 10 people on laptops and phones.
- [ ] Test Chrome, Firefox and Safari.
- [ ] Test a network that blocks direct calls, with TURN.
- [ ] Set the final quality values and camera limits.

**Done when:** the limits in the documentation come from measurements.

## Step 6: Spam protection and release

- [ ] Trap field, optional Turnstile and email test command.
- [ ] Setup guides: Gmail, own domain, TURN.
- [ ] Security review.
- [ ] Choose the final name and licence, then publish to npm.

**Done when:** someone else can install it and make a call without help.

## Not in the first release

Calendar booking, recording, accounts, payments, AI, media server, and support for frameworks other than Next.js.
