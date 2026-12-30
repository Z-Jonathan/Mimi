import { describe, expect, it } from 'vitest';
import { addLetter } from '../messageBox';
import type { Hand, HandFrame, Point, Side } from './handFrame';
import { LABELS, readLetter } from './letterClassifier';
import samples from './letterSamples.json';
import { drawingHandshape, endsInLetter, MovingLetterReader } from './movingLetters';
import { Speller } from './speller';

// The paths here are made up, not recorded. They check the code, not how well real signing is read.

type Vec = readonly [x: number, y: number];

const FRAME_MS = 1000 / 30;

/** Straight lines through these corners, with a point every `step`. */
function lines(corners: readonly Vec[], step = 0.05): Vec[] {
  const path: Vec[] = [corners[0]!];
  for (let i = 1; i < corners.length; i++) {
    const [[ax, ay], [bx, by]] = [corners[i - 1]!, corners[i]!];
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= count; k++) path.push([ax + ((bx - ax) * k) / count, ay + ((by - ay) * k) / count]);
  }
  return path;
}

const arc = (cx: number, cy: number, r: number, from: number, to: number): Vec[] =>
  Array.from({ length: 40 }, (_, i): Vec => {
    const angle = Math.PI * (from + ((to - from) * i) / 39);
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  });

const turned = (path: readonly Vec[], degrees: number): Vec[] => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return path.map(([x, y]): Vec => [x * cos - y * sin, x * sin + y * cos]);
};
const mirrored = (path: readonly Vec[]): Vec[] => path.map(([x, y]): Vec => [-x, y]);
const scaled = (path: readonly Vec[], by: number): Vec[] => path.map(([x, y]): Vec => [x * by, y * by]);

// As the signer sees them: x to the signer's right, y down, in palm lengths.
const Z = lines([[0, 0], [1, 0], [0, 1], [1, 1]]);
const J = [...lines([[0, 0], [0, 0.9]]), ...arc(-0.4, 0.9, 0.4, 0, 0.85).slice(1)];

describe('endsInLetter', () => {
  it.each<[string, readonly Vec[]]>([
    ['as printed', Z],
    ['tilted', turned(Z, 10)],
    ['wide', lines([[0, 0], [1.6, 0], [0, 1], [1.6, 1]])],
    ['with round corners', lines([[0, 0.1], [0.8, 0], [0.95, 0.15], [0.1, 0.9], [0.2, 1.05], [1, 1]])],
    ['after moving to where it starts', lines([[0.6, 0.6], [0, 0], [1, 0], [0, 1], [1, 1]])],
  ])('reads a Z %s', (_, path) => {
    expect(endsInLetter('Z', path)).toBe(true);
    expect(endsInLetter('J', path)).toBe(false);
  });

  it.each<[string, readonly Vec[]]>([
    ['as printed', J],
    ['tilted', turned(J, 10)],
    ['tilted the other way', turned(J, -10)],
    ['with a small hook', lines([[0, 0], [0, 1], [-0.15, 1.1], [-0.35, 1]])],
    ['with a wide hook', [...lines([[0, 0], [0, 0.4]]), ...arc(-0.6, 0.4, 0.6, 0, 0.9)]],
  ])('reads a J %s', (_, path) => {
    expect(endsInLetter('J', path)).toBe(true);
    expect(endsInLetter('Z', path)).toBe(false);
  });

  it.each<[string, readonly Vec[]]>([
    ['a slide', lines([[0, 0], [1, 0]])],
    ['a line down', lines([[0, 0], [0, 1]])],
    ['a nearly straight line down', lines([[0, 0], [0.02, 0.5], [-0.1, 1]])],
    ['a line down that slants', lines([[0, 0], [-0.4, 1]])],
    ['a diagonal line', lines([[0, 0], [-1, 1]])],
    ['a bounce', lines([[0, 0], [0, 0.6], [0, 0]])],
    ['shaking', lines([[0, 0], [1, 0], [0, 0], [1, 0], [0, 0]])],
    ['an unfinished Z', lines([[0, 0], [1, 0], [0, 1]])],
    ['an L', lines([[0, 0], [0, 1], [1, 1]])],
    ['an N', lines([[0, 1], [0, 0], [1, 1], [1, 0]])],
    ['a circle', arc(0, 0, 0.6, -0.5, 1.5)],
    ['a circle the other way', arc(0, 0, 0.6, -0.5, -2.5)],
    ['a mirrored Z', mirrored(Z)],
    ['a mirrored J', mirrored(J)],
    ['a tiny Z', scaled(Z, 0.3)],
    ['a tiny J', scaled(J, 0.3)],
    ['a Z at the end of a long path', lines([[-9, 0], [0, 0], [1, 0], [0, 1], [1, 1]])],
    ['a single point', [[0, 0]]],
  ])('does not read %s', (_, path) => {
    expect(endsInLetter('Z', path)).toBe(false);
    expect(endsInLetter('J', path)).toBe(false);
  });
});

const PALM = 0.15;

/** The clearest sample of a letter that satisfies `ok`, as a right hand with its wrist at the origin. */
function handshape(letter: string, ok: (points: readonly Point[]) => boolean = () => true): Point[] {
  const at = LABELS.indexOf(letter);
  for (const { input } of samples.rows.filter((r) => r.label === letter).sort((a, b) => b.output[at]! - a.output[at]!)) {
    const raw = Array.from({ length: 21 }, (_, i): Vec => [input[2 * i]!, input[2 * i + 1]!]);
    const palm = Math.max(...[[0, 5], [0, 9], [0, 17], [5, 17]].map(([a, b]) =>
      Math.hypot(raw[a!]![0] - raw[b!]![0], raw[a!]![1] - raw[b!]![1])));
    const points = raw.map(([x, y]): Point => [(x / palm) * PALM, (y / palm) * PALM, 0]);
    if (ok(points)) return points;
  }
  throw new Error(`No usable sample of ${letter}`);
}

const shapeOf = (points: readonly Point[]): string | null =>
  drawingHandshape({ side: 'right', score: 1, points }, 1000, 1000);
const LITTLE_OUT = handshape('I', (p) => shapeOf(p) === 'J');
const INDEX_OUT = handshape('Z', (p) => shapeOf(p) === 'Z');

describe('drawingHandshape', () => {
  it.each(['A', 'B', 'C', 'E', 'F', 'O', 'S', 'W'])('is not %s', (letter) => {
    expect(shapeOf(handshape(letter))).toBeNull();
  });

  it('sees a finger that points at the camera, from its depth', () => {
    const towards = LITTLE_OUT.map(([x, y, z], i): Point =>
      i === 19 || i === 20 ? [LITTLE_OUT[18]![0], LITTLE_OUT[18]![1], z - (i - 18) * 0.4 * PALM] : [x, y, z]);
    expect(shapeOf(towards)).toBe('J');
    expect(shapeOf(towards.map(([x, y]): Point => [x, y, 0]))).toBeNull();
  });
});

/** Shows hands to the whole letter reader and collects the text, as the page does. */
class Signer {
  time = 0;
  text = '';
  readonly moving = new MovingLetterReader();
  readonly speller = new Speller();

  constructor(private readonly side: Side = 'right') {}

  /** A right hand's points, with the hand moved by `offset`, as the signer sees it. */
  show(points: readonly Point[] | null, [x, y]: Vec = [0, 0], side = this.side, count = 1): void {
    // The camera sees the signer's right on the left.
    const right = points?.map(([px, py, pz]): Point => [0.5 + px - x * PALM, 0.5 + py + y * PALM, pz]);
    const seen = this.side === 'right' ? right : right?.map(([px, py, pz]): Point => [1 - px, py, pz]);
    const hands = Array.from({ length: seen ? count : 0 }, (): Hand => ({ side, score: 1, points: seen! }));
    const frame: HandFrame = { time: this.time, width: 1000, height: 1000, hands };
    const reading = readLetter(frame);
    const spelled = this.speller.read(frame, reading, this.moving.read(frame, reading));
    if (spelled) this.text = addLetter(this.text, spelled);
    this.time += FRAME_MS;
  }

  hold(points: readonly Point[] | null, ms: number, offset?: Vec): this {
    for (let i = 0; i < ms / FRAME_MS; i++) this.show(points, offset);
    return this;
  }

  draw(points: readonly Point[], path: readonly Vec[], ms = 900, each?: (i: number, offset: Vec) => boolean): this {
    const count = Math.ceil(ms / FRAME_MS);
    for (let i = 0; i <= count; i++) {
      const offset = path[Math.round((i / count) * (path.length - 1))]!;
      if (!each?.(i, offset)) this.show(points, offset);
    }
    return this;
  }
}

const J_END = J.at(-1)!;
const Z_END = Z.at(-1)!;

describe('MovingLetterReader, with the speller', () => {
  it.each<Side>(['right', 'left'])('reads J and Z from a %s hand', (side) => {
    expect(new Signer(side).hold(LITTLE_OUT, 200).draw(LITTLE_OUT, J).hold(LITTLE_OUT, 400, J_END).text).toBe('J');
    expect(new Signer(side).hold(INDEX_OUT, 200).draw(INDEX_OUT, Z).hold(INDEX_OUT, 400, Z_END).text).toBe('Z');
  });

  it('adds the letter once, and no I after a J that is still held', () => {
    const signer = new Signer().hold(LITTLE_OUT, 200).draw(LITTLE_OUT, J).hold(LITTLE_OUT, 5000, J_END);
    expect(signer.text).toBe('J');
    expect(signer.speller.drawn).toBe('J');
  });

  it.each([500, 2000])('reads letters drawn in %i ms', (ms) => {
    expect(new Signer().draw(LITTLE_OUT, J, ms).hold(LITTLE_OUT, 400, J_END).text).toBe('J');
    expect(new Signer().draw(INDEX_OUT, Z, ms).hold(INDEX_OUT, 400, Z_END).text).toBe('Z');
  });

  it('finishes when the hand goes on to the next letter or out of view', () => {
    const A = handshape('A');
    expect(new Signer().draw(INDEX_OUT, Z).hold(A, 1000, Z_END).text).toBe('ZA');
    expect(new Signer().draw(LITTLE_OUT, J).hold(null, 400).text).toBe('J');
  });

  it('still reads an I that is held', () => {
    expect(new Signer().hold(LITTLE_OUT, 1000).text).toBe('I');
  });

  it('adds nothing for a path that is not the letter', () => {
    const down = lines([[0, 0], [0, 1]]);
    expect(new Signer().draw(LITTLE_OUT, down).hold(LITTLE_OUT, 300, [0, 1]).text).toBe('');
    expect(new Signer().draw(INDEX_OUT, mirrored(Z)).hold(INDEX_OUT, 300, [-1, 1]).text).toBe('');
  });

  it('needs the right handshape', () => {
    expect(new Signer().draw(INDEX_OUT, J).hold(INDEX_OUT, 300, J_END).text).not.toContain('J');
    expect(new Signer().draw(LITTLE_OUT, Z).hold(LITTLE_OUT, 300, Z_END).text).not.toContain('Z');
    expect(new Signer().draw(handshape('B'), Z).hold(handshape('B'), 300, Z_END).text).not.toContain('Z');
  });

  it('gets over a few images without a hand, or with the wrong side, but not over many', () => {
    const draw = (lost: number): string => {
      const signer = new Signer();
      signer.draw(INDEX_OUT, Z, 900, (i, offset) => {
        if (i < 8 || i >= 8 + lost) return false;
        signer.show(i % 2 ? null : INDEX_OUT, offset, 'left');
        return true;
      });
      return signer.hold(INDEX_OUT, 400, Z_END).text;
    };
    expect(draw(4)).toBe('Z');

    const signer = new Signer();
    signer.draw(INDEX_OUT, Z, 900, (i) => {
      if (i < 8 || i >= 16) return false;
      signer.show(null);
      return true;
    });
    expect(signer.hold(INDEX_OUT, 300, Z_END).text).toBe('');
  });

  it('reads nothing drawn with a second hand in view', () => {
    const signer = new Signer();
    signer.draw(INDEX_OUT, Z, 900, (_, offset) => (signer.show(INDEX_OUT, offset, 'right', 2), true));
    expect(signer.hold(INDEX_OUT, 300, Z_END).text).toBe('');
  });

  it('forgets the path when reset', () => {
    const signer = new Signer();
    signer.draw(INDEX_OUT, Z, 900, (i) => (i === 14 && signer.moving.reset(), false));
    expect(signer.hold(INDEX_OUT, 300, Z_END).text).toBe('');
  });

  it('spells JAZZ', () => {
    const signer = new Signer().hold(LITTLE_OUT, 200).draw(LITTLE_OUT, J).hold(LITTLE_OUT, 300, J_END);
    signer.hold(handshape('A'), 1000).draw(INDEX_OUT, Z).hold(INDEX_OUT, 300, Z_END);
    signer.draw(INDEX_OUT, lines([Z_END, [0, 0]]), 300).draw(INDEX_OUT, Z).hold(INDEX_OUT, 300, Z_END);
    expect(signer.text).toBe('JAZZ');
  });
});
