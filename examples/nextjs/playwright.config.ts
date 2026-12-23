import { defineConfig } from "@playwright/test";

const APP = 3210;
const RELAY = 3211;

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: `http://localhost:${APP}`,
    permissions: ["camera", "microphone"],
    launchOptions: {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
  },
  webServer: [
    { command: "node e2e/relay.ts", env: { PORT: String(RELAY) }, port: RELAY },
    {
      command: `next build && next start -p ${APP}`,
      // PUBLIC_RELAYS=1 tests against the real public relays instead.
      env: {
        NEXT_PUBLIC_RELAY_URLS: process.env.PUBLIC_RELAYS ? "" : `ws://localhost:${RELAY}`,
      },
      port: APP,
      timeout: 120_000,
    },
  ],
});
