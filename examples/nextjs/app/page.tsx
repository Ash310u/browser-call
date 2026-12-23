"use client";

import { createRoomLink } from "browsercall";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  return (
    <main className="center">
      <h1>Browser call</h1>
      <p>Start a call, then send the link to the other person.</p>
      <button className="primary" onClick={() => router.push(createRoomLink("/call"))}>
        Start a call
      </button>
    </main>
  );
}
