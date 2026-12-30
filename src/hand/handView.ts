import {
  AmbientLight,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  InstancedMesh,
  LatheGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { BONES, FINGERS, firstPoint, POINT_COUNT, toPoints, type Finger, type Rotations } from './rig';

/** The page's dark ground, a warm white, and clay for the thumb. */
const GROUND = '#0d0d0d';
const HAND = '#f6eee3';
const THUMB = '#e8a07c';
/** Neighbouring fingers differ slightly in brightness. */
const SHADE: Readonly<Record<Finger, number>> = { thumb: 1, index: 1, middle: 0.8, ring: 0.94, little: 0.76 };

const JOINT_RADIUS = 0.075;
const TIP_RADIUS = 0.066;
const PALM_RADIUS = 0.022;
/** Every part has a dark edge this wide, so that a finger stands out from what is behind it. */
const EDGE = 0.02;
const MAX_PIXEL_RATIO = 2;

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
  private readonly fog = new Fog(GROUND);
  private readonly rods: Rod[] = [];
  private readonly joints: InstancedMesh;
  private readonly jointEdges: InstancedMesh;
  private readonly palm: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly edgeMaterial = new MeshBasicMaterial({ color: GROUND, side: BackSide, fog: false });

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
        this.addRod(first, first + 1, length, 0.062 - i * 0.006, 0.056 - i * 0.006, material);
      });
    }
    const palmMaterial = this.material(new Color(HAND).multiplyScalar(0.5));
    const rest = this.restPoints();
    for (const [from, to] of PALM_LINES) {
      this.addRod(from, to, rest[from]!.distanceTo(rest[to]!), PALM_RADIUS, PALM_RADIUS, palmMaterial);
    }

    this.joints = new InstancedMesh(new SphereGeometry(1, 24, 16), this.material(new Color('white')), POINT_COUNT);
    this.jointEdges = new InstancedMesh(new SphereGeometry(1, 24, 16), this.edgeMaterial, POINT_COUNT);
    for (let i = 0; i < POINT_COUNT; i++) {
      this.joints.setColorAt(i, i === 0 ? new Color(HAND) : this.colorOf(FINGERS[Math.floor((i - 1) / 4)]!));
    }
    // The points move, and three.js would otherwise remember their first bounds.
    this.joints.frustumCulled = false;
    this.jointEdges.frustumCulled = false;

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(PALM_CORNERS.length * 3), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
    this.palm = new Mesh(
      geometry,
      new MeshBasicMaterial({ color: HAND, transparent: true, opacity: 0.1, side: DoubleSide, depthWrite: false }),
    );
    this.palm.frustumCulled = false;
    this.scene.add(this.jointEdges, this.joints, this.palm);

    this.resetCamera();
    this.resize();
  }

  /** Looks at the hand from straight in front, as someone facing the signer. */
  resetCamera(): void {
    this.camera.position.copy(HAND_CENTER).add(new Vector3(0, 0, CAMERA_DISTANCE));
    this.camera.lookAt(HAND_CENTER);
  }

  setHand(rotations: Rotations): void {
    const points = toPoints(rotations);
    for (const { group, from, to } of this.rods) {
      group.position.copy(points[from]!);
      group.quaternion.setFromUnitVectors(UP, points[to]!.clone().sub(points[from]!).normalize());
    }
    const matrix = new Matrix4();
    points.forEach((point, i) => {
      const radius = i > 0 && i % 4 === 0 ? TIP_RADIUS : JOINT_RADIUS;
      this.joints.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(point));
      const edge = radius + EDGE;
      this.jointEdges.setMatrixAt(i, matrix.makeScale(edge, edge, edge).setPosition(point));
    });
    this.joints.instanceMatrix.needsUpdate = true;
    this.jointEdges.instanceMatrix.needsUpdate = true;
    const corners = this.palm.geometry.getAttribute('position');
    PALM_CORNERS.forEach((p, i) => corners.setXYZ(i, points[p]!.x, points[p]!.y, points[p]!.z));
    corners.needsUpdate = true;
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
  }

  render(): void {
    // Parts farther from the viewer are darker.
    const distance = this.camera.position.distanceTo(HAND_CENTER);
    this.fog.near = distance - 0.3;
    this.fog.far = distance + 1.9;
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      (object.material as MeshBasicMaterial | MeshStandardMaterial).dispose();
    });
    this.joints.dispose();
    this.jointEdges.dispose();
    this.renderer.dispose();
  }

  private colorOf(finger: Finger): Color {
    return new Color(finger === 'thumb' ? THUMB : HAND).multiplyScalar(SHADE[finger]);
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
