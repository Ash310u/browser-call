import { existsSync } from "node:fs";
import { expect, firefox } from "@playwright/test";
import { admit, button, cutNetwork, expectPlaying, hostCall, knock, open, test, tile, videoSize } from "./helpers";

test("Chrome and Firefox can call each other", async ({ browser }) => {
  test.skip(!existsSync(firefox.executablePath()), "Firefox is not installed for Playwright");
  const other = await firefox.launch({
    firefoxUserPrefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true },
  });
  try {
    const { host, joinLink } = await hostCall(browser);
    const guest = await open(other, joinLink, { permissions: [] });
    await knock(guest, joinLink, "Riya");
    await admit(host, "Riya");
    await expectPlaying(tile(host, "Riya"), 45_000);
    await expectPlaying(tile(guest, "Host"), 45_000);
    // Firefox must accept the per-person quality limits too: a shared screen lowers them.
    await button(host, "Share screen").click();
    await expectPlaying(guest.locator(".bc-screen"));
    await host.getByText("Connection details").click();
    await expect(host.locator('[data-details="Riya"]')).toContainText("(minimal)");
    await expect.poll(() => videoSize(tile(host, "Riya")), { timeout: 30_000 }).toBeLessThanOrEqual(360);
    await cutNetwork(guest);
    await expect(tile(host, "Riya")).toContainText("Reconnecting");
    await expect(tile(host, "Riya")).not.toContainText("Reconnecting", { timeout: 60_000 });
    await expectPlaying(tile(host, "Riya"));
  } finally {
    await other.close();
  }
});
