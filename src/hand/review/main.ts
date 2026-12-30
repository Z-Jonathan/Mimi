// The pose review page. Development only: see hand-review.html.
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { HAND_CENTER, HandView } from '../handView';
import { ALPHABET, LETTERS, type HandPose } from '../letters';
import { toRotations } from '../rig';
import { DEFAULT_TIMING, handAt, planSpelling, type Spelling } from '../sequencer';
import { toSpelling } from '../spelling';

const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;
const canvas = $<HTMLCanvasElement>('#view');
const message = $('#message');
const input = (id: string): HTMLInputElement => $<HTMLInputElement>(`#${id}`);

/** Slider limits in degrees, or in palm lengths for the position. */
const FINGER = { knuckle: [-20, 100], middle: [-5, 115], end: [-15, 90], spread: [-25, 25] } as const;
const LIMITS: Record<keyof HandPose, Record<string, readonly [number, number]>> = {
  wrist: { twist: [-180, 180], pitch: [-180, 180], tilt: [-180, 180] },
  thumb: { swing: [-70, 40], forward: [-30, 80], roll: [-90, 90], middle: [-20, 90], end: [-30, 95] },
  index: FINGER,
  middle: FINGER,
  ring: FINGER,
  little: FINGER,
  position: { 0: [-2, 2], 1: [-2, 2], 2: [-2, 2] },
};
const POSITION_NAMES = ['right', 'up', 'forward'];

const edited: Record<string, HandPose> = {};
const copyOf = (letter: string): HandPose => structuredClone(LETTERS[letter]!.pose);
const poseOf = (letter: string): HandPose => (edited[letter] ??= copyOf(letter));

const view = new HandView(canvas);
const controls = new OrbitControls(view.camera, canvas);
controls.target.copy(HAND_CENTER);
controls.enablePan = false;
view.resetCamera();
controls.update();

let current = Object.keys(LETTERS)[0]!;
let playing: { spelling: Spelling; letters: readonly string[]; started: number } | null = null;

const isEdited = (letter: string): boolean => JSON.stringify(poseOf(letter)) !== JSON.stringify(LETTERS[letter]!.pose);

function showTitle(): void {
  const status = LETTERS[current]!.reviewed ? 'reviewed' : 'not reviewed';
  $('#title').textContent = `${current}: ${status}${isEdited(current) ? ', edited here' : ''}${LETTERS[current]!.path ? '. This is where it starts: play it as a word to see it move' : ''}`;
}

// --- Letters ---

const THUMB_SIZE = { width: 120, height: 150 };
const small = new HandView(document.createElement('canvas'));
small.resize(THUMB_SIZE.width, THUMB_SIZE.height);
const pictures = new Map<string, HTMLCanvasElement>();

/** One extra WebGL canvas draws all the small pictures, because browsers limit how many a page may have. */
function drawPicture(letter: string): void {
  const picture = pictures.get(letter)!;
  small.setHand(toRotations(poseOf(letter)));
  small.render();
  const source = small.canvas;
  picture.width = source.width;
  picture.height = source.height;
  picture.getContext('2d')!.drawImage(source, 0, 0);
}

const buttons = ALPHABET.map((letter) => {
  const button = document.createElement('button');
  button.type = 'button';
  const label = document.createElement('span');
  label.textContent = letter;
  button.append(label);
  const picture = document.createElement('canvas');
  picture.setAttribute('aria-hidden', 'true');
  button.prepend(picture);
  pictures.set(letter, picture);
  button.addEventListener('click', () => select(letter));
  return { letter, button };
});
$('#grid').append(...buttons.map(({ button }) => button));

function select(letter: string): void {
  current = letter;
  playing = null;
  for (const { letter: l, button } of buttons) button.setAttribute('aria-pressed', String(l === letter));
  buildSliders();
  showTitle();
}

// --- Sliders ---

function buildSliders(): void {
  const groups = Object.entries(LIMITS).map(([part, fields]) => {
    const values = poseOf(current)[part as keyof HandPose] as unknown as Record<string, number>;
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = part;
    group.append(legend);
    for (const [field, [min, max]] of Object.entries(fields)) {
      const name = part === 'position' ? POSITION_NAMES[Number(field)]! : field;
      const row = document.createElement('div');
      row.className = 'slider';
      const label = document.createElement('span');
      label.textContent = name;
      const inputs = (['range', 'number'] as const).map((type) => {
        const control = document.createElement('input');
        Object.assign(control, { type, min: String(min), max: String(max), step: part === 'position' ? '0.01' : '1' });
        control.value = String(values[field]);
        control.setAttribute('aria-label', `${part} ${name}`);
        return control;
      });
      for (const control of inputs) {
        control.addEventListener('input', () => {
          if (control.value === '' || !Number.isFinite(control.valueAsNumber)) return;
          values[field] = control.valueAsNumber;
          for (const other of inputs) if (other !== control) other.value = control.value;
          playing = null;
          drawPicture(current);
          showTitle();
        });
      }
      row.append(label, ...inputs);
      group.append(row);
    }
    return group;
  });
  $('#sliders').replaceChildren(...groups);
}
$('#sliders').addEventListener('submit', (event) => event.preventDefault());

// --- Buttons ---

const exported = (): string =>
  JSON.stringify({ format: 'mimi-hand-pose', version: 1, letter: current, reviewed: false, pose: poseOf(current) }, null, 2);

$('#front').addEventListener('click', () => {
  view.resetCamera();
  controls.update();
});
$('#reset').addEventListener('click', () => {
  edited[current] = copyOf(current);
  drawPicture(current);
  select(current);
});
$('#copy').addEventListener('click', () => {
  navigator.clipboard.writeText(exported()).then(
    () => (message.textContent = `Copied ${current}.`),
    () => (message.textContent = 'The browser refused to copy. Use Download instead.'),
  );
});
$('#download').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([exported()], { type: 'application/json' }));
  link.download = `hand-${current}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
});

// --- Words ---

input('hold').value = String(DEFAULT_TIMING.hold);
input('change').value = String(DEFAULT_TIMING.change);
$('#speller').addEventListener('submit', (event) => {
  event.preventDefault();
  const { items, problem } = toSpelling(input('word').value);
  if (!items) {
    message.textContent = problem;
    return;
  }
  const timing = { hold: input('hold').valueAsNumber || 0, change: input('change').valueAsNumber || 0 };
  playing = { spelling: planSpelling(items, { timing, poseOf }), letters: items, started: performance.now() };
});
$('#stop').addEventListener('click', () => {
  playing = null;
  message.textContent = '';
});

// --- Drawing ---

new ResizeObserver(() => view.resize()).observe(canvas);
for (const letter of pictures.keys()) drawPicture(letter);
select(current);

function draw(now: number): void {
  requestAnimationFrame(draw);
  if (playing && now - playing.started > playing.spelling.duration) {
    playing = null;
    message.textContent = '';
  }
  if (playing) {
    const { rotations, index } = handAt(playing.spelling, now - playing.started);
    view.setHand(rotations);
    message.textContent = playing.letters.map((l, i) => (i === index ? `[${l}]` : l)).join(' ');
  } else {
    view.setHand(toRotations(poseOf(current)));
  }
  view.render();
}
requestAnimationFrame(draw);
