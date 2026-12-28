import { HandLandmarker } from '@mediapipe/tasks-vision';
// Served by the app itself, never from a CDN.
import wasmLoaderPath from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import { toHandFrame, type HandFrame } from './handFrame';

const MODEL_URL = '/models/hand_landmarker.task';

/** Finds the hands in a video's current image. */
export interface HandTracker {
  /** `time` is in milliseconds and must go up with every call. */
  track(video: HTMLVideoElement, time: number): HandFrame;
}

/**
 * Loads MediaPipe. It would also send usage metrics to Google; the
 * Content-Security-Policy in index.html blocks that.
 */
export async function loadHandTracker(): Promise<HandTracker> {
  const landmarker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    { baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 2 },
  );
  return {
    track: (video, time) =>
      toHandFrame(landmarker.detectForVideo(video, time), time, video.videoWidth, video.videoHeight),
  };
}
