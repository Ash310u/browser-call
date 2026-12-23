import { expect, test as base, type Browser, type BrowserContext, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { MAILBOX } from "../playwright.config";

export type Mail = { to: string; subject: string; text: string };
export const mails = async (): Promise<Mail[]> => (await fetch(`http://localhost:${MAILBOX}`)).json();

export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const tile = (page: Page, name: string) => page.locator(`[data-person="${name}"]`);

const contexts: BrowserContext[] = [];

/** Closes every page after each test. Leftover calls would slow the next ones. */
export const test = base.extend<{ cleanUp: void }>({
  cleanUp: [
    async ({}, use) => {
      await use();
      await Promise.all(contexts.splice(0).map((context) => context.close()));
    },
    { auto: true },
  ],
});

export async function open(
  browser: Browser,
  url: string,
  options?: BrowserContextOptions,
): Promise<Page> {
  const context = await browser.newContext(options);
  contexts.push(context);
  const page = await context.newPage();
  // Remembers every connection, so a test can cut them like a lost network.
  await page.addInitScript(() => {
    const all: RTCPeerConnection[] = ((window as any).connections = []);
    const Original = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Original {
      constructor(config?: RTCConfiguration) {
        super(config);
        all.push(this);
      }
    };
  });
  await page.goto(url);
  return page;
}

let visitors = 0;

/** Sends the form and returns the visitor's page, address and the Accept link. */
export async function request(browser: Browser, name: string, reason = "") {
  const email = `visitor${++visitors}-${Date.now()}@example.com`;
  const page = await open(browser, "/");
  await button(page, "Request a call").click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Your email").fill(email);
  await page.getByLabel(/What is it about/).fill(reason);
  await button(page, "Send request").click();
  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  const mail = (await mails()).findLast((item) => item.text.includes(email))!;
  return { page, email, mail, acceptLink: link(mail) };
}

export const link = (mail: Mail) => /http\S+#\S+/.exec(mail.text)![0];

/** A visitor asks, the host accepts, and the host waits in the open call. */
export async function hostCall(browser: Browser, guest = "Riya") {
  const { page: visitor, email, acceptLink } = await request(browser, guest);
  const host = await open(browser, acceptLink);
  await button(host, "Accept and open call").click();
  await expect(host.getByText(`We emailed ${guest} a link.`)).toBeVisible();
  const invite = (await mails()).findLast((item) => item.to === email)!;
  return { host, visitor, email, joinLink: link(invite) };
}

export async function knock(page: Page, joinLink: string, name: string) {
  await page.goto(joinLink);
  await page.getByLabel("Your name").fill(name);
  await button(page, "Join call").click();
}

export async function admit(host: Page, name: string) {
  const row = host.getByRole("listitem").filter({ hasText: `${name} wants to join` });
  await row.getByRole("button", { name: "Admit" }).click({ timeout: 45_000 });
}

/** Two people in a call. */
export async function connect(browser: Browser, name = "Riya") {
  const call = await hostCall(browser, name);
  await knock(call.visitor, call.joinLink, name);
  await admit(call.host, name);
  await expect(tile(call.host, name)).toBeVisible({ timeout: 45_000 });
  await expect(tile(call.visitor, "Host")).toBeVisible({ timeout: 45_000 });
  return { ...call, guest: call.visitor };
}

/** True when the video is really moving. */
export const playing = (target: Locator) =>
  target.locator("video").evaluate(
    async (video: HTMLVideoElement) => {
      const before = video.currentTime;
      await new Promise((resolve) => setTimeout(resolve, 500));
      return video.videoWidth > 0 && video.currentTime > before;
    },
    undefined,
    { timeout: 1000 },
  ).catch(() => false);

export const expectPlaying = (target: Locator, timeout = 20_000) =>
  expect.poll(() => playing(target), { timeout }).toBe(true);

/** Loudest sound heard from someone over about 1.5 seconds. */
export const loudness = (target: Locator) =>
  target.locator("audio").evaluate(async (audio: HTMLAudioElement) => {
    const context = new AudioContext();
    await context.resume();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(audio.srcObject as MediaStream).connect(analyser);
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

export const videoSize = (target: Locator) =>
  target.locator("video").evaluate((video: HTMLVideoElement) => video.videoHeight);

/** Cuts every connection without saying goodbye. */
export const cutNetwork = (page: Page) =>
  page.evaluate(() => (window as any).connections.forEach((item: RTCPeerConnection) => item.close()));
