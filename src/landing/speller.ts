// The hero's name form, the word beside the hand, and its button. Plain HTML that works before the 3D hand has loaded.
import type { PlayerState } from '../hand/player';
import { GAP, toSpelling } from '../hand/spelling';
import type { HandHero } from './handHero';

const FIRST_WORD = toSpelling('HELLO').items!;
const BUTTON: Record<PlayerState, string> = { idle: '', playing: 'Pause', paused: 'Continue', done: 'Replay' };

export function startSpeller(hero: HTMLElement): void {
  const $ = <T extends HTMLElement>(selector: string): T => hero.querySelector<T>(selector)!;
  const canvas = $<HTMLCanvasElement>('#hand-canvas');
  const word = $('#word');
  const announce = $('#spelled');
  const button = $<HTMLButtonElement>('#playback');
  const input = $<HTMLInputElement>('#name');
  const problem = $('#name-problem');

  let hand: HandHero | null = null;
  /** The word to start with: HELLO, unless a name is sent before the hand is ready. */
  let next = FIRST_WORD;

  function showWord(items: readonly string[]): void {
    word.replaceChildren(
      ...items.map((item) => {
        const letter = document.createElement('span');
        if (item === GAP) letter.className = 'gap';
        else letter.textContent = item;
        return letter;
      }),
    );
  }

  // The name stays here: it isn't stored, logged or sent anywhere.
  $<HTMLFormElement>('#name-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const spelled = toSpelling(input.value);
    problem.textContent = spelled.problem ?? '';
    input.setAttribute('aria-invalid', String(!spelled.items));
    if (!spelled.items) {
      input.focus();
      return;
    }
    next = spelled.items;
    showWord(next);
    hand?.play(next);
  });
  input.addEventListener('input', () => {
    problem.textContent = '';
    input.removeAttribute('aria-invalid');
  });
  button.addEventListener('click', () => hand?.toggle());

  /** Without the 3D hand there is nothing to spell with, so a picture and a note take its place. */
  function showPicture(instead: boolean): void {
    hero.classList.toggle('no-hand', instead);
    $('#hand-picture').hidden = !instead;
    $('#no-hand').hidden = !instead;
  }

  showWord(next);
  import('./handHero')
    .then(({ startHandHero }) =>
      startHandHero(canvas, {
        onState(state, items) {
          button.textContent = BUTTON[state];
          button.hidden = state === 'idle';
          word.dataset.state = state;
          // Once per word, not for every letter.
          announce.textContent =
            state === 'done' ? `The hand spelled ${items.join('').split(GAP).join(', ')}.` : '';
        },
        onLetter(index) {
          [...word.children].forEach((letter, i) => letter.classList.toggle('now', i === index));
        },
        onLost: showPicture,
      }),
    )
    .then((started) => {
      hand = started;
      hand.play(next);
      // A page kept for the Back button keeps its hand as well.
      window.addEventListener('pagehide', (event) => {
        if (!event.persisted) started.dispose();
      });
    })
    .catch((err: unknown) => {
      console.error('The 3D hand could not start; showing a picture instead.', err);
      showPicture(true);
    });
}
