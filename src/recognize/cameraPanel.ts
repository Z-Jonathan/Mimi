import { drawHands } from './drawHands';
import { HandCamera, type CameraState } from './handCamera';
import type { HandFrame } from './handFrame';
import { readLetter, type LetterReading } from './letterClassifier';
import { MovingLetterReader, type MovingLetter } from './movingLetters';
import { Speller, type SpelledLetter } from './speller';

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

/**
 * The letter being signed, as text, and whether it has been added to the message.
 * An unclear one is never named. `drawn` is a J or Z that was just added.
 */
export function describeLetter(
  { hands }: HandFrame,
  { letter, confidence }: LetterReading,
  added = false,
  drawn: MovingLetter | null = null,
): string {
  if (hands.length === 0) return '';
  if (hands.length > 1) return 'Spell with one hand in view';
  if (drawn) return `${drawn} · added`;
  if (!letter) return 'Unclear';
  return `${letter} ${Math.floor(confidence * 100)}%${added ? ' · added' : ''}`;
}

/** The message that the spelled letters go into. */
export interface SpellingTarget {
  spell(letter: SpelledLetter): void;
  space(): void;
  /** Removes the last character. */
  delete(): void;
}

/**
 * The camera button, the mirrored preview with the hands drawn on it, the letter
 * read, the spelling buttons, and any camera error. Call `onTyped` when the user
 * types in the message.
 */
export function enableCameraPanel(message: SpellingTarget): { onTyped(): void } {
  const button = document.querySelector<HTMLButtonElement>('#camera-button')!;
  const panel = document.querySelector<HTMLElement>('#camera')!;
  const view = document.querySelector<HTMLElement>('#camera-view')!;
  const video = document.querySelector<HTMLVideoElement>('#camera-video')!;
  const overlay = document.querySelector<HTMLCanvasElement>('#camera-overlay')!;
  const letterView = document.querySelector<HTMLElement>('#camera-letter')!;
  const letterEl = document.querySelector<HTMLElement>('#camera-letter-value')!;
  const spaceButton = document.querySelector<HTMLButtonElement>('#camera-space')!;
  const deleteButton = document.querySelector<HTMLButtonElement>('#camera-delete')!;
  const statusEl = document.querySelector<HTMLElement>('#camera-status')!;

  const speller = new Speller();
  const movingLetters = new MovingLetterReader();

  const camera = new HandCamera(video, {
    onState(state) {
      speller.reset();
      movingLetters.reset();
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
      const reading = readLetter(frame);
      const spelled = speller.read(frame, reading, movingLetters.read(frame, reading));
      if (spelled) message.spell(spelled);
      const letter = describeLetter(frame, reading, speller.isAdded(reading.letter), speller.drawn);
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
  spaceButton.addEventListener('click', () => message.space());
  deleteButton.addEventListener('click', () => {
    message.delete();
    speller.continueWord();
  });
  button.disabled = false;
  return {
    onTyped() {
      speller.interrupt();
      movingLetters.reset();
    },
  };
}
