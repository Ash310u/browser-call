"use client";

import { QUALITY, type Call, type Person, type QualityName, type VideoStats } from "browsercall";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export function CallScreen({ call, onRejoin }: { call: Call; onRejoin: () => void }) {
  const state = useSyncExternalStore(call.subscribe, call.getState, call.getState);

  if (state.status === "ended") {
    return (
      <main className="center">
        <h1>You left the call</h1>
        <button className="primary" onClick={onRejoin}>
          Join again
        </button>
      </main>
    );
  }

  return (
    <main className="call">
      <p role="status" className="status" data-status={state.status}>
        {state.status === "starting" && "Opening your camera and microphone…"}
        {state.status === "waiting" && "Waiting for the other person to join"}
        {state.status === "connected" && "Connected"}
      </p>
      {state.problem && (
        <p role="alert" className="problem">
          {state.problem}
        </p>
      )}

      <section className="tiles">
        <div className="tile" data-testid="me">
          {state.camera ? <Video stream={state.camera} mirrored /> : <p>Your camera is off</p>}
          <span className="name">You</span>
        </div>
        {state.people.map((person) => (
          <div className="tile" data-testid="person" key={person.id}>
            {person.camera ? <Video stream={person.camera} /> : <p>Camera is off</p>}
            {person.mic && <Sound stream={person.mic} />}
            <span className="name">Guest</span>
          </div>
        ))}
      </section>

      <nav className="controls" aria-label="Call controls">
        <button onClick={call.toggleMic} disabled={!state.hasMic} aria-pressed={!state.micOn}>
          {state.micOn ? "Mute" : "Unmute"}
        </button>
        <button
          onClick={call.toggleCamera}
          disabled={state.status === "starting"}
          aria-pressed={!state.camera}
        >
          {state.camera ? "Turn camera off" : "Turn camera on"}
        </button>
        <CopyLink />
        <button className="danger" onClick={call.leave}>
          Leave
        </button>
      </nav>

      {state.people.map((person) => (
        <Details call={call} person={person} key={person.id} />
      ))}
    </main>
  );
}

function Video({ stream, mirrored }: { stream: MediaStream; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  // Sound plays separately, so the video itself is always muted.
  return <video ref={ref} className={mirrored ? "mirrored" : ""} autoPlay playsInline muted />;
}

function Sound({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

function CopyLink() {
  const [label, setLabel] = useState("Copy link");
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setLabel("Link copied");
        } catch {
          setLabel("Copy it from the address bar");
        }
      }}
    >
      {label}
    </button>
  );
}

const describe = (video: VideoStats | null | undefined) =>
  video
    ? `${video.width}×${video.height}, ${video.framesPerSecond} fps, ${video.kilobitsPerSecond} kbps`
    : "No video";

function Details({ call, person }: { call: Call; person: Person }) {
  const { stats } = person;
  return (
    <details className="details" open>
      <summary>Connection details</summary>
      <dl>
        <dt>Route</dt>
        <dd data-testid="route">{stats?.route ?? "Measuring…"}</dd>
        <dt>Sending</dt>
        <dd data-testid="sending">{describe(stats?.sending)}</dd>
        <dt>Receiving</dt>
        <dd data-testid="receiving">{describe(stats?.receiving)}</dd>
        <dt>Lost audio</dt>
        <dd data-testid="audio-loss">
          {stats?.audioLossPercent == null ? "Measuring…" : `${stats.audioLossPercent}%`}
        </dd>
        <dt>Round trip</dt>
        <dd>{stats?.roundTripMs == null ? "Measuring…" : `${stats.roundTripMs} ms`}</dd>
      </dl>
      <label>
        Quality you send{" "}
        <select
          value={person.quality}
          onChange={(event) => call.setQuality(person.id, event.target.value as QualityName)}
        >
          {Object.entries(QUALITY).map(([name, limit]) => (
            <option key={name} value={name}>
              {name} ({limit.size}p, {limit.framesPerSecond} fps, {limit.bitsPerSecond / 1000} kbps)
            </option>
          ))}
        </select>
      </label>
    </details>
  );
}
