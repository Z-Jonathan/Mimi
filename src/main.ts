import type { VRM } from '@pixiv/three-vrm';
import {
  AmbientLight,
  Clock,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { findUnknownTargets, findUnmappedTags } from './avatar/faceMapping';
import {
  avatarUrls,
  loadAvatar,
  loadFaceMapping,
  metaVersionOf,
  morphNames,
  setPose,
  setRestPose,
} from './avatar/loadAvatar';
import { MotionPlayer } from './avatar/motionPlayer';
import type { Clip } from './motion/clip';
import {
  DEFAULT_LETTERS_PER_SECOND,
  DOUBLE_LETTER_STYLES,
  fingerspell,
  MAX_LETTERS_PER_SECOND,
  MIN_LETTERS_PER_SECOND,
  type DoubleLetterStyle,
} from './motion/fingerspell';
import { loadClip, loadLetterClips, loadSignList } from './motion/loadClip';
import type { Timeline } from './motion/timeline';

const DEFAULT_AVATAR = 'AvatarSample_A';
const TEST_CLIP_URL = '/clips/TEST-MOTION.json';

const canvas = document.querySelector<HTMLCanvasElement>('#app')!;
const playButton = document.querySelector<HTMLButtonElement>('#play')!;
const loopBox = document.querySelector<HTMLInputElement>('#loop')!;
const signForm = document.querySelector<HTMLFormElement>('#sign')!;
const glossSelect = document.querySelector<HTMLSelectElement>('#gloss')!;
const signButton = document.querySelector<HTMLButtonElement>('#sign-button')!;
const spellForm = document.querySelector<HTMLFormElement>('#spell')!;
const wordInput = document.querySelector<HTMLInputElement>('#word')!;
const speedInput = document.querySelector<HTMLInputElement>('#speed')!;
const speedValue = document.querySelector<HTMLSpanElement>('#speed-value')!;
const doublesSelect = document.querySelector<HTMLSelectElement>('#doubles')!;
const spellButton = document.querySelector<HTMLButtonElement>('#spell-button')!;
const letterEl = document.querySelector<HTMLOutputElement>('#letter')!;
const statusEl = document.querySelector<HTMLDivElement>('#status')!;

function showStatus(message: string, kind: 'info' | 'error' = 'info'): void {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', kind === 'error');
}

const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.outputColorSpace = SRGBColorSpace;

const scene = new Scene();
scene.add(new AmbientLight(0xffffff, 0.8));
const key = new DirectionalLight(0xffffff, 1.6);
key.position.set(1, 2, 2);
scene.add(key);

// Framed on the signing space: head down to the waist.
const camera = new PerspectiveCamera(30, 1, 0.1, 20);
camera.position.set(0, 1.25, 2.2);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.2, 0);
controls.update();

function resize(): void {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let vrm: VRM | undefined;
const player = new MotionPlayer();
/** The word being spelled, if that is what the player is playing. */
let spelling: Timeline | null = null;
const clock = new Clock();
renderer.setAnimationLoop(() => {
  const delta = clock.getDelta();
  if (vrm) {
    setPose(vrm, player.update(delta));
    vrm.update(delta);
  }
  playButton.textContent = player.playing ? 'Stop' : 'Play test clip';
  letterEl.textContent = currentLetter();
  renderer.render(scene, camera);
});

function currentLetter(): string {
  const frame = player.frame;
  if (!spelling || frame === null) return '';
  const segment = spelling.segments.find((s) => s.start <= frame && frame <= s.end);
  return segment?.gloss.replace('FS-', '') ?? '';
}

async function spell(): Promise<void> {
  const word = wordInput.value;
  const timeline = fingerspell(word, await loadLetterClips(word), {
    lettersPerSecond: speedInput.valueAsNumber,
    doubles: doublesSelect.value as DoubleLetterStyle,
  });
  spelling = timeline;
  player.play(timeline, { loop: loopBox.checked });

  const unreviewed = timeline.segments.filter((s) => !s.reviewed).map((s) => s.gloss);
  showStatus(
    unreviewed.length > 0
      ? `Not reviewed by a signer: ${[...new Set(unreviewed)].join(', ')}`
      : 'Every letter here has been reviewed by a signer.',
  );
}

function enableSpelling(): void {
  speedInput.min = String(MIN_LETTERS_PER_SECOND);
  speedInput.max = String(MAX_LETTERS_PER_SECOND);
  speedInput.value = String(DEFAULT_LETTERS_PER_SECOND);
  const showSpeed = () => (speedValue.textContent = speedInput.value);
  speedInput.addEventListener('input', showSpeed);
  showSpeed();
  for (const style of DOUBLE_LETTER_STYLES) doublesSelect.add(new Option(style));
  spellForm.addEventListener('submit', (event) => {
    event.preventDefault();
    spell().catch((err: unknown) => {
      player.stop();
      showStatus(err instanceof Error ? err.message : String(err), 'error');
    });
  });
  spellButton.disabled = false;
}

async function sign(): Promise<void> {
  const clip = await loadClip(`/clips/${glossSelect.value}.json`);
  spelling = null;
  player.play(clip, { loop: loopBox.checked });
  showStatus(
    [
      `${clip.gloss}, from ${clip.source} (${clip.sourceId}).`,
      clip.reviewed ? 'Reviewed by a signer.' : 'Not reviewed by a signer.',
      clip.reviewNotes,
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

function enableSigns(glosses: string[]): void {
  for (const gloss of glosses) glossSelect.add(new Option(gloss));
  signForm.addEventListener('submit', (event) => {
    event.preventDefault();
    sign().catch((err: unknown) => {
      player.stop();
      showStatus(err instanceof Error ? err.message : String(err), 'error');
    });
  });
  signButton.disabled = glosses.length === 0;
}

function enableControls(clip: Clip): void {
  playButton.addEventListener('click', () => {
    if (player.playing) player.stop();
    else {
      spelling = null;
      player.play(clip, { loop: loopBox.checked });
    }
  });
  playButton.disabled = false;
}

async function start(): Promise<void> {
  const name = new URLSearchParams(location.search).get('avatar') ?? DEFAULT_AVATAR;
  const urls = avatarUrls(name);
  showStatus(`Loading ${name}…`);

  vrm = await loadAvatar(urls.model);
  setRestPose(vrm);
  scene.add(vrm.scene);

  const warnings: string[] = [];
  const mapping = await loadFaceMapping(urls.face);
  const unmapped = findUnmappedTags(mapping);
  if (unmapped.length > 0) warnings.push(`Face tags with no brow mapping yet: ${unmapped.join(', ')}`);
  const morphs = morphNames(vrm.scene);
  const loaded = vrm;
  const unknown = findUnknownTargets(mapping, {
    morph: (m) => morphs.has(m),
    expression: (e) => loaded.expressionManager?.getExpression(e) != null,
  });
  if (unknown.length > 0) warnings.push(`Face file names things this avatar lacks: ${unknown.join(', ')}`);

  const clip = await loadClip(TEST_CLIP_URL);
  if (clip.face) warnings.push(`${clip.gloss} has face data, which the player can't show yet.`);
  enableControls(clip);
  enableSigns(await loadSignList());
  enableSpelling();

  for (const w of warnings) console.warn(`[face] ${w}`);
  showStatus(
    [
      `${name} loaded (VRM ${metaVersionOf(vrm) === '0' ? '0.x' : '1.0'}).`,
      `Clip: ${clip.gloss} (${clip.reviewed ? 'reviewed' : 'not reviewed by a signer'}). ${clip.reviewNotes}`.trim(),
      ...warnings,
    ].join('\n'),
  );
}

start().catch((err: unknown) => {
  console.error(err);
  showStatus(err instanceof Error ? err.message : String(err), 'error');
});
