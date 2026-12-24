import { BROW_TAGS, isFaceTag, type FaceTag } from '../gloss/faceTags';

/** One thing a face tag or ARKit name drives on a specific avatar. */
export type FaceTarget =
  | { morph: string; weight: number }
  | { expression: string; weight: number };

/** Contents of public/avatars/<name>.face.json (PLAN.md, Avatar face mapping). */
export interface FaceMapping {
  avatar: string;
  tags: Partial<Record<FaceTag, FaceTarget[]>>;
  arkit: Record<string, FaceTarget[]>;
}

export class FaceMappingError extends Error {
  override name = 'FaceMappingError';
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseTargets(value: unknown, path: string): FaceTarget[] {
  if (!Array.isArray(value)) throw new FaceMappingError(`${path} must be an array`);
  return value.map((t, i) => {
    const at = `${path}[${i}]`;
    if (!isObject(t)) throw new FaceMappingError(`${at} must be an object`);
    const { morph, expression, weight } = t;
    if (typeof weight !== 'number' || !(weight >= 0 && weight <= 1)) {
      throw new FaceMappingError(`${at}.weight must be a number from 0 to 1`);
    }
    const hasMorph = typeof morph === 'string' && morph.length > 0;
    const hasExpression = typeof expression === 'string' && expression.length > 0;
    if (hasMorph === hasExpression) {
      throw new FaceMappingError(`${at} needs exactly one of "morph" or "expression"`);
    }
    return hasMorph ? { morph: morph as string, weight } : { expression: expression as string, weight };
  });
}

export function parseFaceMapping(json: unknown): FaceMapping {
  if (!isObject(json)) throw new FaceMappingError('face file must be a JSON object');
  const { avatar, tags, arkit } = json;
  if (typeof avatar !== 'string' || avatar.length === 0) {
    throw new FaceMappingError('"avatar" must be a non-empty string');
  }
  if (!isObject(tags)) throw new FaceMappingError('"tags" must be an object');
  if (!isObject(arkit)) throw new FaceMappingError('"arkit" must be an object');

  const parsedTags: FaceMapping['tags'] = {};
  for (const [tag, targets] of Object.entries(tags)) {
    if (!isFaceTag(tag)) throw new FaceMappingError(`unknown face tag "${tag}" in "tags"`);
    parsedTags[tag] = parseTargets(targets, `tags.${tag}`);
  }
  const parsedArkit: FaceMapping['arkit'] = {};
  for (const [name, targets] of Object.entries(arkit)) {
    parsedArkit[name] = parseTargets(targets, `arkit.${name}`);
  }
  return { avatar, tags: parsedTags, arkit: parsedArkit };
}

/** Brow tags with no targets yet. These must be reported, never silently skipped. */
export function findUnmappedTags(mapping: FaceMapping): FaceTag[] {
  return BROW_TAGS.filter((tag) => (mapping.tags[tag]?.length ?? 0) === 0);
}

/** Targets that name a morph or expression the loaded avatar doesn't have. */
export function findUnknownTargets(
  mapping: FaceMapping,
  has: { morph: (name: string) => boolean; expression: (name: string) => boolean },
): string[] {
  const unknown = new Set<string>();
  const all = [...Object.values(mapping.tags), ...Object.values(mapping.arkit)];
  for (const targets of all) {
    for (const t of targets ?? []) {
      if ('morph' in t && !has.morph(t.morph)) unknown.add(`morph "${t.morph}"`);
      if ('expression' in t && !has.expression(t.expression)) unknown.add(`expression "${t.expression}"`);
    }
  }
  return [...unknown];
}
