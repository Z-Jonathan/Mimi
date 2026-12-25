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
import { activeTags, addHeadMovement, faceWeights, type FaceMotion } from './avatar/faceGrammar';
import {
  findUnknownTargets,
  findUnmappedFace,
  findUnmappedTags,
  keepKnownTargets,
  type AvatarFace,
  type FaceMapping,
} from './avatar/faceMapping';
import {
  avatarUrls,
  loadAvatar,
  loadFaceMapping,
  metaVersionOf,
  morphNames,
  setPose,
  setRestPose,
  updateAvatar,
} from './avatar/loadAvatar';
import { MotionPlayer } from './avatar/motionPlayer';
import { describeGloss } from './gloss/describeGloss';
import type { Gloss } from './gloss/gloss';
import { parseNotation } from './gloss/parseNotation';
import { textToGloss } from './gloss/textToGloss';
import type { Clip } from './motion/clip';
import {
  DEFAULT_LETTERS_PER_SECOND,
  DOUBLE_LETTER_STYLES,
  fingerspell,
  MAX_LETTERS_PER_SECOND,
  MIN_LETTERS_PER_SECOND,
  type DoubleLetterStyle,
  type FingerspellOptions,
} from './motion/fingerspell';
import { loadClip, loadLetterClips, loadSentenceClips, loadSignList } from './motion/loadClip';
import { sequence } from './motion/sequencer';
import type { Timeline } from './motion/timeline';

const DEFAULT_AVATAR = 'AvatarSample_A';
const TEST_CLIP_URL = '/clips/TEST-MOTION.json';

const canvas = document.querySelector<HTMLCanvasElement>('#app')!;
const playButton = document.querySelector<HTMLButtonElement>('#play')!;
const loopBox = document.querySelector<HTMLInputElement>('#loop')!;
const englishForm = document.querySelector<HTMLFormElement>('#english')!;
const englishInput = document.querySelector<HTMLInputElement>('#english-text')!;
const englishButton = document.querySelector<HTMLButtonElement>('#english-button')!;
const sentenceForm = document.querySelector<HTMLFormElement>('#sentence')!;
const notationInput = document.querySelector<HTMLInputElement>('#notation')!;
const sentenceButton = document.querySelector<HTMLButtonElement>('#sentence-button')!;
const signForm = document.querySelector<HTMLFormElement>('#sign')!;
const glossSelect = document.querySelector<HTMLSelectElement>('#gloss')!;
const signButton = document.querySelector<HTMLButtonElement>('#sign-button')!;
const spellForm = document.querySelector<HTMLFormElement>('#spell')!;
const wordInput = document.querySelector<HTMLInputElement>('#word')!;
const speedInput = document.querySelector<HTMLInputElement>('#speed')!;
const speedValue = document.querySelector<HTMLSpanElement>('#speed-value')!;
const doublesSelect = document.querySelector<HTMLSelectElement>('#doubles')!;
const spellButton = document.querySelector<HTMLButtonElement>('#spell-button')!;
const currentEl = document.querySelector<HTMLOutputElement>('#current')!;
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
let faceMapping: FaceMapping = { avatar: '', tags: {}, arkit: {} };
const player = new MotionPlayer();
/** The timeline being played. Null when the player has a single clip or nothing. */
let timeline: Timeline | null = null;
/** The face of whatever is being played. */
let face: FaceMotion | null = null;
const clock = new Clock();
renderer.setAnimationLoop(() => {
  const delta = clock.getDelta();
  if (vrm) {
    // Read before `update`, which moves on to the next moment.
    const position = player.position;
    const pose = player.update(delta);
    const playing = position === null ? null : face;
    setPose(vrm, playing ? addHeadMovement(pose, activeTags(playing, position!)) : pose);
    updateAvatar(vrm, faceWeights(faceMapping, playing, position ?? 0), delta);
  }
  playButton.textContent = player.playing ? 'Stop' : 'Play test clip';
  currentEl.textContent = currentSign();
  renderer.render(scene, camera);
});

function playClip(clip: Clip): void {
  timeline = null;
  face = { fps: clip.fps, clipFace: clip.face ?? [], faceTags: [] };
  player.play(clip, { loop: loopBox.checked });
}

/** Warns about anything `motion` asks of the face that this avatar can't show. */
function faceWarnings(motion: FaceMotion): string[] {
  const unmapped = findUnmappedFace(faceMapping, motion);
  if (unmapped.length === 0) return [];
  const warning = `This avatar can't show: ${unmapped.join(', ')}. Add them to its face file.`;
  console.warn(`[face] ${warning}`);
  return [warning];
}

/** The sign or letter on show right now. */
function currentSign(): string {
  const frame = player.frame;
  if (!timeline || frame === null) return '';
  const segment = timeline.segments.find((s) => s.start <= frame && frame <= s.end);
  return segment?.gloss.replace(/^FS-/, '') ?? '';
}

const spellingOptions = (): FingerspellOptions => ({
  lettersPerSecond: speedInput.valueAsNumber,
  doubles: doublesSelect.value as DoubleLetterStyle,
});

function playTimeline(next: Timeline, notes: readonly string[] = []): void {
  timeline = next;
  face = next;
  player.play(next, { loop: loopBox.checked });

  const unreviewed = next.segments.filter((s) => !s.reviewed).map((s) => s.gloss);
  const tags = [...new Set(next.faceTags.map((t) => t.type))];
  showStatus(
    [
      ...notes,
      unreviewed.length > 0
        ? `Not reviewed by a signer: ${[...new Set(unreviewed)].join(', ')}`
        : 'Every sign and letter here has been reviewed by a signer.',
      tags.length > 0 ? `Facial grammar is a draft, not confirmed by a signer: ${tags.join(', ')}` : '',
      ...faceWarnings(next),
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

async function spell(): Promise<void> {
  const word = wordInput.value;
  playTimeline(fingerspell(word, await loadLetterClips(word), spellingOptions()));
}

async function signSentences(sentences: readonly Gloss[], notes?: readonly string[]): Promise<void> {
  playTimeline(sequence(sentences, await loadSentenceClips(sentences), spellingOptions()), notes);
}

async function signSentence(): Promise<void> {
  await signSentences(parseNotation(notationInput.value));
}

async function signEnglish(): Promise<void> {
  showStatus('Translating to ASL gloss…');
  const sentences = await textToGloss(englishInput.value, await loadSignList());
  await signSentences(sentences, [
    `Gloss, translated by Claude and not checked by a signer:\n${describeGloss(sentences)}`,
  ]);
}

function enableEnglish(): void {
  englishForm.addEventListener('submit', (event) => {
    event.preventDefault();
    // One translation at a time: each one costs money.
    englishButton.disabled = true;
    signEnglish()
      .catch((err: unknown) => {
        player.stop();
        showStatus(err instanceof Error ? err.message : String(err), 'error');
      })
      .finally(() => (englishButton.disabled = false));
  });
  englishButton.disabled = false;
}

function enableSentences(): void {
  sentenceForm.addEventListener('submit', (event) => {
    event.preventDefault();
    signSentence().catch((err: unknown) => {
      player.stop();
      showStatus(err instanceof Error ? err.message : String(err), 'error');
    });
  });
  sentenceButton.disabled = false;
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
  playClip(clip);
  showStatus(
    [
      `${clip.gloss}, from ${clip.source} (${clip.sourceId}).`,
      clip.reviewed ? 'Reviewed by a signer.' : 'Not reviewed by a signer.',
      clip.reviewNotes,
      ...faceWarnings(face!),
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
    else playClip(clip);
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
  const has: AvatarFace = {
    morph: (m) => morphs.has(m),
    expression: (e) => loaded.expressionManager?.getExpression(e) != null,
  };
  const unknown = findUnknownTargets(mapping, has);
  faceMapping = keepKnownTargets(mapping, has);
  if (unknown.length > 0) warnings.push(`Face file names things this avatar lacks: ${unknown.join(', ')}`);

  const clip = await loadClip(TEST_CLIP_URL);
  enableControls(clip);
  enableSigns(await loadSignList());
  enableSpelling();
  enableSentences();
  enableEnglish();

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
