import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import type { Mesh, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { findMissingFingerBones } from './bones';
import type { FaceWeights } from './faceGrammar';
import { parseFaceMapping, type FaceMapping } from './faceMapping';
import { REST_POSE, toModelSpace, type Pose } from './restPose';

export class AvatarLoadError extends Error {
  override name = 'AvatarLoadError';
}

const AVATAR_NAME = /^[A-Za-z0-9_-]+$/;

export function avatarUrls(name: string): { model: string; face: string } {
  if (!AVATAR_NAME.test(name)) throw new AvatarLoadError(`invalid avatar name "${name}"`);
  return { model: `/avatars/${name}.vrm`, face: `/avatars/${name}.face.json` };
}

export async function loadAvatar(url: string): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));

  let gltf;
  try {
    gltf = await loader.loadAsync(url);
  } catch (err) {
    throw new AvatarLoadError(
      `Could not load the avatar from ${url}. Put the .vrm file in public/avatars/. (${String(err)})`,
    );
  }

  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new AvatarLoadError(`${url} is a glTF file but not a VRM model.`);

  const missing = findMissingFingerBones((name) => vrm.humanoid.getRawBoneNode(name) !== null);
  if (missing.length > 0) {
    throw new AvatarLoadError(
      `This avatar can't sign: it is missing ${missing.length} required finger bone(s): ${missing.join(', ')}.`,
    );
  }

  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((obj) => {
    obj.frustumCulled = false;
  });
  return vrm;
}

export async function loadFaceMapping(url: string): Promise<FaceMapping> {
  const res = await fetch(url);
  if (!res.ok) throw new AvatarLoadError(`Could not load the face file ${url} (HTTP ${res.status}).`);
  return parseFaceMapping(await res.json());
}

export function metaVersionOf(vrm: VRM): '0' | '1' {
  return vrm.meta.metaVersion === '0' ? '0' : '1';
}

/** Sets the normalized humanoid to the T-pose, then applies `pose` on top. */
export function setPose(vrm: VRM, pose: Pose): void {
  vrm.humanoid.resetNormalizedPose();
  const version = metaVersionOf(vrm);
  for (const [name, q] of Object.entries(pose) as [keyof Pose, Pose[keyof Pose]][]) {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    if (node && q) node.quaternion.fromArray(toModelSpace(q, version));
  }
}

export function setRestPose(vrm: VRM): void {
  setPose(vrm, REST_POSE);
}

/**
 * Updates the avatar for this display frame, with `face` on it. Morphs are set
 * after the update, because three-vrm resets the ones its expressions use.
 */
export function updateAvatar(vrm: VRM, face: FaceWeights, delta: number): void {
  for (const [name, weight] of face.expressions) vrm.expressionManager?.setValue(name, weight);
  vrm.update(delta);
  vrm.scene.traverse((obj) => {
    const { morphTargetDictionary: dict, morphTargetInfluences: influences } = obj as Mesh;
    if (!dict || !influences) return;
    for (const [name, weight] of face.morphs) {
      const index = dict[name];
      if (index !== undefined) influences[index] = weight;
    }
  });
}

/** Every morph target name on the avatar's meshes. */
export function morphNames(root: Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((obj) => {
    const dict = (obj as Mesh).morphTargetDictionary;
    if (dict) for (const name of Object.keys(dict)) names.add(name);
  });
  return names;
}
