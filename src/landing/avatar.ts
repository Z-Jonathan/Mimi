import { DEFAULT_AVATAR, Stage } from '../avatar/stage';
import { loadClip } from '../motion/loadClip';

/** Replaces the still picture of Mimi with the live avatar, which signs HELLO once. */
export async function startAvatar(figure: HTMLElement): Promise<void> {
  const canvas = figure.querySelector<HTMLCanvasElement>('#mimi-canvas')!;
  const replay = figure.querySelector<HTMLButtonElement>('#replay')!;
  const stage = new Stage(canvas, () => {}, { transparent: true });
  const [clip] = await Promise.all([loadClip('/clips/HELLO.json'), stage.load(DEFAULT_AVATAR)]);
  const motion = { fps: clip.fps, frames: clip.frames, clipFace: clip.face ?? [], faceTags: [] };
  figure.classList.add('live');
  replay.addEventListener('click', () => stage.play(motion));
  replay.hidden = false;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) stage.play(motion);
}
