// The 3D hand in the hero. It is loaded after the page's text (see speller.ts), because it brings three.js with it.
import { HandView } from '../hand/handView';
import { sway } from '../hand/idle';
import { LETTERS } from '../hand/letters';
import { drawnPath } from '../hand/path';
import { SpellingPlayer, type PlayerState } from '../hand/player';
import { firstPoint, toPoints } from '../hand/rig';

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
  /** Stops drawing and lets go of everything the hand uses. */
  dispose(): void;
}

export interface HandHeroEvents {
  onState(state: PlayerState, items: readonly string[]): void;
  /** The place of the letter on show, or null. */
  onLetter(index: number | null): void;
  /** The browser took the 3D drawing away, or gave it back. */
  onLost(lost: boolean): void;
}

/** Puts the hand together on `canvas`, then resolves. It draws only while the canvas can be seen. Rejects without WebGL. */
export async function startHandHero(canvas: HTMLCanvasElement, events: HandHeroEvents): Promise<HandHero> {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const view = new HandView(canvas);
  const player = new SpellingPlayer((state) => events.onState(state, player.items));

  let assembled = reduced.matches ? 1 : 0;
  let shownIndex: number | null = null;
  let swaying = 0;
  const pointer = { right: 0, up: 0 };
  const turned = { right: 0, up: 0 };

  const listening = new AbortController();
  const { signal } = listening;
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'mouse') return;
      pointer.right = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.up = 1 - (event.clientY / window.innerHeight) * 2;
    },
    { signal },
  );
  // three.js itself sets the drawing up again when it comes back.
  canvas.addEventListener('webglcontextlost', () => events.onLost(true), { signal });
  canvas.addEventListener('webglcontextrestored', () => events.onLost(false), { signal });
  const resized = new ResizeObserver(() => view.resize());
  resized.observe(canvas);

  /** With still letters, J and Z are shown by an arrow along their path. */
  const showPath = (): void => {
    const letter = shownIndex === null ? undefined : player.items[shownIndex];
    const path = player.still && letter ? LETTERS[letter]?.path : undefined;
    if (!path) return view.showArrow(null);
    const tip = toPoints(player.rotations)[firstPoint(path.finger) + 3]!;
    view.showArrow(drawnPath(path).map((point) => point.add(tip)));
  };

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
            shownIndex = null;
            player.replay();
          }
        },
        dispose() {
          cancelAnimationFrame(request);
          listening.abort();
          resized.disconnect();
          visible.disconnect();
          view.dispose();
        },
      });

    const draw = (now: number, passed: number): void => {
      const still = reduced.matches;
      player.advance(passed);
      if (player.index !== shownIndex) {
        shownIndex = player.index;
        events.onLetter(shownIndex);
        showPath();
      }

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
    const visible = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      last = null;
      if (entry!.isIntersecting) request = requestAnimationFrame(loop);
    });
    visible.observe(canvas);

    if (assembled === 1) ready();
  });
}
