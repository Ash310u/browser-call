export type MediaProblem = "no-mic" | "not-secure" | CameraProblem;
export type CameraProblem = "camera-busy" | "camera-blocked" | "camera-missing" | "camera-failed";

const AUDIO: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

const VIDEO: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
  facingMode: "user",
};

export type LocalMedia = {
  mic: MediaStream | null;
  camera: MediaStream | null;
  /** Why the microphone or camera is missing, or null if both opened. */
  problem: MediaProblem | null;
};

export function cameraProblem(error: unknown): CameraProblem {
  switch (error instanceof Error ? error.name : "") {
    case "NotReadableError":
      return "camera-busy";
    case "NotAllowedError":
      return "camera-blocked";
    case "NotFoundError":
      return "camera-missing";
    default:
      return "camera-failed";
  }
}

/**
 * Asks for the microphone and camera together, so there is one prompt. If that
 * fails, falls back to the microphone, then to neither.
 *
 * They are kept as separate streams so each can be stopped on its own.
 */
export async function openMedia(): Promise<LocalMedia> {
  const devices = navigator.mediaDevices;
  if (!devices) return { mic: null, camera: null, problem: "not-secure" };
  let problem: MediaProblem | null = null;

  const stream = await devices
    .getUserMedia({ audio: AUDIO, video: VIDEO })
    .catch((error) => {
      problem = cameraProblem(error);
      return devices.getUserMedia({ audio: AUDIO });
    })
    .catch(() => {
      problem = "no-mic";
      return null;
    });

  const only = (tracks: MediaStreamTrack[] = []) =>
    tracks.length ? new MediaStream(tracks) : null;
  return {
    mic: only(stream?.getAudioTracks()),
    camera: only(stream?.getVideoTracks()),
    problem,
  };
}

export function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ video: VIDEO });
}

export async function openScreen(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { max: 15 }, height: { max: 1080 } },
  });
  // Keeps text sharp instead of keeping movement smooth.
  for (const track of stream.getVideoTracks()) track.contentHint = "detail";
  return stream;
}

export const canShareScreen = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

export function stop(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((track) => track.stop());
}
