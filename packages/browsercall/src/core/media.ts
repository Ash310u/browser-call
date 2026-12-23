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
  problem: string | null;
};

const MIC_PROBLEM = "No microphone. Allow access in your browser, then reload this page.";

export function cameraProblem(error: unknown): string {
  switch (error instanceof Error ? error.name : "") {
    case "NotReadableError":
      return "Your camera is probably in use by another app or browser. Close it there, then turn your camera on here.";
    case "NotAllowedError":
      return "Your browser is blocking the camera. Allow it for this page, then turn your camera on.";
    case "NotFoundError":
      return "No camera was found on this device.";
    default:
      return "Could not open the camera.";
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
  if (!devices) {
    return {
      mic: null,
      camera: null,
      problem: "Browsers only allow the microphone and camera on HTTPS pages.",
    };
  }
  let problem: string | null = null;

  const stream = await devices
    .getUserMedia({ audio: AUDIO, video: VIDEO })
    .catch((error) => {
      problem = cameraProblem(error);
      return devices.getUserMedia({ audio: AUDIO });
    })
    .catch(() => {
      problem = MIC_PROBLEM;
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

export function stop(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}
