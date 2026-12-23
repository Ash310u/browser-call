// Shared by the browser and the server.

export type TurnServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export type Settings = {
  /** The name guests see for the host. */
  hostName: string;
  /** Cameras sent at once, including the host's. */
  maxCameras: number;
  /** People in the call, including the host. null means no limit. */
  maxParticipants: number | null;
  chat: boolean;
  screenShare: boolean;
  /** How long a call stays open after the host disconnects. */
  hostGraceSeconds: number;
};

export type Credentials = {
  room: string;
  password: string;
  hostId: string;
  iceServers: TurnServer[];
  relayUrls: string[];
  settings: Settings;
};

/** `hostId` is added by the host's browser, which creates it. */
export type AcceptResponse = Omit<Credentials, "hostId"> & {
  joinLink: string;
  joinLinkSeconds: number;
  /** False if sending failed, null if no email was requested. */
  emailSent: boolean | null;
};

export type ApiErrorCode =
  | "invalid-request"
  | "sign-in"
  | "blocked"
  | "link-invalid"
  | "link-expired"
  | "email-failed"
  | "not-configured"
  | "network";
