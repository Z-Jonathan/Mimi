import { drawHands } from './drawHands';
import { HandCamera, type CameraState } from './handCamera';
import type { HandFrame } from './handFrame';

const BUTTON_TEXT: Record<CameraState, string> = {
  off: 'Turn camera on',
  starting: 'Starting… (cancel)',
  on: 'Turn camera off',
};

/** Which hands are in view, as text. */
export function describeHands({ hands }: HandFrame): string {
  if (hands.length === 0) return 'Camera on. No hand in view.';
  return `Camera on. In view: ${hands.map((h) => `${h.side} hand`).join(', ')}.`;
}

/** The camera button, the mirrored preview with the hands drawn on it, and any camera error. */
export function enableCameraPanel(): void {
  const button = document.querySelector<HTMLButtonElement>('#camera-button')!;
  const panel = document.querySelector<HTMLElement>('#camera')!;
  const view = document.querySelector<HTMLElement>('#camera-view')!;
  const video = document.querySelector<HTMLVideoElement>('#camera-video')!;
  const overlay = document.querySelector<HTMLCanvasElement>('#camera-overlay')!;
  const statusEl = document.querySelector<HTMLElement>('#camera-status')!;

  const camera = new HandCamera(video, {
    onState(state) {
      button.textContent = BUTTON_TEXT[state];
      panel.hidden = state === 'off';
      view.hidden = false;
      statusEl.classList.remove('error');
      statusEl.textContent = state === 'starting' ? 'Starting the camera…' : '';
      overlay.getContext('2d')!.clearRect(0, 0, overlay.width, overlay.height);
    },
    onFrame(frame) {
      drawHands(overlay, frame);
      const text = describeHands(frame);
      if (statusEl.textContent !== text) statusEl.textContent = text;
    },
    onError(err) {
      console.error(err);
      // Only the message, without an empty preview above it.
      panel.hidden = false;
      view.hidden = true;
      statusEl.classList.add('error');
      statusEl.textContent = err instanceof Error ? err.message : String(err);
    },
  });
  button.addEventListener('click', () => {
    if (camera.state === 'off') void camera.start();
    else camera.stop();
  });
  button.disabled = false;
}
