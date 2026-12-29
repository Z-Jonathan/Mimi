import { describe, expect, it } from 'vitest';
import { addLetter } from '../messageBox';
import type { Hand, HandFrame, Point } from './handFrame';
import { LABELS, readLetter } from './letterClassifier';
import samples from './letterSamples.json';
import { HOLD_MS, Speller, WORD_PAUSE_MS } from './speller';

const FRAME_MS = 1000 / 30;
/** Comfortably longer than a hold, with the time it takes to be still again after moving. */
const HOLD = HOLD_MS + 400;
const PALM = 0.2;

/** A flat hand, one `PALM` from the wrist to the middle knuckle, moved by dx and dy palms. */
const flatHand = (dx = 0, dy = 0): Point[] =>
  Array.from({ length: 21 }, (_, i): Point => [0.5 + dx * PALM, 0.7 + dy * PALM - (i >= 5 ? PALM : 0), 0]);

/** Plays images to a speller and collects the text, as the page does. */
class Player {
  time = 0;
  text = '';
  readonly speller = new Speller();

  show(letter: string | null, points: Point[] | null = flatHand(), count = 1): void {
    const hands = Array.from({ length: points ? count : 0 }, (): Hand => ({ side: 'right', score: 1, points: points! }));
    const frame: HandFrame = { time: this.time, width: 1000, height: 1000, hands };
    const spelled = this.speller.read(frame, { time: this.time, letter, confidence: letter ? 0.95 : 0.5 });
    if (spelled) this.text = addLetter(this.text, spelled);
    this.time += FRAME_MS;
  }

  for(ms: number, image: (done: number) => void): this {
    const count = Math.ceil(ms / FRAME_MS);
    for (let i = 1; i <= count; i++) image(i / count);
    return this;
  }

  hold = (letter: string | null, ms = HOLD, points = flatHand()): this => this.for(ms, () => this.show(letter, points));
  away = (ms: number): this => this.for(ms, () => this.show(null, null));
}

describe('Speller', () => {
  it('takes a letter once it has been held, and only once however long', () => {
    const player = new Player().hold('L', HOLD_MS - 100);
    expect(player.text).toBe('');
    player.hold('L', 200);
    expect(player.text).toBe('L');
    expect(player.speller.isAdded('L')).toBe(true);
    expect(player.hold('L', 5000).text).toBe('L');
  });

  it('takes the next letter without letting go', () => {
    expect(new Player().hold('H').hold('I').hold('H').text).toBe('HIH');
  });

  it('ignores letters seen in passing', () => {
    expect(new Player().hold('C').hold('O', 200).hold('E').text).toBe('CE');
  });

  it('gets over a few unclear images, but not over many', () => {
    const flicker = (unclear: number): string => {
      const player = new Player();
      for (let i = 0; i < 6; i++) player.hold('A', 200).hold(null, unclear);
      return player.text;
    };
    expect(flicker(60)).toBe('A');
    expect(flicker(200)).toBe('');
  });

  it('does not double a letter that is unclear for a while', () => {
    expect(new Player().hold('D').hold(null, 1000).hold('D').text).toBe('D');
  });

  it('doubles a letter that slides sideways', () => {
    const player = new Player().hold('L');
    player.for(250, (done) => player.show('L', flatHand(0.6 * done)));
    expect(player.hold('L', HOLD, flatHand(0.6)).text).toBe('LL');
  });

  it('doubles a letter that bounces', () => {
    const player = new Player().hold('L');
    player.for(300, (done) => player.show('L', flatHand(0, 0.5 * Math.sin(Math.PI * done))));
    expect(player.hold('L').text).toBe('LL');
  });

  it('doubles a letter that is let go and made again', () => {
    const player = new Player().hold('S');
    const open = flatHand().map(([x, y, z], i): Point => [x, i % 4 === 0 && i > 0 ? y - 2 * PALM : y, z]);
    expect(player.hold(null, 200, open).hold('S').text).toBe('SS');
  });

  it('does not double a letter that drifts slowly', () => {
    const player = new Player().hold('L');
    player.for(3000, (done) => player.show('L', flatHand(done)));
    expect(player.text).toBe('L');
  });

  it('takes no letter from a hand that keeps moving', () => {
    const player = new Player();
    player.for(1500, (done) => player.show('A', flatHand(-4 + 8 * done)));
    expect(player.text).toBe('');
  });

  it('ends the word when the hand is away, but not when it is lost for a moment', () => {
    expect(new Player().hold('A').away(WORD_PAUSE_MS + 100).hold('A').text).toBe('A A');
    expect(new Player().hold('A').away(300).hold('B').text).toBe('AB');
  });

  it('reads nothing while two hands are in view, and does not end the word', () => {
    const player = new Player().hold('A');
    player.for(3000, () => player.show('C', flatHand(), 2));
    expect(player.hold('B').text).toBe('AB');
  });

  it('goes on with the word after a delete, even after a pause', () => {
    const player = new Player().hold('H').hold('E');
    player.text = 'H';
    player.speller.continueWord();
    player.away(3000).hold('I').away(3000).hold('A');
    expect(player.text).toBe('HI A');
  });

  it('does not put back a letter that was deleted while it is still held', () => {
    const player = new Player().hold('H');
    player.text = '';
    player.speller.continueWord();
    expect(player.hold('H', 3000).text).toBe('');
  });

  it('starts a hold again when interrupted, and a word when reset', () => {
    const player = new Player().hold('A', 400);
    player.speller.interrupt();
    expect(player.hold('A', 400).text).toBe('');
    player.hold('A', 400);
    player.speller.reset();
    expect(player.hold('B').text).toBe('A B');
  });

  it('spells COFFEE through the real classifier', () => {
    const player = new Player();
    const shape = (letter: string, dx = 0): Point[] => {
      const row = samples.rows
        .filter((r) => r.label === letter)
        .sort((a, b) => b.output[LABELS.indexOf(letter)]! - a.output[LABELS.indexOf(letter)]!)[0]!;
      return Array.from(
        { length: 21 },
        (_, i): Point => [0.5 + dx + 0.3 * row.input[2 * i]!, 0.6 + 0.3 * row.input[2 * i + 1]!, 0],
      );
    };
    const show = (points: Point[]): void => {
      const hands: Hand[] = [{ side: 'right', score: 1, points }];
      player.show(readLetter({ time: player.time, width: 1000, height: 1000, hands }).letter, points);
    };
    let previous = '';
    let dx = 0;
    for (const letter of 'COFFEE') {
      if (letter === previous) {
        const from = dx;
        player.for(250, (done) => show(shape(letter, from + 0.15 * done)));
        dx += 0.15;
      } else dx = 0;
      player.for(HOLD, () => show(shape(letter, dx)));
      previous = letter;
    }
    expect(player.text).toBe('COFFEE');
  });
});
