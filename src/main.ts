import { DEFAULT_AVATAR, Stage } from './avatar/stage';
import { describeGloss } from './gloss/describeGloss';
import type { Gloss } from './gloss/gloss';
import { parseNotation } from './gloss/parseNotation';
import { textToGloss } from './gloss/textToGloss';
import { MessageBox } from './messageBox';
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
import { segmentAt, type Timeline } from './motion/timeline';
import { enableCameraPanel } from './recognize/cameraPanel';
import { writeReply } from './reply/writeReply';

const TEST_CLIP_URL = '/clips/TEST-MOTION.json';

const canvas = document.querySelector<HTMLCanvasElement>('#app')!;
const playButton = document.querySelector<HTMLButtonElement>('#play')!;
const loopBox = document.querySelector<HTMLInputElement>('#loop')!;
const messageForm = document.querySelector<HTMLFormElement>('#message')!;
const messageInput = document.querySelector<HTMLInputElement>('#message-text')!;
const messageButton = document.querySelector<HTMLButtonElement>('#message-button')!;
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
const replyEl = document.querySelector<HTMLDivElement>('#reply')!;
const statusEl = document.querySelector<HTMLDivElement>('#status')!;

const messageBox = new MessageBox(messageInput);

function showStatus(message: string, kind: 'info' | 'error' = 'info'): void {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', kind === 'error');
}

/** Mimi's reply in English. It stays up if signing it fails, and is cleared when anything else plays. */
function showReply(reply: string): void {
  replyEl.textContent = reply;
}

/** The timeline being played. Null when the stage has a single clip or nothing. */
let timeline: Timeline | null = null;
const stage = new Stage(canvas, () => {
  playButton.textContent = stage.playing ? 'Stop' : 'Play test clip';
  currentEl.textContent = currentSign();
}, { transparent: true });

function playClip(clip: Clip): string[] {
  showReply('');
  timeline = null;
  const motion = { fps: clip.fps, frames: clip.frames, clipFace: clip.face ?? [], faceTags: [] };
  stage.play(motion, { loop: loopBox.checked });
  return stage.faceWarnings(motion);
}

/** The sign or letter on show right now. */
function currentSign(): string {
  const segment = timeline && segmentAt(timeline, stage.frame);
  return segment?.gloss.replace(/^FS-/, '') ?? '';
}

const spellingOptions = (): FingerspellOptions => ({
  lettersPerSecond: speedInput.valueAsNumber,
  doubles: doublesSelect.value as DoubleLetterStyle,
});

function playTimeline(next: Timeline, notes: readonly string[] = []): void {
  timeline = next;
  stage.play(next, { loop: loopBox.checked });

  const unreviewed = next.segments.filter((s) => !s.reviewed).map((s) => s.gloss);
  const tags = [...new Set(next.faceTags.map((t) => t.type))];
  showStatus(
    [
      ...notes,
      unreviewed.length > 0
        ? `Not reviewed by a signer: ${[...new Set(unreviewed)].join(', ')}`
        : 'Every sign and letter here has been reviewed by a signer.',
      tags.length > 0 ? `Facial grammar is a draft, not confirmed by a signer: ${tags.join(', ')}` : '',
      ...stage.faceWarnings(next),
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

async function spell(): Promise<void> {
  showReply('');
  const word = wordInput.value;
  playTimeline(fingerspell(word, await loadLetterClips(word), spellingOptions()));
}

async function signSentences(sentences: readonly Gloss[], notes?: readonly string[]): Promise<void> {
  playTimeline(sequence(sentences, await loadSentenceClips(sentences), spellingOptions()), notes);
}

async function signSentence(): Promise<void> {
  showReply('');
  await signSentences(parseNotation(notationInput.value));
}

/** The whole pipeline: message → reply → gloss → motion → avatar. */
async function replyInSign(): Promise<void> {
  stage.stop();
  showReply('');
  showStatus('Writing a reply…');
  messageBox.markSent();
  const reply = await writeReply(messageInput.value);
  showReply(reply);
  showStatus('Translating the reply to ASL gloss…');
  const sentences = await textToGloss(reply, await loadSignList())
    // Again, in case another control was used while Claude was translating.
    .finally(() => showReply(reply));
  await signSentences(sentences, [
    `Gloss, translated by Claude and not checked by a signer:\n${describeGloss(sentences)}`,
  ]);
}

function enableMessages(): void {
  messageForm.addEventListener('submit', (event) => {
    event.preventDefault();
    // One message at a time: each one costs money.
    messageButton.disabled = true;
    replyInSign()
      .catch((err: unknown) => {
        stage.stop();
        showStatus(err instanceof Error ? err.message : String(err), 'error');
      })
      .finally(() => (messageButton.disabled = false));
  });
  messageButton.disabled = false;
}

function enableSentences(): void {
  sentenceForm.addEventListener('submit', (event) => {
    event.preventDefault();
    signSentence().catch((err: unknown) => {
      stage.stop();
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
      stage.stop();
      showStatus(err instanceof Error ? err.message : String(err), 'error');
    });
  });
  spellButton.disabled = false;
}

async function sign(): Promise<void> {
  const clip = await loadClip(`/clips/${glossSelect.value}.json`);
  const warnings = playClip(clip);
  showStatus(
    [
      `${clip.gloss}, from ${clip.source} (${clip.sourceId}).`,
      clip.reviewed ? 'Reviewed by a signer.' : 'Not reviewed by a signer.',
      clip.reviewNotes,
      ...warnings,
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
      stage.stop();
      showStatus(err instanceof Error ? err.message : String(err), 'error');
    });
  });
  signButton.disabled = glosses.length === 0;
}

function enableControls(clip: Clip): void {
  playButton.addEventListener('click', () => {
    if (stage.playing) stage.stop();
    else playClip(clip);
  });
  playButton.disabled = false;
}

async function start(): Promise<void> {
  const cameraPanel = enableCameraPanel(messageBox);
  messageInput.addEventListener('input', cameraPanel.onTyped);
  const name = new URLSearchParams(location.search).get('avatar') ?? DEFAULT_AVATAR;
  showStatus(`Loading ${name}…`);
  const { vrmVersion, warnings } = await stage.load(name);

  const clip = await loadClip(TEST_CLIP_URL);
  enableControls(clip);
  enableSigns(await loadSignList());
  enableSpelling();
  enableSentences();
  enableMessages();

  showStatus(
    [
      `${name} loaded (VRM ${vrmVersion}).`,
      `Clip: ${clip.gloss} (${clip.reviewed ? 'reviewed' : 'not reviewed by a signer'}). ${clip.reviewNotes}`.trim(),
      ...warnings,
    ].join('\n'),
  );
}

start().catch((err: unknown) => {
  console.error(err);
  showStatus(err instanceof Error ? err.message : String(err), 'error');
});
