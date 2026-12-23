import { expect } from "@playwright/test";
import { admit, button, cutNetwork, hostCall, knock, link, mails, open, request, test, tile } from "./helpers";

test("a request reaches the owner by email, and a decline reaches the visitor", async ({ browser }) => {
  const { email, mail, acceptLink } = await request(browser, "Riya", "A new website");
  expect(mail).toMatchObject({ to: "owner@example.com", subject: "Riya wants to talk" });
  expect(mail.text).toContain("A new website");

  const host = await open(browser, acceptLink);
  await expect(host.getByRole("heading")).toHaveText("Riya wants to talk");
  await expect(host.getByText("A new website")).toBeVisible();
  // Opening the link alone must not answer, because email scanners open links.
  expect((await mails()).some((item) => item.to === email)).toBe(false);

  await button(host, "Decline").click();
  await expect(host.getByRole("heading")).toHaveText("Request declined");
  expect((await mails()).findLast((item) => item.to === email)!.text).toContain("isn't possible");
});

test("nobody gets in, or receives anything, before being admitted", async ({ browser }) => {
  const { host, visitor, joinLink } = await hostCall(browser);
  await knock(visitor, joinLink, "Riya");
  await expect(visitor.getByText("The host has been told you're here.")).toBeVisible({ timeout: 45_000 });
  await visitor.waitForTimeout(3000);
  const received = await visitor.evaluate(() =>
    (window as any).connections.flatMap((item: RTCPeerConnection) =>
      item.getReceivers().map((receiver) => receiver.track.kind)));
  expect(received).toEqual([]);

  await host.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(visitor.getByRole("heading")).toHaveText("The host didn't let you in");
  await expect(host.locator("[data-person]")).toHaveCount(1);
});

test("a broken link is explained", async ({ browser }) => {
  const { acceptLink } = await request(browser, "Riya");
  const page = await open(browser, `${acceptLink.slice(0, -4)}AAAA`);
  await button(page, "Accept and open call").click();
  await expect(page.locator(".bc-problem")).toHaveText(/isn't valid/);

  await page.goto("/");
  await page.goto("/call");
  await expect(page.getByRole("heading")).toHaveText("This link is incomplete");
});

test("the host can reload and return to the same call", async ({ browser }) => {
  const { host, visitor, email, joinLink } = await hostCall(browser);
  await knock(visitor, joinLink, "Riya");
  await admit(host, "Riya");
  await expect(tile(visitor, "Host")).toBeVisible({ timeout: 45_000 });
  await host.reload();
  await expect(visitor.getByText(/The host lost their connection/)).toBeVisible();
  await button(host, "Return to the call").click();
  await expect(tile(host, "Riya").locator("video")).toBeVisible({ timeout: 45_000 });
  await expect(visitor.getByText(/The host lost their connection/)).toBeHidden();
  // No second invite was sent.
  expect((await mails()).filter((item) => item.to === email)).toHaveLength(1);

  // A guest who reloads doesn't have to be admitted again.
  await visitor.reload();
  await button(visitor, "Join call").click();
  await expect(tile(visitor, "Host")).toBeVisible({ timeout: 45_000 });
});

test("a guest keeps their camera when the host disappears before answering", async ({ browser }) => {
  const { host, visitor, joinLink } = await hostCall(browser);
  await knock(visitor, joinLink, "Riya");
  await admit(host, "Riya");
  // Cut the connection the moment the host shows up, while the guest is asking.
  await tile(visitor, "Host").waitFor({ timeout: 45_000 });
  await cutNetwork(host);
  await expect(tile(host, "Riya").locator("video")).toBeVisible({ timeout: 60_000 });
});
