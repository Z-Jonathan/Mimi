import { describe, expect, it } from 'vitest';
import { SpellingPlayer, type PlayerState } from './player';
import { toPoints, type Rotations } from './rig';
import { toSpelling } from './spelling';

const FRAME = 1000 / 60;
const itemsOf = (word: string): readonly string[] => toSpelling(word).items!;

function setUp() {
  const states: PlayerState[] = [];
  const player = new SpellingPlayer((state) => states.push(state));
  /** Runs for up to `ms`, and returns the letters shown. */
  const run = (ms = 60_000): string => {
    const shown: number[] = [];
    for (let time = 0; time < ms && player.state === 'playing'; time += FRAME) {
      player.advance(FRAME);
      if (player.index !== null && player.index !== shown.at(-1)) shown.push(player.index);
    }
    return shown.map((i) => player.items[i]).join('');
  };
  return { states, player, run };
}

const furthestMove = (a: Rotations, b: Rotations): number => {
  const to = toPoints(b);
  return Math.max(...toPoints(a).map((p, i) => p.distanceTo(to[i]!)));
};

describe('SpellingPlayer', () => {
  it.each([
    ['hello', 'HELLO'],
    ['Jazz', 'JAZZ'],
    ['Anna', 'ANNA'],
    ['Anne-Marie', 'ANNEMARIE'],
    ['Maximilian-Joseph', 'MAXIMILIANJOSEPH'], // 16 letters
  ])('spells %s from start to finish', (typed, letters) => {
    const { states, player, run } = setUp();
    player.play(itemsOf(typed));
    expect(run()).toBe(letters);
    expect(states).toEqual(['playing', 'done']);
    expect(player.index).toBeNull();
  });

  it('replaces a word halfway without a jump, and never finishes the old one', () => {
    const { states, player, run } = setUp();
    player.play(itemsOf('hello'));
    run(1500);
    const before = player.rotations;
    player.play(itemsOf('jazz'));
    expect(furthestMove(before, player.rotations)).toBe(0);
    player.advance(FRAME);
    expect(furthestMove(before, player.rotations)).toBeLessThan(0.1);
    expect(run()).toBe('JAZZ');
    expect(states.filter((s) => s === 'done')).toHaveLength(1);
  });

  it('can be replaced many times in a row', () => {
    const { states, player, run } = setUp();
    for (const word of ['a', 'b', 'c', 'hello']) player.play(itemsOf(word));
    expect(run()).toBe('HELLO');
    expect(states.filter((s) => s === 'done')).toHaveLength(1);
  });

  it('holds still while paused, then goes on from the same place', () => {
    const { player, run } = setUp();
    player.play(itemsOf('hello'));
    run(1300);
    player.pause();
    const [hand, index] = [player.rotations, player.index];
    player.advance(5000);
    expect(player.rotations).toBe(hand);
    expect(player.index).toBe(index);
    player.resume();
    expect(run()).toBe('ELLO');
  });

  it('plays a new word even when the old one was paused', () => {
    const { player, run } = setUp();
    player.play(itemsOf('hello'));
    run(500);
    player.pause();
    player.play(itemsOf('anna'));
    expect(run()).toBe('ANNA');
  });

  it('replays the last word, also from the middle', () => {
    const { states, player, run } = setUp();
    player.replay();
    expect(states).toEqual([]);
    player.play(itemsOf('anna'));
    run();
    player.replay();
    run(1000);
    player.replay();
    expect(run()).toBe('ANNA');
  });
});
