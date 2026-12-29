import { afterEach, describe, expect, it, vi } from 'vitest';
import { addLetter, addSpace, deleteLast, MessageBox } from './messageBox';

describe('editing the text', () => {
  it('puts a space before a new word only', () => {
    expect(addLetter('', { letter: 'H', startsWord: true })).toBe('H');
    expect(addLetter('H', { letter: 'I', startsWord: false })).toBe('HI');
    expect(addLetter('HI', { letter: 'M', startsWord: true })).toBe('HI M');
    expect(addLetter('HI ', { letter: 'M', startsWord: true })).toBe('HI M');
  });

  it('never adds a leading or a second space', () => {
    expect(addSpace('')).toBe('');
    expect(addSpace('HI')).toBe('HI ');
    expect(addSpace('HI ')).toBe('HI ');
  });

  it('deletes one whole character', () => {
    expect(deleteLast('HI')).toBe('H');
    expect(deleteLast('H👋')).toBe('H');
    expect(deleteLast('')).toBe('');
  });
});

describe('MessageBox', () => {
  afterEach(() => vi.unstubAllGlobals());

  function setUp(value: string, focused = false) {
    const input = Object.assign(new EventTarget(), {
      value,
      selectionStart: 0,
      selectionEnd: 0,
      setSelectionRange: vi.fn(),
    });
    vi.stubGlobal('document', { activeElement: focused ? input : null });
    return { input, box: new MessageBox(input as unknown as HTMLInputElement) };
  }
  const letter = (l: string, startsWord = false) => ({ letter: l, startsWord });

  it('replaces the example, then adds to the message', () => {
    const { input, box } = setUp('Do you want coffee?');
    box.spell(letter('H', true));
    box.spell(letter('I'));
    expect(input.value).toBe('HI');
  });

  it('keeps what the user typed', () => {
    const { input, box } = setUp('example');
    input.value = 'My name is';
    input.dispatchEvent(new Event('input'));
    box.spell(letter('A', true));
    expect(input.value).toBe('My name is A');
  });

  it('keeps a sent message until the next one is spelled', () => {
    const { input, box } = setUp('');
    box.spell(letter('A', true));
    box.markSent();
    expect(input.value).toBe('A');
    box.spell(letter('B', true));
    expect(input.value).toBe('B');
  });

  it('leaves the cursor where the user is correcting', () => {
    const { input, box } = setUp('CAT', true);
    input.dispatchEvent(new Event('input'));
    box.spell(letter('S'));
    expect(input.value).toBe('CATS');
    expect(input.setSelectionRange).toHaveBeenCalledWith(0, 0);
  });
});
