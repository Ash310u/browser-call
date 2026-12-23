import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { errorCode, requestCall } from "../core/api";
import type { ApiErrorCode } from "../types";
import { defaultText, type CallText } from "./text";

export type CallButtonProps = {
  endpoint?: string;
  /** Set to false if the backend uses `getUser`, so it already knows the visitor. */
  askDetails?: boolean;
  turnstileSiteKey?: string;
  text?: Partial<CallText>;
  className?: string;
  children?: ReactNode;
};

/** A button that opens the request form. */
export function CallButton({
  endpoint = "/api/call",
  askDetails = true,
  turnstileSiteKey,
  text: custom,
  className = "bc-button bc-primary",
  children,
}: CallButtonProps) {
  const text = { ...defaultText, ...custom };
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"form" | "sending" | "sent">("form");
  const [error, setError] = useState<ApiErrorCode | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setStatus("sending");
    setError(null);
    try {
      await requestCall(endpoint, {
        name: fields.name,
        email: fields.email,
        reason: fields.reason,
        website: fields.website,
        turnstileToken,
      });
      setStatus("sent");
    } catch (failure) {
      setError(errorCode(failure));
      setStatus("form");
      // A Turnstile answer works once, so the next try needs a new one.
      setTurnstileToken("");
      setAttempt((count) => count + 1);
    }
  }

  function start() {
    setStatus("form");
    setError(null);
    setTurnstileToken("");
    setOpen(true);
  }

  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className={className} onClick={start}>
        {children ?? text.requestCall}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="bc-root bc-dialog"
          aria-labelledby={titleId}
          onClose={() => setOpen(false)}
        >
          {status === "sent" ? (
            <div className="bc-form" role="status">
              <h2 id={titleId}>{text.requestSent}</h2>
              <p>{text.requestSentDetails}</p>
              <button type="button" className="bc-button bc-primary" onClick={close}>
                {text.close}
              </button>
            </div>
          ) : (
            <form className="bc-form" onSubmit={submit}>
              <h2 id={titleId}>{text.requestTitle}</h2>
              {askDetails && (
                <>
                  <label>
                    {text.yourName}
                    <input name="name" autoComplete="name" required maxLength={80} />
                  </label>
                  <label>
                    {text.yourEmail}
                    <input name="email" type="email" autoComplete="email" required maxLength={254} />
                  </label>
                </>
              )}
              <label>
                {text.reason}
                <textarea name="reason" rows={3} maxLength={500} />
              </label>
              {/* People never see this. Bots fill it in and are ignored. */}
              <div className="bc-trap" aria-hidden="true">
                <input name="website" tabIndex={-1} autoComplete="off" aria-label="Website" />
              </div>
              {turnstileSiteKey && (
                <Turnstile key={attempt} siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
              )}
              {error && (
                <p className="bc-problem" role="alert">
                  {text[error]}
                </p>
              )}
              <div className="bc-row">
                <button
                  className="bc-button bc-primary"
                  disabled={status === "sending" || (!!turnstileSiteKey && !turnstileToken)}
                >
                  {status === "sending" ? text.sending : text.send}
                </button>
                <button type="button" className="bc-button" onClick={close}>
                  {text.cancel}
                </button>
              </div>
            </form>
          )}
        </dialog>
      )}
    </>
  );
}

type TurnstileApi = {
  render: (element: HTMLElement, options: object) => string;
  remove: (id: string) => void;
};

let loading: Promise<TurnstileApi> | undefined;
function loadTurnstile(): Promise<TurnstileApi> {
  return (loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload = () => resolve((window as unknown as { turnstile: TurnstileApi }).turnstile);
    script.onerror = () => {
      loading = undefined; // Allows another try.
      reject(new Error("Turnstile did not load"));
    };
    document.head.append(script);
  }));
}

function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let remove = () => {};
    let gone = false;
    loadTurnstile().then(
      (turnstile) => {
        if (gone || !box.current) return;
        const id = turnstile.render(box.current, {
          sitekey: siteKey,
          callback: onToken,
          "expired-callback": () => onToken(""),
        });
        remove = () => turnstile.remove(id);
      },
      (error) => console.error("[browsercall]", error),
    );
    return () => {
      gone = true;
      remove();
    };
  }, [siteKey, onToken]);
  return <div ref={box} />;
}
