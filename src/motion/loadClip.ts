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
