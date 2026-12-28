import { closeCamera, openCamera } from './camera';
import type { HandFrame } from './handFrame';
import { loadHandTracker, type HandTracker } from './handTracker';

export type CameraState = 'off' | 'starting' | 'on';

export interface HandCameraEvents {
  onState(state: CameraState): void;
  /** Called for every new camera image, also when no hand is in it. */
  onFrame(frame: HandFrame): void;
  /** The camera is already off when this is called. */
  onError(err: unknown): void;
}

/** Turns the camera on and off, and tracks the hands while it is on. */
export class HandCamera {
  #state: CameraState = 'off';
  #stream: MediaStream | null = null;
  #tracker: Promise<HandTracker> | null = null;
  /** Goes up with every start and stop, so that a late start can tell it was cancelled. */
  #run = 0;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly events: HandCameraEvents,
  ) {}

  get state(): CameraState {
    return this.#state;
  }

  async start(): Promise<void> {
    if (this.#state !== 'off') return;
    const run = ++this.#run;
    this.#setState('starting');
    try {
      const stream = await openCamera();
      if (run !== this.#run) return closeCamera(stream);
      this.#stream = stream;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (run === this.#run) this.#fail(new Error('The camera was disconnected or its permission was removed.'));
      });
      this.video.srcObject = stream;
      const [tracker] = await Promise.all([this.#loadTracker(), this.video.play()]);
      if (run !== this.#run) return;
      this.#setState('on');
      this.#loop(tracker, run);
    } catch (err) {
      // An error from a start that was cancelled doesn't matter any more.
      if (run === this.#run) this.#fail(err);
    }
  }

  stop(): void {
    this.#run++;
    if (this.#stream) closeCamera(this.#stream);
    this.#stream = null;
    this.video.srcObject = null;
    this.#setState('off');
  }

  #loadTracker(): Promise<HandTracker> {
    this.#tracker ??= loadHandTracker().catch((err: unknown) => {
      this.#tracker = null; // so that the next start tries again
      throw new Error(`The hand tracker couldn't be loaded: ${err instanceof Error ? err.message : String(err)}`);
    });
    return this.#tracker;
  }

  #loop(tracker: HandTracker, run: number): void {
    let lastVideoTime = -1;
    const tick = (): void => {
      if (run !== this.#run) return;
      try {
        // The display can be faster than the camera.
        if (this.video.currentTime !== lastVideoTime && this.video.videoWidth > 0) {
          lastVideoTime = this.video.currentTime;
          this.events.onFrame(tracker.track(this.video, performance.now()));
        }
      } catch (err) {
        this.#fail(err);
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  #fail(err: unknown): void {
    this.stop();
    this.events.onError(err);
  }

  #setState(state: CameraState): void {
    this.#state = state;
    this.events.onState(state);
  }
}
