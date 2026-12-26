import type { Pose } from '../avatar/restPose';
import type { FaceFrame } from '../motion/clip';

/** What a signer sees: poses, face weights, and which frames are the sign. */
export interface Seen {
  frames: readonly Pose[];
  face?: readonly FaceFrame[];
  in: number;
  out: number;
}

/**
 * A hash of the motion, so that a review can't be applied to a clip that has
 * changed since. Review fields and notes don't count.
 *
 * tools/apply_reviews.py computes the same hash: change both together. It is
 * SHA-256 over the names (one per line, "#" starts a frame, bones sorted), then
 * a zero byte, then every number in the same order as a little-endian float64.
 */
export async function fingerprint(motion: Seen): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Open this page over https or on localhost: reviews need it.');
  const names: string[] = [];
  const numbers: number[] = [motion.in, motion.out];
  for (const frame of [...motion.frames, ...(motion.face ?? [])]) {
    names.push('#');
    for (const [name, value] of Object.entries(frame).sort(([a], [b]) => (a < b ? -1 : 1))) {
      names.push(name);
      numbers.push(...(Array.isArray(value) ? value : [value]));
    }
  }
  const text = new TextEncoder().encode(`${names.join('\n')}\0`);
  const bytes = new Uint8Array(text.length + numbers.length * 8);
  bytes.set(text);
  const view = new DataView(bytes.buffer, text.length);
  numbers.forEach((n, i) => view.setFloat64(i * 8, n, true));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}
