import type { TurnServer } from "../types";

/** Temporary Cloudflare TURN logins, valid for 24 hours. */
export function cloudflareTurn(options: { keyId: string; apiToken: string }) {
  return async (): Promise<TurnServer[]> => {
    const response = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(options.keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: 86_400 }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) throw new Error(`Cloudflare TURN answered ${response.status}`);
    return ((await response.json()) as { iceServers: TurnServer[] }).iceServers;
  };
}
