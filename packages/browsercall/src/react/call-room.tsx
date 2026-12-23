import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Person } from "../core/call";
import { canShareScreen } from "../core/media";
import type { VideoStats } from "../core/stats";
import { defaultText, fill, type CallText } from "./text";
import { useCall, type UseCall } from "./use-call";

export type CallRoomProps = {
  endpoint?: string;
  /** Shown above the call. */
  logo?: ReactNode;
  text?: Partial<CallText>;
  className?: string;
};

/** The whole call page: accepting, joining, waiting and talking. */
export function CallRoom({ endpoint, logo, text: custom, className = "" }: CallRoomProps) {
  const call = useCall({ endpoint });
  const text = { ...defaultText, ...custom };
  return (
    <main className={`bc-root ${className}`}>
      {logo && <div className="bc-logo">{logo}</div>}
      {call.phase === "call" ? (
        <InCall call={call} text={text} />
      ) : (
        <div className="bc-card">
          <BeforeOrAfter call={call} text={text} />
          {call.error && (
            <p className="bc-problem" role="alert">
              {text[call.error]}
            </p>
          )}
        </div>
      )}
    </main>
  );
}

type Props = { call: UseCall; text: CallText };

function BeforeOrAfter({ call, text }: Props) {
  const guest = call.request?.name ?? "";
  switch (call.phase) {
    case "loading":
    case "call":
      return null;
    case "no-link":
      return <Message title={text.noLink}>{text.noLinkDetails}</Message>;
    case "declined":
      return <Message title={text.declined}>{fill(text.declinedDetails, guest)}</Message>;
    case "refused":
      return <Message title={text.refused} />;
    case "request":
      return (
        <>
          <h1>{fill(text.wantsToTalk, guest)}</h1>
          <p>{call.request?.email}</p>
          {call.request?.reason && <blockquote>{call.request.reason}</blockquote>}
          <p>{call.accepted ? text.acceptedDetails : fill(text.acceptDetails, guest)}</p>
          <div className="bc-row">
            <button className="bc-button bc-primary" disabled={call.busy} onClick={call.accept}>
              {call.busy ? text.opening : call.accepted ? text.returnToCall : text.accept}
            </button>
            {!call.accepted && (
              <button className="bc-button" disabled={call.busy} onClick={call.decline}>
                {text.decline}
              </button>
            )}
          </div>
        </>
      );
    case "ready":
      return <JoinForm call={call} text={text} />;
    case "lobby":
      return (
        <>
          <div role="status">
            <h1>{text.lobbyTitle}</h1>
            <p>{call.hostPresent ? text.lobbyHostHere : text.lobbyHostAway}</p>
          </div>
          {call.camera && (
            <div className="bc-tile">
              <Video stream={call.camera} mirrored />
            </div>
          )}
          {call.problem && (
            <p className="bc-problem" role="alert">
              {text[call.problem]}
            </p>
          )}
          <button className="bc-button" onClick={call.leave}>
            {text.leave}
          </button>
        </>
      );
    case "ended": {
      const title = {
        left: call.isHost ? text.endedByYou : text.left,
        "ended-by-host": text.endedByHost,
        "host-gone": text.hostGone,
        removed: text.removed,
      }[call.endReason ?? "left"];
      return <Message title={title} />;
    }
  }
}

function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}

function JoinForm({ call, text }: Props) {
  const [name, setName] = useState(call.name);
  function submit(event: FormEvent) {
    event.preventDefault();
    void call.join(name);
  }
  return (
    <form className="bc-form" onSubmit={submit}>
      <h1>{text.joinTitle}</h1>
      <p>{text.joinDetails}</p>
      <label>
        {text.yourName}
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="name"
          required
          maxLength={80}
        />
      </label>
      <button className="bc-button bc-primary" disabled={call.busy || !name.trim()}>
        {call.busy ? text.opening : text.join}
      </button>
    </form>
  );
}

function InCall({ call, text }: Props) {
  const [chatOpen, setChatOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const unread = call.messages.filter((message) => !message.mine && message.id > seen).length;
  const sharer = call.people.find((person) => person.screen);
  const guest = call.request?.name ?? "";

  const lastMessage = call.messages.at(-1)?.id ?? 0;
  useEffect(() => {
    if (chatOpen) setSeen(lastMessage);
  }, [chatOpen, lastMessage]);

  let status = "";
  if (call.hostAway) status = text.hostAway;
  else if (!call.people.length) status = call.isHost ? text.waitingForOthers : text.connecting;

  return (
    <div className="bc-call">
      {call.waiting.length > 0 && (
        <ul className="bc-waiting" aria-live="polite">
          {call.waiting.map((person) => (
            <li key={person.id}>
              <span>
                {fill(text.wantsToJoin, person.name)}
                {call.full && <small> {text.callFull}</small>}
              </span>
              <button
                className="bc-button bc-primary"
                disabled={call.full}
                onClick={() => call.admit(person.id)}
              >
                {text.admit}
              </button>
              <button className="bc-button" onClick={() => call.turnAway(person.id)}>
                {text.turnAway}
              </button>
            </li>
          ))}
        </ul>
      )}
      {call.problem && (
        <div className="bc-problem" role="alert">
          <span>{text[call.problem]}</span>
          <button className="bc-button" onClick={call.dismissProblem}>
            {text.dismiss}
          </button>
        </div>
      )}
      <p className="bc-status" role="status">
        {status}
        {call.isHost && !call.people.length && call.emailSent !== null && (
          <> {fill(call.emailSent ? text.inviteSent : text.inviteFailed, guest)}</>
        )}
      </p>

      <div className={`bc-stage ${chatOpen ? "bc-with-chat" : ""}`}>
        <div className="bc-main">
          {sharer?.screen ? (
            <figure className="bc-screen">
              <Video stream={sharer.screen} />
              <figcaption className="bc-name">{fill(text.screenOf, sharer.name)}</figcaption>
            </figure>
          ) : (
            call.screen && (
              <figure className="bc-screen">
                <Video stream={call.screen} />
                <figcaption className="bc-name">{text.yourScreen}</figcaption>
              </figure>
            )
          )}
          <div className="bc-tiles">
            <div className="bc-tile" data-person="me">
              {call.camera ? <Video stream={call.camera} mirrored /> : <Initial name={text.you} />}
              <span className="bc-name">
                {text.you}
                {!call.micOn && ` · ${text.muted}`}
              </span>
            </div>
            {call.people.map((person) => (
              <PersonTile key={person.id} person={person} call={call} text={text} />
            ))}
          </div>
        </div>
        {chatOpen && <Chat call={call} text={text} />}
      </div>

      <div className="bc-controls">
        <button className="bc-button" disabled={!call.hasMic} onClick={call.toggleMic}>
          {call.micOn ? text.mute : text.unmute}
        </button>
        <button className="bc-button" onClick={call.toggleCamera}>
          {call.camera ? text.cameraOff : text.cameraOn}
        </button>
        {call.settings?.screenShare && canShareScreen() && (
          <button className="bc-button" onClick={call.toggleScreen}>
            {call.screen ? text.stopSharing : text.shareScreen}
          </button>
        )}
        {call.settings?.chat && (
          <button
            className="bc-button"
            aria-expanded={chatOpen}
            onClick={() => setChatOpen(!chatOpen)}
          >
            {text.chat}
            {unread > 0 && !chatOpen && ` (${unread})`}
          </button>
        )}
        {call.joinLink && <CopyButton value={call.joinLink} text={text} />}
        <button className="bc-button bc-danger" onClick={call.leave}>
          {call.isHost ? text.endCall : text.leave}
        </button>
      </div>

      {call.people.length > 0 && <Details people={call.people} text={text} />}
    </div>
  );
}

function PersonTile({ person, call, text }: Props & { person: Person }) {
  // Without a name set, the host is simply called "Host".
  const named = person.isHost && person.name !== "Host";
  const label = named ? fill(text.hostLabel, person.name) : person.name;
  return (
    <div className="bc-tile" data-person={person.name}>
      {person.camera ? <Video stream={person.camera} /> : <Initial name={person.name} />}
      {person.mic && <Sound stream={person.mic} />}
      {person.reconnecting && <span className="bc-notice">{text.reconnecting}</span>}
      <span className="bc-name">
        {label}
        {!person.micOn && !person.reconnecting && ` · ${text.muted}`}
      </span>
      {call.isHost && (
        <span className="bc-host-tools">
          {person.camera && (
            <button
              className="bc-button"
              aria-label={`${text.turnOffCamera}: ${person.name}`}
              onClick={() => call.turnOffCamera(person.id)}
            >
              {text.turnOffCamera}
            </button>
          )}
          <button
            className="bc-button"
            aria-label={`${text.remove}: ${person.name}`}
            onClick={() => call.remove(person.id)}
          >
            {text.remove}
          </button>
        </span>
      )}
    </div>
  );
}

function Chat({ call, text }: Props) {
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight);
  }, [call.messages.length]);

  function submit(event: FormEvent) {
    event.preventDefault();
    call.sendMessage(draft);
    setDraft("");
  }

  return (
    <section className="bc-chat" aria-labelledby={titleId}>
      <h2 id={titleId}>{text.chat}</h2>
      <div className="bc-log" role="log" ref={log}>
        {call.messages.length === 0 && <p>{text.noMessages}</p>}
        {call.messages.map((message) => (
          <p key={message.id}>
            <strong>{message.mine ? text.you : message.name}</strong>
            <br />
            {message.text}
          </p>
        ))}
      </div>
      <form className="bc-row" onSubmit={submit}>
        <input
          aria-label={text.message}
          placeholder={text.message}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={4000}
          autoComplete="off"
        />
        <button className="bc-button" disabled={!draft.trim()}>
          {text.sendMessage}
        </button>
      </form>
    </section>
  );
}

function CopyButton({ value, text }: { value: string; text: CallText }) {
  const [label, setLabel] = useState(text.copyJoinLink);
  useEffect(() => {
    const timer = setTimeout(() => setLabel(text.copyJoinLink), 3000);
    return () => clearTimeout(timer);
  }, [label, text.copyJoinLink]);
  return (
    <button
      className="bc-button"
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => setLabel(text.linkCopied),
          () => setLabel(text.copyFailed),
        )
      }
    >
      {label}
    </button>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <span className="bc-initial" aria-hidden="true">
      {[...name][0]?.toUpperCase()}
    </span>
  );
}

function Video({ stream, mirrored }: { stream: MediaStream; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  // Sound plays separately, so the video itself is always muted.
  return <video ref={ref} className={mirrored ? "bc-mirrored" : ""} autoPlay playsInline muted />;
}

function Sound({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

const describe = (video: VideoStats | null | undefined) =>
  video
    ? `${video.width}×${video.height}, ${video.framesPerSecond} fps, ${video.kilobitsPerSecond} kbps`
    : "–";

/** Technical numbers for finding connection problems, so they aren't translated. */
function Details({ people, text }: { people: Person[]; text: CallText }) {
  return (
    <details className="bc-details">
      <summary>{text.details}</summary>
      <div className="bc-table">
        <table>
          <thead>
            <tr>
              {["Name", "Route", "Sending", "Receiving", "Lost audio", "Round trip"].map((title) => (
                <th key={title} scope="col">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map(({ id, name, stats, quality }) => (
              <tr key={id} data-details={name}>
                <th scope="row">{name}</th>
                <td>{stats?.route ?? "–"}</td>
                <td>
                  {describe(stats?.sending)} ({quality})
                </td>
                <td>{describe(stats?.receiving)}</td>
                <td>{stats?.audioLossPercent == null ? "–" : `${stats.audioLossPercent}%`}</td>
                <td>{stats?.roundTripMs == null ? "–" : `${stats.roundTripMs} ms`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
