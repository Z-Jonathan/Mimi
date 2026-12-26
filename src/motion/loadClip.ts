import type { Gloss } from '../gloss/gloss';
import { ClipError, parseClip, type Clip } from './clip';
import { letterGloss, lettersOf } from './fingerspell';
import { missingSignsError } from './sequencer';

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

const cache = new Map<string, Clip>();

/** Fetches each clip once. The returned map may hold other clips too. */
export async function loadClips(glosses: readonly string[]): Promise<ReadonlyMap<string, Clip>> {
  const needed = [...new Set(glosses)].filter((g) => !cache.has(g));
  await Promise.all(needed.map(async (gloss) => cache.set(gloss, await loadClip(`/clips/${gloss}.json`))));
  return cache;
}

/** Loads the clips needed to fingerspell `word`. */
export async function loadLetterClips(word: string): Promise<ReadonlyMap<string, Clip>> {
  return loadClips(lettersOf(word).map(letterGloss));
}

/** Loads the clips needed to sign `sentences`. Throws if any sign isn't in the dictionary. */
export async function loadSentenceClips(sentences: readonly Gloss[]): Promise<ReadonlyMap<string, Clip>> {
  const signs: string[] = [];
  const letters: string[] = [];
  for (const entry of sentences.flatMap((s) => s.signs)) {
    if ('fs' in entry) letters.push(...lettersOf(entry.fs).map(letterGloss));
    else signs.push(entry.gloss);
  }
  const known = new Set(await loadSignList());
  const missing = signs.filter((g) => !known.has(g));
  if (missing.length > 0) throw missingSignsError(missing);
  return loadClips([...signs, ...letters]);
}
