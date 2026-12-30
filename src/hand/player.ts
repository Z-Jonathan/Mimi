import { RELAXED } from './letters';
import { toRotations, type Rotations } from './rig';
import { handAt, planSpelling, type PlanOptions, type Spelling } from './sequencer';

/** `idle` is before the first word, `done` after one has been spelled to the end. */
export type PlayerState = 'idle' | 'playing' | 'paused' | 'done';

/**
 * Spells one word at a time. It has no clock or timers of its own: the page calls
 * `advance` once per picture. So a word that is replaced leaves nothing behind.
 */
export class SpellingPlayer {
  /** Letters and gaps, as from `toSpelling`. Empty before the first word. */
  items: readonly string[] = [];
  /** Whether to step between still letters. Applies from the next word on. */
  still = false;

  private spelling: Spelling | null = null;
  private time = 0;
  private current: Rotations = toRotations(RELAXED);
  private currentIndex: number | null = null;
  private currentState: PlayerState = 'idle';

  /** `onState` hears of every change of state. It gets `done` once per word, and never for a word that was replaced. */
  constructor(
    private readonly onState: (state: PlayerState) => void = () => {},
    private readonly timing: PlanOptions['timing'] = {},
  ) {}

  get state(): PlayerState {
    return this.currentState;
  }

  get rotations(): Rotations {
    return this.current;
  }

  /** The place in `items` of the letter on show, or null for the relaxed hand. */
  get index(): number | null {
    return this.currentIndex;
  }

  /** Spells `items` from wherever the hand is now, in place of the word before. */
  play(items: readonly string[]): void {
    this.spelling = planSpelling(items, { timing: this.timing, from: this.current, still: this.still });
    this.items = items;
    this.time = 0;
    this.currentIndex = null;
    this.setState('playing');
  }

  /** Spells the same word from its start. */
  replay(): void {
    if (this.items.length > 0) this.play(this.items);
  }

  pause(): void {
    if (this.currentState === 'playing') this.setState('paused');
  }

  resume(): void {
    if (this.currentState === 'paused') this.setState('playing');
  }

  /** Moves on by `milliseconds`, unless paused. */
  advance(milliseconds: number): void {
    if (this.currentState !== 'playing' || !this.spelling) return;
    this.time = Math.min(this.time + milliseconds, this.spelling.duration);
    const { rotations, index } = handAt(this.spelling, this.time);
    this.current = rotations;
    this.currentIndex = index;
    if (this.time === this.spelling.duration) this.setState('done');
  }

  private setState(state: PlayerState): void {
    this.currentState = state;
    this.onState(state);
  }
}
