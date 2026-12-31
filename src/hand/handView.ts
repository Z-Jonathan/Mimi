import {
  AmbientLight,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CurvePath,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  InstancedMesh,
  LatheGeometry,
  MathUtils,
  LineCurve3,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { BONES, FINGERS, firstPoint, POINT_COUNT, toPoints, type Finger, type Rotations } from './rig';

/** The hand's colors, from src/theme.css. */
const themeColor = (name: string): Color =>
  new Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());

/** Neighbouring fingers differ slightly in brightness. */
const SHADE: Readonly<Record<Finger, number>> = { thumb: 1, index: 1, middle: 0.8, ring: 0.94, little: 0.76 };

/** Larger than any bone with its edge, so the edges don't show through the joints. */
const JOINT_RADIUS = 0.079;
const TIP_RADIUS = 0.066;
const PALM_RADIUS = 0.022;
const PALM_OPACITY = 0.1;
/** Every part has a dark edge this wide, so that a finger stands out from what is behind it. */
const EDGE = 0.016;
const MAX_PIXEL_RATIO = 2;

/** A soft halo behind every joint, in palm lengths. It lies behind the whole hand, so it never blurs a finger. */
const GLOW = { size: 1.1, opacity: 0.05, behind: 1.3 };

/** The points that gather into the hand when the page loads. */
const DUST = { count: 260, size: 0.05, spread: 1.15 };
/** Shares of the assembly: the points arrive one after another, then the bones grow between the joints. */
const ARRIVE = 0.45;
const GROW_FROM = 0.55;

/** The middle of the upright hand. */
export const HAND_CENTER = new Vector3(0.12, 0.98, 0.1);
export const CAMERA_DISTANCE = 6.9;
/** Of the shorter side of the picture, in degrees. */
export const FIELD_OF_VIEW = 22;

const UP = new Vector3(0, 1, 0);
const PALM_LINES: readonly (readonly [number, number])[] = [[0, 1], [0, 5], [5, 9], [9, 13], [13, 17], [0, 17]];
const PALM_CORNERS = [0, 1, 5, 9, 13, 17] as const;

/** A rod from the origin up to `length`, with round ends of different sizes. */
function taperedCapsule(length: number, from: number, to: number): LatheGeometry {
  const steps = 8;
  const profile: Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps - 1) * (Math.PI / 2);
    profile.push(new Vector2(Math.cos(angle) * from, Math.sin(angle) * from));
  }
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * (Math.PI / 2);
    profile.push(new Vector2(Math.cos(angle) * to, length + Math.sin(angle) * to));
  }
  return new LatheGeometry(profile, 20);
}

/** A white dot that fades to nothing at its rim. */
function dotTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgb(255 255 255 / 1)');
  gradient.addColorStop(0.5, 'rgb(255 255 255 / 0.35)');
  gradient.addColorStop(1, 'rgb(255 255 255 / 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

/** The arrow that shows how J and Z move, for people who asked for less motion. In palm lengths. */
const ARROW = { radius: 0.022, edge: 0.02, head: 0.2, headRadius: 0.085 };

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const clamp01 = (t: number): number => Math.min(Math.max(t, 0), 1);

/** One of the points that gather into the hand. */
interface Grain {
  start: Vector3;
  /** The bone it ends up on, and how far along. */
  rod: Rod;
  along: number;
  /** 0–1: when it sets off. */
  delay: number;
}

const scatter = (): Vector3 =>
  new Vector3().randomDirection().multiplyScalar(DUST.spread * Math.cbrt(Math.random())).add(HAND_CENTER);

interface Rod {
  group: Group;
  from: number;
  to: number;
}

/** Draws the hand on a canvas. It knows nothing about letters or timing: give it rotations, then call `render`. */
export class HandView {
  readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 40);

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly colors = { hand: themeColor('--hand'), thumb: themeColor('--hand-thumb'), edge: themeColor('--hand-edge') };
  private readonly fog = new Fog(this.colors.edge);
  private readonly rods: Rod[] = [];
  private readonly joints: InstancedMesh;
  private readonly jointEdges: InstancedMesh;
  private readonly palm: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly edgeMaterial = new MeshBasicMaterial({ color: this.colors.edge, side: BackSide, fog: false });
  private readonly dot = dotTexture();
  private readonly glow: Points<BufferGeometry, PointsMaterial>;
  private readonly arrow = new Group();
  /** Transparent only so that three.js draws them after the hand. */
  private readonly arrowEdge = new MeshBasicMaterial({ color: this.colors.edge, transparent: true, depthTest: false, fog: false });
  private readonly arrowFill = new MeshBasicMaterial({ color: this.colors.thumb, transparent: true, depthTest: false, fog: false });
  private points: Vector3[] = [];
  private dust: { cloud: Points<BufferGeometry, PointsMaterial>; grains: Grain[]; jointStarts: Vector3[] } | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.scene.fog = this.fog;
    this.scene.add(new AmbientLight(0xffffff, 1.1));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(-1.5, 3, 4);
    this.scene.add(key);

    for (const finger of FINGERS) {
      const material = this.material(this.colorOf(finger));
      BONES[finger].lengths.forEach((length, i) => {
        const first = firstPoint(finger) + i;
        this.addRod(first, first + 1, length, 0.055 - i * 0.005, 0.05 - i * 0.005, material);
      });
    }
    const palmMaterial = this.material(this.colors.hand.clone().multiplyScalar(0.5));
    const rest = this.restPoints();
    for (const [from, to] of PALM_LINES) {
      this.addRod(from, to, rest[from]!.distanceTo(rest[to]!), PALM_RADIUS, PALM_RADIUS, palmMaterial);
    }

    this.joints = new InstancedMesh(new SphereGeometry(1, 24, 16), this.material(new Color('white')), POINT_COUNT);
    this.jointEdges = new InstancedMesh(new SphereGeometry(1, 24, 16), this.edgeMaterial, POINT_COUNT);
    for (let i = 0; i < POINT_COUNT; i++) {
      this.joints.setColorAt(i, i === 0 ? this.colors.hand : this.colorOf(FINGERS[Math.floor((i - 1) / 4)]!));
    }
    // The points move, and three.js would otherwise remember their first bounds.
    this.joints.frustumCulled = false;
    this.jointEdges.frustumCulled = false;

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(PALM_CORNERS.length * 3), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
    this.palm = new Mesh(
      geometry,
      new MeshBasicMaterial({ color: this.colors.hand, transparent: true, opacity: PALM_OPACITY, side: DoubleSide, depthWrite: false }),
    );
    this.palm.frustumCulled = false;
    this.glow = this.cloud(POINT_COUNT, GLOW.size, GLOW.opacity);
    this.glow.renderOrder = -1;
    this.scene.add(this.glow, this.jointEdges, this.joints, this.palm, this.arrow);

    this.resetCamera();
    this.resize();
  }

  /** Looks at the hand from straight in front, as someone facing the signer. */
  resetCamera(): void {
    this.turnCamera(0, 0);
  }

  /** Moves the camera around the hand, in degrees: to the viewer's right, and up. */
  turnCamera(right: number, up: number): void {
    const [yaw, pitch] = [MathUtils.degToRad(right), MathUtils.degToRad(up)];
    this.camera.position
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(CAMERA_DISTANCE)
      .add(HAND_CENTER);
    this.camera.lookAt(HAND_CENTER);
  }

  /**
   * Shows the hand `progress` (0–1) of the way from scattered points to whole.
   * Call it after `setHand`. The points are thrown away once it reaches 1.
   */
  assemble(progress: number): void {
    if (!this.dust) {
      this.dust = this.scatterDust();
      this.sizePoints();
    }
    const dust = this.dust;
    const arrived = (delay: number): number => easeOut(clamp01((progress - delay * (1 - ARRIVE - 0.2)) / ARRIVE));
    const grown = easeOut(clamp01((progress - GROW_FROM) / (1 - GROW_FROM)));

    this.placeJoints(this.points.map((p, i) => dust.jointStarts[i]!.clone().lerp(p, arrived(i / POINT_COUNT))), 0.4 + 0.6 * grown);
    for (const { group } of this.rods) {
      group.visible = grown > 0;
      group.scale.set(1, Math.max(grown, 0.001), 1);
    }
    this.palm.material.opacity = PALM_OPACITY * grown;
    this.glow.material.opacity = GLOW.opacity * grown;

    const positions = dust.cloud.geometry.getAttribute('position');
    dust.grains.forEach(({ start, rod, along, delay }, i) => {
      const end = this.points[rod.from]!.clone().lerp(this.points[rod.to]!, along);
      const at = start.clone().lerp(end, arrived(delay));
      positions.setXYZ(i, at.x, at.y, at.z);
    });
    positions.needsUpdate = true;
    dust.cloud.material.opacity = Math.min(clamp01(progress * 8), 1 - grown);

    if (progress >= 1) {
      this.scene.remove(dust.cloud);
      dust.cloud.geometry.dispose();
      dust.cloud.material.dispose();
      this.dust = null;
    }
  }

  /** Draws an arrow along `line` over the hand, or removes it. */
  showArrow(line: readonly Vector3[] | null): void {
    for (const part of this.arrow.children as Mesh[]) part.geometry.dispose();
    this.arrow.clear();
    if (!line) return;
    const end = line.at(-1)!;
    const direction = end.clone().sub(line.at(-2)!).normalize();
    // Straight pieces, so that Z keeps its corners.
    const path = new CurvePath<Vector3>();
    for (let i = 1; i < line.length; i++) path.add(new LineCurve3(line[i - 1]!, line[i]!));
    // The dark edge first. Both are drawn over the hand, so no finger hides the path.
    for (const [material, extra] of [[this.arrowEdge, ARROW.edge], [this.arrowFill, 0]] as const) {
      const shaft = new Mesh(new TubeGeometry(path, 96, ARROW.radius + extra, 10), material);
      const head = new Mesh(new ConeGeometry(ARROW.headRadius + 1.6 * extra, ARROW.head + 3 * extra, 20), material);
      head.quaternion.setFromUnitVectors(UP, direction);
      head.position.copy(end).addScaledVector(direction, ARROW.head / 2);
      shaft.renderOrder = head.renderOrder = extra > 0 ? 1 : 2;
      this.arrow.add(shaft, head);
    }
  }

  setHand(rotations: Rotations): void {
    const points = toPoints(rotations);
    this.points = points;
    for (const { group, from, to } of this.rods) {
      group.position.copy(points[from]!);
      group.quaternion.setFromUnitVectors(UP, points[to]!.clone().sub(points[from]!).normalize());
    }
    this.placeJoints(points);
    const corners = this.palm.geometry.getAttribute('position');
    PALM_CORNERS.forEach((p, i) => corners.setXYZ(i, points[p]!.x, points[p]!.y, points[p]!.z));
    corners.needsUpdate = true;
  }

  private placeJoints(points: readonly Vector3[], scale = 1): void {
    const matrix = new Matrix4();
    points.forEach((point, i) => {
      const radius = (i > 0 && i % 4 === 0 ? TIP_RADIUS : JOINT_RADIUS) * scale;
      this.joints.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(point));
      const edge = radius + EDGE;
      this.jointEdges.setMatrixAt(i, matrix.makeScale(edge, edge, edge).setPosition(point));
    });
    this.joints.instanceMatrix.needsUpdate = true;
    this.jointEdges.instanceMatrix.needsUpdate = true;
  }

  /** three.js sizes points as if the view were 90° wide. This makes `size` a length, like everything else. */
  private sizePoints(): void {
    const scale = 1 / Math.tan(MathUtils.degToRad(this.camera.fov / 2));
    this.glow.material.size = GLOW.size * scale;
    if (this.dust) this.dust.cloud.material.size = DUST.size * scale;
  }

  /** Matches the drawing to the canvas's size on the page. */
  resize(width = this.canvas.clientWidth, height = this.canvas.clientHeight): void {
    if (width === 0 || height === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.camera.aspect = aspect;
    // three.js wants the vertical angle. A narrow picture sees more above and below, so the sides aren't cut off.
    const half = Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2)) / Math.min(aspect, 1);
    this.camera.fov = MathUtils.radToDeg(2 * Math.atan(half));
    this.camera.updateProjectionMatrix();
    this.sizePoints();
  }

  render(): void {
    // Parts farther from the viewer are darker.
    const distance = this.camera.position.distanceTo(HAND_CENTER);
    this.fog.near = distance - 0.3;
    this.fog.far = distance + 1.9;
    const away = HAND_CENTER.clone().sub(this.camera.position).setLength(GLOW.behind);
    const halos = this.glow.geometry.getAttribute('position');
    this.points.forEach((p, i) => halos.setXYZ(i, p.x + away.x, p.y + away.y, p.z + away.z));
    halos.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh || object instanceof Points)) return;
      object.geometry.dispose();
      (object.material as Material).dispose();
    });
    for (const material of [this.arrowEdge, this.arrowFill]) material.dispose();
    this.dot.dispose();
    this.joints.dispose();
    this.jointEdges.dispose();
    this.renderer.dispose();
  }

  private cloud(count: number, size: number, opacity: number): Points<BufferGeometry, PointsMaterial> {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    const cloud = new Points(
      geometry,
      new PointsMaterial({ color: this.colors.hand, map: this.dot, size, opacity, transparent: true, depthWrite: false, fog: false }),
    );
    cloud.frustumCulled = false;
    return cloud;
  }

  private scatterDust(): NonNullable<HandView['dust']> {
    const cloud = this.cloud(DUST.count, DUST.size, 0);
    this.scene.add(cloud);
    const grains = Array.from({ length: DUST.count }, (_, i): Grain => ({
      start: scatter(),
      rod: this.rods[i % this.rods.length]!,
      along: Math.random(),
      delay: Math.random(),
    }));
    return { cloud, grains, jointStarts: Array.from({ length: POINT_COUNT }, scatter) };
  }

  private colorOf(finger: Finger): Color {
    return (finger === 'thumb' ? this.colors.thumb : this.colors.hand).clone().multiplyScalar(SHADE[finger]);
  }

  private material(color: Color): MeshStandardMaterial {
    return new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.12, roughness: 0.6 });
  }

  /** The palm's points never move relative to each other, so any pose gives its lengths. */
  private restPoints(): Vector3[] {
    const points = [new Vector3()];
    for (const finger of FINGERS) points[firstPoint(finger)] = BONES[finger].base;
    return points;
  }

  private addRod(from: number, to: number, length: number, start: number, end: number, material: MeshStandardMaterial): void {
    const group = new Group();
    group.add(new Mesh(taperedCapsule(length, start + EDGE, end + EDGE), this.edgeMaterial));
    group.add(new Mesh(taperedCapsule(length, start, end), material));
    this.scene.add(group);
    this.rods.push({ group, from, to });
  }
}
