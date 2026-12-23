import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createSession, type Session, type SessionState } from "../core/session";

type Actions = Omit<Session, "getState" | "subscribe" | "close">;

export type UseCall = Omit<SessionState, "phase"> &
  Actions & {
    /** What to show. "loading" is only the first moment. */
    phase: SessionState["phase"] | "loading";
  };

const nothing = () => () => {};

/**
 * Everything needed to build your own call page. Use it on the page that the
 * emailed links open, once per page.
 */
export function useCall({ endpoint = "/api/call" }: { endpoint?: string } = {}): UseCall {
  // An empty session gives safe values before the page's link is known.
  const placeholder = useMemo(() => createSession({ endpoint, hash: "" }), [endpoint]);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let current: Session;
    const open = () => {
      current?.close();
      current = createSession({ endpoint, hash: window.location.hash });
      setSession(current);
    };
    // Browsers can bring back a closed page as it was, with a dead call in it.
    const revive = (event: PageTransitionEvent) => event.persisted && open();
    open();
    window.addEventListener("hashchange", open);
    window.addEventListener("pageshow", revive);
    return () => {
      window.removeEventListener("hashchange", open);
      window.removeEventListener("pageshow", revive);
      current.close();
    };
  }, [endpoint]);

  const active = session ?? placeholder;
  const state = useSyncExternalStore(
    session?.subscribe ?? nothing,
    active.getState,
    placeholder.getState,
  );
  const { getState, subscribe, close, ...actions } = active;
  return { ...state, ...actions, phase: session ? state.phase : "loading" };
}
