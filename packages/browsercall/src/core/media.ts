export type MediaProblem = MicProblem | "not-secure" | CameraProblem;
export type MicProblem = "mic-blocked" | "mic-missing" | "mic-failed";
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

function micProblem(error: unknown): MicProblem {
  switch (error instanceof Error ? error.name : "") {
    case "NotAllowedError":
      return "mic-blocked";
    case "NotFoundError":
      return "mic-missing";
    default:
      return "mic-failed";
  }
}

/**
 * Asks for the microphone and camera together, so there is one prompt. If that
 * fails, tries each alone, because one missing device must not cost the other.
 *
 * They are kept as separate streams so each can be stopped on its own.
 */
export async function openMedia(): Promise<LocalMedia> {
  const devices = navigator.mediaDevices;
  if (!devices) return { mic: null, camera: null, problem: "not-secure" };

  let cameraError: unknown;
  let micError: unknown;
  const both = await devices.getUserMedia({ audio: AUDIO, video: VIDEO }).catch((error) => {
    cameraError = error;
    return null;
  });
  if (both) {
    return {
      mic: new MediaStream(both.getAudioTracks()),
      camera: new MediaStream(both.getVideoTracks()),
      problem: null,
    };
  }

  const mic = await devices.getUserMedia({ audio: AUDIO }).catch((error) => {
    micError = error;
    return null;
  });
  // If the microphone works, the camera must be what failed above.
  const camera = mic ? null : await openCamera().catch(() => null);
  return { mic, camera, problem: mic ? cameraProblem(cameraError) : micProblem(micError) };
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

/**
 * A silent stand-in for a missing microphone.
 *
 * Both browsers start sending at the same moment, and Chrome rejects that if
 * one starts with audio and the other with video. So everyone starts with audio.
 */
export function silentMic(): { stream: MediaStream; close: () => void } {
  const context = new AudioContext();
  const { stream } = context.createMediaStreamDestination();
  return { stream, close: () => void context.close().catch(() => {}) };
}

export const canShareScreen = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

export function stop(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((track) => track.stop());
}
