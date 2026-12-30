// The 3D hand in the hero. It is loaded after the page's text (see speller.ts), because it brings three.js with it.
import { HandView } from '../hand/handView';
import { sway } from '../hand/idle';
import { SpellingPlayer, type PlayerState } from '../hand/player';

const ASSEMBLE_MS = 1700;
/** How far the view follows the pointer, in degrees. Small enough that no finger ever hides another. */
const FOLLOW = { right: 3, up: 2 };
/** How fast the sway and the view settle, per millisecond. */
const SETTLE = 0.004;
/** A picture that comes later than this, for instance after the page was hidden, doesn't skip ahead. */
const MAX_STEP_MS = 100;

export interface HandHero {
  /** Spells `items` in place of any word before. */
  play(items: readonly string[]): void;
  /** Pauses, goes on, or starts the word again, depending on the state. */
  toggle(): void;
}

export interface HandHeroEvents {
  onState(state: PlayerState, items: readonly string[]): void;
  /** The place of the letter on show, or null. */
  onLetter(index: number | null): void;
}

/** Puts the hand together on `canvas`, then resolves. It draws only while the canvas can be seen. */
export function startHandHero(canvas: HTMLCanvasElement, events: HandHeroEvents): Promise<HandHero> {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const view = new HandView(canvas);
  const player = new SpellingPlayer((state) => events.onState(state, player.items));

  let assembled = reduced.matches ? 1 : 0;
  let shownIndex: number | null = null;
  let swaying = 0;
  const pointer = { right: 0, up: 0 };
  const turned = { right: 0, up: 0 };

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    pointer.right = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.up = 1 - (event.clientY / window.innerHeight) * 2;
  });
  new ResizeObserver(() => view.resize()).observe(canvas);

  return new Promise((resolve) => {
    const ready = (): void =>
      resolve({
        play(items) {
          player.still = reduced.matches;
          // The page shows a new word now, so its first letter counts as a change even after another first letter.
          shownIndex = null;
          player.play(items);
        },
        toggle() {
          if (player.state === 'playing') player.pause();
          else if (player.state === 'paused') player.resume();
          else {
            player.still = reduced.matches;
            player.replay();
          }
        },
      });

    const draw = (now: number, passed: number): void => {
      const still = reduced.matches;
      player.advance(passed);
      if (player.index !== shownIndex) events.onLetter((shownIndex = player.index));

      const settle = 1 - Math.exp(-SETTLE * passed);
      const waiting = !still && (player.state === 'idle' || player.state === 'done');
      swaying = still ? 0 : swaying + ((waiting ? 1 : 0) - swaying) * settle;
      view.setHand(sway(player.rotations, now / 1000, swaying));

      turned.right += ((still ? 0 : pointer.right * FOLLOW.right) - turned.right) * settle;
      turned.up += ((still ? 0 : pointer.up * FOLLOW.up) - turned.up) * settle;
      view.turnCamera(turned.right, turned.up);

      if (assembled < 1) {
        assembled = Math.min(assembled + passed / ASSEMBLE_MS, 1);
        view.assemble(assembled);
        if (assembled === 1) ready();
      }
      view.render();
    };

    let request = 0;
    let last: number | null = null;
    const loop = (now: number): void => {
      request = requestAnimationFrame(loop);
      draw(now, Math.min(now - (last ?? now), MAX_STEP_MS));
      last = now;
    };
    // The browser itself stops animation frames in a hidden tab.
    new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      last = null;
      if (entry!.isIntersecting) request = requestAnimationFrame(loop);
    }).observe(canvas);

    if (assembled === 1) ready();
  });
}
