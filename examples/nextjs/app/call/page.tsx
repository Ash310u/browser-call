"use client";

import { createCall, parseRoomLink, type Call } from "browsercall";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CallScreen } from "./call-screen";

const list = (value?: string) => value?.split(",").filter(Boolean) ?? [];
const turnUrls = list(process.env.NEXT_PUBLIC_TURN_URLS);

export default function CallPage() {
  const [call, setCall] = useState<Call | null>(null);
  const [broken, setBroken] = useState(false);

  // Closing or leaving the page must release the camera and tell the others.
  useEffect(() => {
    if (!call) return;
    const leave = () => void call.leave();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [call]);

  function join() {
    const key = parseRoomLink(window.location.hash);
    if (!key) return setBroken(true);
    setCall(
      createCall({
        ...key,
        relayUrls: list(process.env.NEXT_PUBLIC_RELAY_URLS),
        turn: turnUrls.length
          ? [
              {
                urls: turnUrls,
                username: process.env.NEXT_PUBLIC_TURN_USERNAME,
                credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
              },
            ]
          : undefined,
      }),
    );
  }

  if (call) return <CallScreen call={call} onRejoin={join} />;

  return (
    <main className="center">
      <h1>{broken ? "This link is incomplete" : "Ready to join?"}</h1>
      {broken ? (
        <>
          <p>Ask for the link again, or start a new call.</p>
          <Link href="/">Start a new call</Link>
        </>
      ) : (
        <>
          <p>Your browser will ask to use your camera and microphone.</p>
          <button className="primary" onClick={join}>
            Join call
          </button>
        </>
      )}
    </main>
  );
}
