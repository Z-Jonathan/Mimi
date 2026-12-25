import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { textToGloss } from './textToGloss';

const DICTIONARY = ['COFFEE', 'WANT', 'YOU'];
const GLOSS = {
  signs: [{ gloss: 'YOU', en: 'you' }, { gloss: 'WANT', en: 'want' }],
  face: [{ type: 'yes-no-question', from: 0, to: 1 }],
};

/** The real SDK with a fake network. */
function fakeClient(body: unknown, status = 200) {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
  return { fetch, client: new Anthropic({ apiKey: 'test', baseURL: 'http://test.invalid', maxRetries: 0, fetch }) };
}

const message = (text: string, stop_reason = 'end_turn') => ({
  type: 'message',
  role: 'assistant',
  stop_reason,
  content: [{ type: 'thinking', thinking: '', signature: 'x' }, ...(text ? [{ type: 'text', text }] : [])],
});

describe('textToGloss', () => {
  it('sends the text, the dictionary and the schema, and returns the gloss', async () => {
    const { fetch, client } = fakeClient(message(JSON.stringify({ sentences: [GLOSS] })));
    expect(await textToGloss('Do you want some?', DICTIONARY, client)).toEqual([GLOSS]);

    const request = JSON.parse(fetch.mock.calls[0]![1]!.body as string);
    expect(request.model).toBe('claude-sonnet-5-5');
    expect(request.messages).toEqual([{ role: 'user', content: 'Do you want some?' }]);
    expect(request.system).toContain('COFFEE, WANT, YOU');
    expect(request.output_config.format.type).toBe('json_schema');
  });

  it('validates the output against the dictionary', async () => {
    const { client } = fakeClient(message(JSON.stringify({ sentences: [{ signs: [{ gloss: 'IX-1', en: 'I' }], face: [] }] })));
    await expect(textToGloss('I', DICTIONARY, client)).rejects.toThrow(/IX-1/);
  });

  it.each([
    ['refusal', /declined/],
    ['max_tokens', /too long/],
    ['schema_enforcement_failed', /stopped early/],
  ])('treats the stop reason %s as an error, even with usable output', async (reason, expected) => {
    const { client } = fakeClient(message(JSON.stringify({ sentences: [GLOSS] }), reason));
    await expect(textToGloss('Hi', DICTIONARY, client)).rejects.toThrow(expected);
  });

  it.each(['', '{"sentences": ['])('refuses the output %j', async (text) => {
    await expect(textToGloss('Hi', DICTIONARY, fakeClient(message(text)).client)).rejects.toThrow(/wrong format/);
  });

  it.each([
    [401, /ANTHROPIC_API_KEY/],
    [404, /npm run dev/],
    [429, /rate limiting/],
    [500, /returned an error/],
  ])('explains HTTP %i', async (status, expected) => {
    const { client } = fakeClient({ type: 'error', error: { type: 'x', message: 'no' } }, status);
    await expect(textToGloss('Hi', DICTIONARY, client)).rejects.toThrow(expected);
  });

  it('does not call the API for empty text', async () => {
    const { fetch, client } = fakeClient({});
    await expect(textToGloss('  ', DICTIONARY, client)).rejects.toThrow(/Type something/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
