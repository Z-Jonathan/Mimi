import { drawHands } from './drawHands';
import { HandCamera, type CameraState } from './handCamera';
import type { HandFrame } from './handFrame';
import { readLetter, type LetterReading } from './letterClassifier';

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

/** The letter being signed, as text. An unclear one is never named. */
export function describeLetter({ hands }: HandFrame, { letter, confidence }: LetterReading): string {
  if (hands.length === 0) return '';
  if (hands.length > 1) return 'Spell with one hand in view';
  return letter ? `${letter} ${Math.floor(confidence * 100)}%` : 'Unclear';
}

/** The camera button, the mirrored preview with the hands drawn on it, the letter read, and any camera error. */
export function enableCameraPanel(): void {
  const button = document.querySelector<HTMLButtonElement>('#camera-button')!;
  const panel = document.querySelector<HTMLElement>('#camera')!;
  const view = document.querySelector<HTMLElement>('#camera-view')!;
  const video = document.querySelector<HTMLVideoElement>('#camera-video')!;
  const overlay = document.querySelector<HTMLCanvasElement>('#camera-overlay')!;
  const letterView = document.querySelector<HTMLElement>('#camera-letter')!;
  const letterEl = document.querySelector<HTMLElement>('#camera-letter-value')!;
  const statusEl = document.querySelector<HTMLElement>('#camera-status')!;

  const camera = new HandCamera(video, {
    onState(state) {
      button.textContent = BUTTON_TEXT[state];
      panel.hidden = state === 'off';
      view.hidden = false;
      letterView.hidden = state !== 'on';
      letterEl.textContent = '';
      statusEl.classList.remove('error');
      statusEl.textContent = state === 'starting' ? 'Starting the camera…' : '';
      overlay.getContext('2d')!.clearRect(0, 0, overlay.width, overlay.height);
    },
    onFrame(frame) {
      drawHands(overlay, frame);
      const text = describeHands(frame);
      if (statusEl.textContent !== text) statusEl.textContent = text;
      const letter = describeLetter(frame, readLetter(frame));
      if (letterEl.textContent !== letter) letterEl.textContent = letter;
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
