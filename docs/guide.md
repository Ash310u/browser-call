# Setup guide

You need a Next.js app and an email account.

## 1. Install

```bash
npm install browsercall
```

## 2. Settings

Put these in `.env.local`, and in your hosting company's environment settings. Never commit them.

```bash
CALL_SECRET=       # make one with: npx browsercall secret
SMTP_USER=you@gmail.com
SMTP_PASS=         # an app password, see "Gmail" below
```

Check the email settings:

```bash
npx browsercall test-email
```

## 3. Backend

`app/api/call/[action]/route.ts`

```ts
import { createCallHandler, smtp } from "browsercall/server";

export const { POST } = createCallHandler({
  adminEmail: process.env.SMTP_USER!, // who receives requests
  callPage: "https://example.com/call",
  secret: process.env.CALL_SECRET!,
  email: smtp({ user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! }),
  hostName: "Asha",
});
```

It needs the normal Node.js runtime, not the edge runtime. While developing, `email: consoleEmail()` prints emails in the terminal instead.

## 4. Pages

```tsx
// Any page
import { CallButton } from "browsercall/react";
import "browsercall/styles.css";

<CallButton />
```

```tsx
// app/call/page.tsx, the address in `callPage`
import { CallRoom } from "browsercall/react";
import "browsercall/styles.css";

export default function CallPage() {
  return <CallRoom />;
}
```

The call page must use HTTPS. Browsers block the camera and microphone without it, except on `localhost`.

## Email

### Gmail

1. Turn on [2-Step Verification](https://myaccount.google.com/security).
2. Create an [app password](https://myaccount.google.com/apppasswords).
3. Use it as `SMTP_PASS`. Your normal password will not work.

No DNS setup is needed.

### Other accounts and your own domain

```ts
smtp({ host: "smtp.example.com", port: 465, user, pass, from: "calls@example.com" })
```

`from` must belong to the account you log in with. For your own domain, your email provider gives you three DNS records. Add them where you bought the domain, or emails may land in spam:

- **SPF** lists who may send for your domain.
- **DKIM** signs each email.
- **DMARC** says what to do with fakes.

## Options

### `createCallHandler`

| Option | Default | Meaning |
|---|---|---|
| `hostName` | `"Host"` | The name guests see for you |
| `siteName` | Domain of `callPage` | Used in emails |
| `maxCameras` | `5` | Cameras on at once, including yours. Large rooms get fewer |
| `maxParticipants` | `null` | People in a call, including you. `null` is no limit |
| `chat`, `screenShare` | `true` | Turn features off |
| `hostGraceSeconds` | `120` | How long a call stays open if you disconnect |
| `acceptLinkHours` | `24` | How long the Accept link works |
| `joinLinkMinutes` | `30` | How long a join link works |
| `getUser` | none | Uses your own login, see below |
| `allowRequest` | none | Your own check, such as a rate limit |
| `turnstile` | none | Bot check, see below |
| `iceServers` | none | Relay servers, see below |
| `relayUrls` | Public relays | Your own Nostr relays for introducing browsers |
| `emails` | Built-in text | Your own `request`, `invite` and `decline` emails |
| `onEvent` | none | Runs after a request, accept or decline |

If your own email templates return `html`, escape the visitor's name and reason, because visitors choose them.

### Your own login

```ts
getUser: async (request) => {
  const user = await getLoggedInUser(request);
  return user ? { name: user.name, email: user.email } : null; // null refuses
},
```

Then use `<CallButton askDetails={false} />`, so visitors only write a reason.

### Look and words

```css
:root {
  --call-primary: #0a7d4f;
  --call-radius: 14px;
  --call-font: "Inter", sans-serif;
}
```

Also available: `--call-primary-text`, `--call-danger`, `--call-text`, `--call-background`, `--call-surface`, `--call-border`.

```tsx
<CallRoom logo={<img src="/logo.svg" alt="Asha Design" />} text={{ join: "Start", leave: "Hang up" }} />
```

`defaultText` from `browsercall/react` lists every word you can replace.

### Your own call page

`useCall()` gives you the same data and actions that `<CallRoom />` uses.

```tsx
"use client";
import { useCall } from "browsercall/react";

export default function CallPage() {
  const call = useCall();
  if (call.phase === "ready") return <button onClick={() => call.join("Riya")}>Join</button>;
  if (call.phase === "call") return <button onClick={call.toggleMic}>{call.micOn ? "Mute" : "Unmute"}</button>;
  return <p>{call.phase}</p>;
}
```

Handle every `phase`: `loading`, `no-link`, `request`, `declined`, `ready`, `lobby`, `refused`, `call` and `ended`. Play each person's `mic`, `camera` and `screen` streams yourself.

## Networks and VPNs that block calls

Some networks and VPNs block direct connections. A TURN relay carries those calls instead. With Cloudflare, create a TURN key in the dashboard under Realtime, then:

```ts
import { cloudflareTurn } from "browsercall/server";

iceServers: cloudflareTurn({
  keyId: process.env.TURN_KEY_ID!,
  apiToken: process.env.TURN_KEY_API_TOKEN!,
}),
```

This has not been tested with a real Cloudflare account yet.

## Spam

A hidden field already stops simple bots. For more, create a [Turnstile](https://developers.cloudflare.com/turnstile/) widget, then set both keys:

```ts
turnstile: { secretKey: process.env.TURNSTILE_SECRET_KEY! },
```

```tsx
<CallButton turnstileSiteKey="your-site-key" />
```

There is no built-in rate limit, because that needs storage. Use `allowRequest` if you need one.
