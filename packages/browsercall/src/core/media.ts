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

export type LocalMedia = { mic: MediaStream | null; camera: MediaStream | null };

/**
 * Asks for the microphone and camera together, so there is one prompt. If that
 * fails, falls back to the microphone, then to neither.
 *
 * They are kept as separate streams so each can be stopped on its own.
 */
export async function openMedia(): Promise<LocalMedia> {
  const devices = navigator.mediaDevices;
  if (!devices) return { mic: null, camera: null }; // Page is not on HTTPS.

  const stream = await devices
    .getUserMedia({ audio: AUDIO, video: VIDEO })
    .catch(() => devices.getUserMedia({ audio: AUDIO }))
    .catch(() => null);

  const only = (tracks: MediaStreamTrack[] = []) =>
    tracks.length ? new MediaStream(tracks) : null;
  return { mic: only(stream?.getAudioTracks()), camera: only(stream?.getVideoTracks()) };
}

export function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ video: VIDEO });
}

export function stop(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}
