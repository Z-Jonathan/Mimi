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
import { activeTags, addHeadMovement, faceWeights, type FaceMotion } from './faceGrammar';
import {
  findUnknownTargets,
  findUnmappedFace,
  findUnmappedTags,
  keepKnownTargets,
  type AvatarFace,
  type FaceMapping,
} from './faceMapping';
import {
  avatarUrls,
  loadAvatar,
  loadFaceMapping,
  metaVersionOf,
  morphNames,
  setPose,
  setRestPose,
  updateAvatar,
} from './loadAvatar';
import { MotionPlayer, type Motion } from './motionPlayer';

export const DEFAULT_AVATAR = 'AvatarSample_A';

/** The avatar on a canvas, playing one motion at a time. Every page shows signs through this. */
export class Stage {
  /** Playback speed: 1 is normal, 0 holds the frame on show. */
  speed = 1;

  private readonly player = new MotionPlayer();
  private readonly scene = new Scene();
  private vrm: VRM | undefined;
  private faceMapping: FaceMapping = { avatar: '', tags: {}, arkit: {} };
  /** The face of whatever is being played. */
  private face: FaceMotion | null = null;

  /**
   * `onFrame` runs once per display frame, after the avatar has moved.
   * With `transparent`, the page shows through behind the avatar.
   */
  constructor(canvas: HTMLCanvasElement, onFrame: () => void, options: { transparent?: boolean } = {}) {
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: options.transparent ?? false });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.outputColorSpace = SRGBColorSpace;

    this.scene.add(new AmbientLight(0xffffff, 0.8));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(1, 2, 2);
    this.scene.add(key);

    // Framed on the signing space: head down to the waist.
    const camera = new PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 1.25, 2.2);
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 1.2, 0);
    controls.update();

    const resize = (): void => {
      const { clientWidth: w, clientHeight: h } = canvas;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);
    resize();

    const clock = new Clock();
    renderer.setAnimationLoop(() => {
      this.update(clock.getDelta());
      onFrame();
      renderer.render(this.scene, camera);
    });
  }

  private update(delta: number): void {
    // Read before `update`, which moves on to the next moment.
    const position = this.player.position;
    const pose = this.player.update(delta * this.speed);
    if (!this.vrm) return;
    const playing = position === null ? null : this.face;
    setPose(this.vrm, playing ? addHeadMovement(pose, activeTags(playing, position!)) : pose);
    updateAvatar(this.vrm, faceWeights(this.faceMapping, playing, position ?? 0), delta);
  }

  /** Loads the avatar `name` and its face file. Returns its VRM version and any warnings. */
  async load(name: string): Promise<{ vrmVersion: string; warnings: string[] }> {
    const urls = avatarUrls(name);
    const vrm = await loadAvatar(urls.model);
    setRestPose(vrm);
    this.scene.add(vrm.scene);
    this.vrm = vrm;

    const warnings: string[] = [];
    const mapping = await loadFaceMapping(urls.face);
    const unmapped = findUnmappedTags(mapping);
    if (unmapped.length > 0) warnings.push(`Face tags with no brow mapping yet: ${unmapped.join(', ')}`);
    const morphs = morphNames(vrm.scene);
    const has: AvatarFace = {
      morph: (m) => morphs.has(m),
      expression: (e) => vrm.expressionManager?.getExpression(e) != null,
    };
    const unknown = findUnknownTargets(mapping, has);
    this.faceMapping = keepKnownTargets(mapping, has);
    if (unknown.length > 0) warnings.push(`Face file names things this avatar lacks: ${unknown.join(', ')}`);
    for (const w of warnings) console.warn(`[face] ${w}`);
    return { vrmVersion: metaVersionOf(vrm) === '0' ? '0.x' : '1.0', warnings };
  }

  get playing(): boolean {
    return this.player.playing;
  }

  /** Index of the frame on show, or null when nothing plays. */
  get frame(): number | null {
    return this.player.frame;
  }

  set loop(loop: boolean) {
    this.player.loop = loop;
  }

  play(motion: Motion & FaceMotion, options: { loop?: boolean } = {}): void {
    this.face = motion;
    this.player.play(motion, options);
  }

  stop(): void {
    this.player.stop();
  }

  /** Warns about anything `motion` asks of the face that this avatar can't show. */
  faceWarnings(motion: FaceMotion): string[] {
    const unmapped = findUnmappedFace(this.faceMapping, motion);
    if (unmapped.length === 0) return [];
    const warning = `This avatar can't show: ${unmapped.join(', ')}. Add them to its face file.`;
    console.warn(`[face] ${warning}`);
    return [warning];
  }
}
