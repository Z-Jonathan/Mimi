/** The most letters the landing page spells. */
export const MAX_LETTERS = 16;

/** What stands for a short pause, between the parts of a name. */
export const GAP = ' ';

/** `items` holds the letters A-Z in order, with a `GAP` between the parts of a name. */
export type Spelled = { items: readonly string[]; problem?: undefined } | { items?: undefined; problem: string };

const APOSTROPHES = /^['’‘ʼ`´]$/;
const GAPS = /^[\s\-‐‑‒–—]$/;
/** Latin letters that Unicode doesn't take apart into a base letter and an accent. */
const BASE_LETTERS: Readonly<Record<string, string>> = {
  ß: 'SS', ẞ: 'SS', æ: 'AE', œ: 'OE', ø: 'O', ł: 'L', đ: 'D', ð: 'D', þ: 'TH', ħ: 'H', ı: 'I', ŋ: 'NG',
};

/** The letters A-Z for one character as the reader sees it, or null if it has none. */
function baseLetters(character: string): string | null {
  const plain = character.normalize('NFD').replace(/\p{M}/gu, '');
  const letters = (BASE_LETTERS[plain.toLowerCase()] ?? plain).toUpperCase();
  return /^[A-Z]+$/.test(letters) ? letters : null;
}

/** Turns what someone typed into letters to spell, or into a message that says what to change. */
export function toSpelling(text: string): Spelled {
  const items: string[] = [];
  const unsupported = new Set<string>();
  // Whole characters, so that an emoji made of several code points is named once.
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)) {
    if (APOSTROPHES.test(segment)) continue;
    if (GAPS.test(segment)) {
      if (items.length > 0 && items.at(-1) !== GAP) items.push(GAP);
      continue;
    }
    const letters = baseLetters(segment);
    if (letters) items.push(...letters);
    else unsupported.add(segment);
  }
  if (items.at(-1) === GAP) items.pop();

  if (unsupported.size > 0) {
    const [first, second, third] = unsupported;
    const named = [first, second, third].filter((c) => c !== undefined).join(' ');
    return { problem: `This hand only spells the letters A to Z, so it can’t do ${named}${unsupported.size > 3 ? ' …' : ''}` };
  }
  if (items.length === 0) return { problem: 'Type a name first, using the letters A to Z.' };
  const count = items.filter((item) => item !== GAP).length;
  if (count > MAX_LETTERS) return { problem: `That’s ${count} letters. Please use ${MAX_LETTERS} or fewer.` };
  return { items };
}
