import type { SpelledLetter } from './recognize/speller';

/** Adds a space, unless there is nothing to separate. */
export const addSpace = (text: string): string => (text === '' || /\s$/.test(text) ? text : `${text} `);

export const addLetter = (text: string, { letter, startsWord }: SpelledLetter): string =>
  (startsWord ? addSpace(text) : text) + letter;

/** Removes the last character, whole even if it is an emoji. */
export const deleteLast = (text: string): string => [...text].slice(0, -1).join('');

/**
 * The message being written, by typing or by spelling. It only fills the box:
 * sending is always up to the user.
 */
export class MessageBox {
  /** The text is the example or was already sent, so spelling starts a new message. */
  #finished = true;

  constructor(private readonly input: HTMLInputElement) {
    input.addEventListener('input', () => (this.#finished = false));
  }

  spell(spelled: SpelledLetter): void {
    this.#write(addLetter(this.#finished ? '' : this.input.value, spelled));
  }

  space(): void {
    this.#write(addSpace(this.input.value));
  }

  delete(): void {
    this.#write(deleteLast(this.input.value));
  }

  /** The text stays in the box, in case it has to be sent again. */
  markSent(): void {
    this.#finished = true;
  }

  #write(text: string): void {
    const { input } = this;
    const { selectionStart, selectionEnd } = input;
    // Setting the value moves the cursor to the end. Don't take it from someone who is correcting the text.
    const correcting = document.activeElement === input && selectionStart !== input.value.length;
    input.value = text;
    if (correcting) input.setSelectionRange(selectionStart, selectionEnd);
    this.#finished = false;
  }
}
