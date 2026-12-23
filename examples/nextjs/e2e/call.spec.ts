import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

async function open(browser: Browser, url: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(url);
  return page;
}

async function startCall(browser: Browser) {
  const host = await open(browser, "/");
  await host.getByRole("button", { name: "Start a call" }).click();
  await host.getByRole("button", { name: "Join call" }).click();
  await expect(host.getByRole("status")).toHaveText(/Waiting/);
  const guest = await open(browser, host.url());
  await guest.getByRole("button", { name: "Join call" }).click();
  for (const page of [host, guest]) {
    await expect(page.getByRole("status")).toHaveText("Connected", { timeout: 45_000 });
  }
  return { host, guest };
}

/** True when the other person's video is really moving. */
const playing = (page: Page) =>
  page.evaluate(async () => {
    const video = document.querySelector<HTMLVideoElement>('[data-testid="person"] video');
    const before = video?.currentTime ?? 0;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return !!video?.videoWidth && video.currentTime > before;
  });

/** Loudest sound heard from the other person over about 1.5 seconds. */
const loudness = (page: Page) =>
  page.evaluate(async () => {
    const audio = document.querySelector<HTMLAudioElement>('[data-testid="person"] audio');
    const context = new AudioContext();
    await context.resume();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(audio!.srcObject as MediaStream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let peak = 0;
    for (let i = 0; i < 75; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      analyser.getFloatTimeDomainData(samples);
      peak = Math.max(peak, ...samples.map(Math.abs));
    }
    await context.close();
    return peak;
  });

const receiving = async (page: Page) => {
  const text = await page.getByTestId("receiving").innerText();
  const [width = 0, height = 0, fps = 0, kbps = 0] = (text.match(/\d+/g) ?? []).map(Number);
  return { width, height, fps, kbps };
};

test("two people see and hear each other", async ({ browser }) => {
  const { host, guest } = await startCall(browser);
  for (const page of [host, guest]) {
    await expect.poll(() => playing(page), { timeout: 20_000 }).toBe(true);
    await expect(page.getByTestId("route")).toHaveText("direct");
    await expect(page.getByTestId("audio-loss")).toHaveText(/%/);
  }
  await expect.poll(() => loudness(guest)).toBeGreaterThan(0.01);

  await host.getByRole("button", { name: "Mute" }).click();
  await expect.poll(() => loudness(guest)).toBeLessThan(0.001);
  await host.getByRole("button", { name: "Unmute" }).click();
  await expect.poll(() => loudness(guest)).toBeGreaterThan(0.01);
});

test("changing the quality changes what the other person receives", async ({ browser }) => {
  const { host, guest } = await startCall(browser);
  await expect.poll(async () => (await receiving(guest)).height, { timeout: 45_000 }).toBe(720);

  await host.getByRole("combobox").selectOption("minimal");
  await expect.poll(async () => (await receiving(guest)).height, { timeout: 20_000 }).toBe(360);
  await expect.poll(async () => (await receiving(guest)).fps).toBeLessThanOrEqual(16);
  await expect.poll(async () => (await receiving(guest)).kbps).toBeLessThan(400);
  // Only the host's outgoing video changed.
  expect((await receiving(host)).height).toBe(720);

  // The limit must survive the camera being switched off and on.
  await host.getByRole("button", { name: "Turn camera off" }).click();
  await expect(guest.getByText("Camera is off", { exact: true })).toBeVisible();
  await host.getByRole("button", { name: "Turn camera on" }).click();
  await expect.poll(() => playing(guest), { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => (await receiving(guest)).height, { timeout: 20_000 }).toBe(360);
});

test("leaving updates the other person, and rejoining works", async ({ browser }) => {
  const { host, guest } = await startCall(browser);
  await guest.getByRole("button", { name: "Leave" }).click();
  await expect(guest.getByRole("heading")).toHaveText("You left the call");
  await expect(host.getByRole("status")).toHaveText(/Waiting/, { timeout: 20_000 });

  await guest.getByRole("button", { name: "Join again" }).click();
  await expect(host.getByRole("status")).toHaveText("Connected", { timeout: 45_000 });
  await expect.poll(() => playing(host), { timeout: 20_000 }).toBe(true);
});

test("an incomplete link is explained", async ({ page }) => {
  await page.goto("/call#broken");
  await page.getByRole("button", { name: "Join call" }).click();
  await expect(page.getByRole("heading")).toHaveText("This link is incomplete");
});

test("a camera in use elsewhere is explained, and the call still has sound", async ({ browser }) => {
  const host = await open(browser, "/");
  await host.getByRole("button", { name: "Start a call" }).click();
  await host.getByRole("button", { name: "Join call" }).click();
  const guest = await open(browser, host.url());
  await guest.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) =>
      constraints?.video
        ? Promise.reject(new DOMException("busy", "NotReadableError"))
        : original(constraints);
  });
  await guest.getByRole("button", { name: "Join call" }).click();
  await expect(guest.getByRole("status")).toHaveText("Connected", { timeout: 45_000 });
  await expect(guest.locator(".problem")).toHaveText(/in use by another app/);
  await expect.poll(() => loudness(host)).toBeGreaterThan(0.01);
});

test("a VPN that blocks direct calls is explained", async ({ browser, baseURL }) => {
  // The setting VPN extensions use to stop WebRTC going around the VPN.
  const vpnBrowser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
  });
  const host = await open(browser, "/");
  await host.getByRole("button", { name: "Start a call" }).click();
  await host.getByRole("button", { name: "Join call" }).click();
  await expect(host.getByRole("status")).toHaveText(/Waiting/);
  const guest = await vpnBrowser.newPage({ baseURL });
  await guest.goto(host.url());
  await guest.getByRole("button", { name: "Join call" }).click();
  await expect(host.locator(".problem")).toHaveText(/VPN/, { timeout: 60_000 });
  await expect(host.getByRole("status")).toHaveText(/Waiting/);
  await vpnBrowser.close();
});
