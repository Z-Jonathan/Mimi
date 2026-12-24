import { letterGloss, lettersOf } from './fingerspell';
import { ClipError, parseClip, type Clip } from './clip';

export async function loadClip(url: string): Promise<Clip> {
  const res = await fetch(url);
  if (!res.ok) throw new ClipError(`Could not load the clip ${url} (HTTP ${res.status}).`);
  try {
    return parseClip(await res.json());
  } catch (err) {
    throw new ClipError(`${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The glosses of every sign in the dictionary (fingerspelling letters not included). */
export async function loadSignList(): Promise<string[]> {
  const url = '/signs.json';
  const res = await fetch(url);
  if (!res.ok) throw new ClipError(`Could not load the sign list ${url} (HTTP ${res.status}).`);
  const json: unknown = await res.json();
  if (!Array.isArray(json) || !json.every((g) => typeof g === 'string')) {
    throw new ClipError(`${url} must be a list of glosses`);
  }
  return json;
}

const letterClips = new Map<string, Clip>();

/** Loads the clips needed to fingerspell `word`. Each letter is fetched once. */
export async function loadLetterClips(word: string): Promise<ReadonlyMap<string, Clip>> {
  const needed = [...new Set(lettersOf(word).map(letterGloss))].filter((g) => !letterClips.has(g));
  await Promise.all(
    needed.map(async (gloss) => letterClips.set(gloss, await loadClip(`/clips/${gloss}.json`))),
  );
  return letterClips;
}
