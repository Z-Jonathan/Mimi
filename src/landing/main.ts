import { DEFAULT_AVATAR, Stage } from '../avatar/stage';
import { loadClip } from '../motion/loadClip';

const figure = document.querySelector<HTMLElement>('#mimi')!;
const canvas = document.querySelector<HTMLCanvasElement>('#mimi-canvas')!;
const replay = document.querySelector<HTMLButtonElement>('#replay')!;

/** Replaces the still picture of Mimi with the live avatar, which signs HELLO once. */
async function start(): Promise<void> {
  const stage = new Stage(canvas, () => {}, { transparent: true });
  const [clip] = await Promise.all([loadClip('/clips/HELLO.json'), stage.load(DEFAULT_AVATAR)]);
  const motion = { fps: clip.fps, frames: clip.frames, clipFace: clip.face ?? [], faceTags: [] };
  figure.classList.add('live');
  replay.addEventListener('click', () => stage.play(motion));
  replay.hidden = false;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) stage.play(motion);
}

// The avatar is a 27 MB download, so visitors who asked to save data keep the still picture.
const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
if (!connection?.saveData) {
  start().catch((err: unknown) => console.error('The live avatar could not start; showing the picture instead.', err));
}
