import { chromium, expect, type Page } from "@playwright/test";
import {
  admit, button, connect, cutNetwork, expectPlaying, hostCall, knock, loudness, open, test, tile, videoSize,
} from "./helpers";

test("two people see and hear each other", async ({ browser }) => {
  const { host, guest } = await connect(browser);
  await expectPlaying(tile(host, "Riya"));
  await expectPlaying(tile(guest, "Host"));
  await expect.poll(() => loudness(tile(guest, "Host"))).toBeGreaterThan(0.01);
  await expect.poll(() => videoSize(tile(guest, "Host")), { timeout: 60_000 }).toBe(720);

  await button(host, "Mute").click();
  await expect(tile(guest, "Host")).toContainText("Muted");
  await expect.poll(() => loudness(tile(guest, "Host"))).toBeLessThan(0.001);
  await button(host, "Unmute").click();
  await expect.poll(() => loudness(tile(guest, "Host"))).toBeGreaterThan(0.01);

  await button(host, "Turn camera off").click();
  await expect(tile(guest, "Host").locator("video")).toHaveCount(0);
  await button(host, "Turn camera on").click();
  await expectPlaying(tile(guest, "Host"));
});

test("chat and screen sharing", async ({ browser }) => {
  const { host, guest } = await connect(browser);
  await button(guest, "Chat").click();
  await guest.getByLabel("Message").fill("Hello <b>there</b>");
  await button(guest, "Send").click();
  await button(host, "Chat (1)").click();
  await expect(host.getByRole("log")).toContainText("Hello <b>there</b>");

  await button(host, "Share screen").click();
  await expectPlaying(guest.locator(".bc-screen"));
  await expect(guest.getByText("Host's screen")).toBeVisible();
  // Only one person can share at a time.
  await button(guest, "Share screen").click();
  await expect(guest.locator(".bc-problem")).toContainText("Someone else is already sharing");
  await button(host, "Stop sharing").click();
  await expect(guest.locator(".bc-screen")).toHaveCount(0);
  await button(guest, "Share screen").click();
  await expectPlaying(host.locator(".bc-screen"));
});

test("the call comes back after the connection is lost", async ({ browser }) => {
  const { host, guest } = await connect(browser);
  await expectPlaying(tile(host, "Riya"));
  await cutNetwork(guest);
  await expect(tile(host, "Riya")).toContainText("Reconnecting");
  await expect(tile(host, "Riya")).not.toContainText("Reconnecting", { timeout: 60_000 });
  await expectPlaying(tile(host, "Riya"));
  await expectPlaying(tile(guest, "Host"));
  await expect.poll(() => loudness(tile(host, "Riya"))).toBeGreaterThan(0.01);
});

test("leaving, removing and ending", async ({ browser }) => {
  const { host, guest, joinLink } = await connect(browser);
  await button(guest, "Leave").click();
  await expect(guest.getByRole("heading")).toHaveText("You left the call");
  await expect(tile(host, "Riya")).toHaveCount(0, { timeout: 3000 });

  const second = await open(browser, joinLink);
  await knock(second, joinLink, "Sam");
  await admit(host, "Sam");
  await expect(tile(second, "Host")).toBeVisible({ timeout: 45_000 });
  await tile(host, "Sam").hover();
  await host.getByRole("button", { name: "Remove: Sam" }).click();
  await expect(second.getByRole("heading")).toHaveText("The host removed you from the call");

  const third = await open(browser, joinLink);
  await knock(third, joinLink, "Lee");
  await admit(host, "Lee");
  await expect(tile(third, "Host")).toBeVisible({ timeout: 45_000 });
  await button(host, "End call").click();
  await expect(third.getByRole("heading")).toHaveText("The host ended the call");
});

test("the call closes if the host doesn't come back", async ({ browser }) => {
  const { host, guest } = await connect(browser);
  await host.close();
  await expect(guest.getByText(/The host lost their connection/)).toBeVisible();
  await expect(guest.getByRole("heading")).toHaveText(/didn't come back/, { timeout: 45_000 });
});

test("a sixth person can talk without a camera place", async ({ browser }) => {
  test.setTimeout(300_000);
  const { host, visitor, joinLink } = await hostCall(browser, "P1");
  const guests: Page[] = [visitor];
  for (let number = 1; number <= 5; number++) {
    const guest = guests[number - 1] ?? (await open(browser, joinLink));
    guests[number - 1] = guest;
    await knock(guest, joinLink, `P${number}`);
    await admit(host, `P${number}`);
    await expect(tile(host, `P${number}`)).toBeVisible({ timeout: 60_000 });
    if (number < 5) await expect(tile(host, `P${number}`).locator("video")).toBeVisible({ timeout: 60_000 });
  }
  const sixth = guests[4]!;
  await expect(sixth.locator(".bc-problem")).toContainText("Camera places are full");
  await expect(host.locator("[data-person] video")).toHaveCount(5);
  await expect(sixth.locator("[data-person] video")).toHaveCount(5, { timeout: 60_000 });
  await expect.poll(() => loudness(tile(host, "P5"))).toBeGreaterThan(0.01);
  // Guests are connected to each other, not only to the host.
  await expect.poll(() => loudness(tile(visitor, "P5")), { timeout: 30_000 }).toBeGreaterThan(0.01);
  await host.getByText("Connection details").click();
  await expect(host.locator('[data-details="P2"]')).toContainText("(low)");

  // The host can hand a camera place to someone else.
  await tile(host, "P2").hover();
  await host.getByRole("button", { name: "Turn off camera: P2" }).click();
  await expect(guests[1]!.locator(".bc-problem")).toContainText("Your camera was turned off");
  await button(sixth, "Turn camera on").click();
  await expect(tile(host, "P5").locator("video")).toBeVisible();
});

test("a camera in use elsewhere is explained, and the call still has sound", async ({ browser }) => {
  const { host, visitor, joinLink } = await hostCall(browser);
  await visitor.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) =>
      constraints?.video
        ? Promise.reject(new DOMException("busy", "NotReadableError"))
        : original(constraints);
  });
  await knock(visitor, joinLink, "Riya");
  await expect(visitor.locator(".bc-problem")).toHaveText(/in use by another app/);
  await admit(host, "Riya");
  await expect.poll(() => loudness(tile(host, "Riya")), { timeout: 45_000 }).toBeGreaterThan(0.01);
});

test("someone without a microphone can still be seen", async ({ browser }) => {
  const { host, visitor, joinLink } = await hostCall(browser);
  await visitor.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) =>
      constraints?.audio
        ? Promise.reject(new DOMException("none", "NotFoundError"))
        : original(constraints);
  });
  await knock(visitor, joinLink, "Riya");
  await expect(visitor.locator(".bc-problem")).toHaveText(/No microphone was found/);
  await admit(host, "Riya");
  await expect(tile(host, "Riya").locator("video")).toBeVisible({ timeout: 45_000 });
});

test("a VPN that blocks direct calls is explained", async ({ browser }) => {
  // The setting VPN extensions use to stop WebRTC going around the VPN.
  const vpnBrowser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
  });
  const { host, joinLink } = await hostCall(browser);
  const guest = await vpnBrowser.newPage();
  await knock(guest, joinLink, "Riya");
  await expect(host.locator(".bc-problem")).toContainText("VPN", { timeout: 60_000 });
  await vpnBrowser.close();
});
