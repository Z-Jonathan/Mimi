export class CameraError extends Error {
  override name = 'CameraError';
}

const TYPE_INSTEAD = 'You can still type your message.';

/** Says what went wrong with getUserMedia, and what to do about it. */
export function describeCameraError(err: unknown): string {
  switch (err instanceof Error ? err.name : '') {
    case 'NotAllowedError':
      return `The camera is blocked. Allow it for this page in the browser, and in the system's privacy settings. ${TYPE_INSTEAD}`;
    case 'NotFoundError':
      return `No camera was found. ${TYPE_INSTEAD}`;
    case 'NotReadableError':
      return `The camera couldn't be started. Another app may be using it. ${TYPE_INSTEAD}`;
    default:
      return `The camera couldn't be started: ${err instanceof Error ? err.message : String(err)} ${TYPE_INSTEAD}`;
  }
}

/** Asks for the camera. Video only, and it stays in this page. */
export async function openCamera(): Promise<MediaStream> {
  // Browsers leave mediaDevices out on pages that aren't secure.
  if (!navigator.mediaDevices) {
    throw new CameraError(`The camera only works over https or on localhost. ${TYPE_INSTEAD}`);
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (err) {
    throw new CameraError(describeCameraError(err), { cause: err });
  }
}

export function closeCamera(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}
