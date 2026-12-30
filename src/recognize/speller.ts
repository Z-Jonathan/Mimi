import type { HandFrame, Point } from './handFrame';
import type { LetterReading } from './letterClassifier';
import type { Drawing, MovingLetter } from './movingLetters';

// All of these are provisional, to be set by testing with signers (PLAN.md, From letters to a message).

/** How long a letter must be held still before it counts. */
export const HOLD_MS = 500;
/** A hold survives unclear images for this long. */
export const MAX_UNCLEAR_MS = 100;
/** With no hand in view for this long, the word is over. */
export const WORD_PAUSE_MS = 1000;
/** The hand is moving if its points moved this far, in palm lengths, within `MOVE_WINDOW_MS`. */
export const MOVE_DISTANCE = 0.25;
export const MOVE_WINDOW_MS = 200;

/** What the handshape of a finished J or Z can be read as while the hand stays there. */
const LEFT_OVER: Record<MovingLetter, string> = { J: 'I', Z: 'D' };

/** A letter to add to the message. */
export interface SpelledLetter {
  letter: string;
  /** Whether it begins a new word. */
  startsWord: boolean;
}

type Pixels = readonly (readonly [x: number, y: number])[];

const distance = (a: readonly [number, number], b: readonly [number, number]): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

const toPixels = (points: readonly Point[], width: number, height: number): Pixels =>
  points.map(([x, y]) => [x * width, y * height] as const);

/** The longest side of the palm, so that a palm turned away from the camera still has a size. */
const palmLength = (p: Pixels): number =>
  Math.max(distance(p[0]!, p[5]!), distance(p[0]!, p[9]!), distance(p[0]!, p[17]!), distance(p[5]!, p[17]!));

/** How far the points moved on average, in palm lengths. Changing the handshape counts as well as moving the hand. */
function movement(from: Pixels, to: Pixels): number {
  const total = to.reduce((sum, point, i) => sum + distance(from[i]!, point), 0);
  return total / to.length / palmLength(to);
}

/**
 * Turns the letters read from single images into spelled letters. A letter counts
 * once, when it has been held still. The same letter counts again only after the
 * hand has moved: a slide, a bounce, or letting go. A long hold is never a double
 * letter, and neither is a hold that is unclear for a while. J and Z count as soon
 * as they have been drawn.
 */
export class Speller {
  /** Where the hand was in the last `MOVE_WINDOW_MS`. */
  #recent: { time: number; points: Pixels }[] = [];
  /** The letter being held, since when, and when it was last read. */
  #hold: { letter: string; since: number; seen: number } | null = null;
  /** The letter that was just added. It doesn't count again until the hand moves. */
  #added: string | null = null;
  /** The J or Z that was just added, until the hand moves or another letter is added. */
  #drawn: MovingLetter | null = null;
  #startsWord = true;
  /** Set after a delete: a pause doesn't end the word, because the user is correcting it. */
  #correcting = false;
  #noHandSince: number | null = null;

  /** Takes one image's hands and what was read from them. Returns a letter when it counts. */
  read(
    { width, height, hands }: HandFrame,
    { time, letter }: LetterReading,
    drawing: Drawing = { letter: null, drawing: false },
  ): SpelledLetter | null {
    if (drawing.letter) {
      // The movement up to here was the letter itself.
      this.#recent = [];
      this.#drawn = drawing.letter;
      return this.#add(drawing.letter);
    }
    if (hands.length !== 1) {
      this.#recent = [];
      this.#hold = null;
      if (hands.length === 0) this.#waitForWordEnd(time);
      else this.#noHandSince = null;
      return null;
    }
    this.#noHandSince = null;

    const points = toPixels(hands[0]!.points, width, height);
    this.#recent = this.#recent.filter((r) => time - r.time <= MOVE_WINDOW_MS);
    const moving = this.#recent.some((r) => movement(r.points, points) >= MOVE_DISTANCE);
    this.#recent.push({ time, points });
    if (moving) {
      this.#hold = null;
      this.#added = null;
      this.#drawn = null;
      return null;
    }
    // The handshape of a J or Z on its way isn't a still letter.
    if (drawing.drawing) {
      this.#hold = null;
      return null;
    }

    if (this.#hold && time - this.#hold.seen > MAX_UNCLEAR_MS) this.#hold = null;
    if (letter === null || (this.#drawn && letter === LEFT_OVER[this.#drawn])) return null;
    if (this.#hold?.letter !== letter) this.#hold = { letter, since: time, seen: time };
    this.#hold.seen = time;
    if (letter === this.#added || time - this.#hold.since < HOLD_MS) return null;

    this.#drawn = null;
    return this.#add(letter);
  }

  /** The J or Z that has just been added, while the hand still shows it. */
  get drawn(): MovingLetter | null {
    return this.#drawn;
  }

  /** Whether this letter has just been added and is still held, so that the user can go on to the next one. */
  isAdded(letter: string | null): boolean {
    return letter !== null && letter === this.#added;
  }

  /** The last letter was deleted, so the next one takes its place in the same word. */
  continueWord(): void {
    this.#startsWord = false;
    this.#correcting = true;
  }

  /** The user is typing: a letter must be held again from the start. */
  interrupt(): void {
    this.#hold = null;
  }

  /** Forgets everything, for when the camera is turned off. The next letter begins a word. */
  reset(): void {
    this.#recent = [];
    this.#hold = null;
    this.#added = null;
    this.#drawn = null;
    this.#startsWord = true;
    this.#correcting = false;
    this.#noHandSince = null;
  }

  #add(letter: string): SpelledLetter {
    const spelled = { letter, startsWord: this.#startsWord };
    this.#hold = null;
    this.#added = letter;
    this.#startsWord = false;
    this.#correcting = false;
    return spelled;
  }

  #waitForWordEnd(time: number): void {
    this.#noHandSince ??= time;
    if (time - this.#noHandSince < WORD_PAUSE_MS) return;
    this.#added = null;
    this.#drawn = null;
    if (!this.#correcting) this.#startsWord = true;
  }
}
