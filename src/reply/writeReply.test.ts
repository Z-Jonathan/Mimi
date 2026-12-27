import { describe, expect, it } from 'vitest';
import { fakeClient, message } from '../llm/fakeClaude';
import { REPLY_PROMPT } from './prompt';
import { writeReply } from './writeReply';

describe('writeReply', () => {
  it('sends the message with the reply prompt, and returns the reply as plain text', async () => {
    const { fetch, client } = fakeClient(message(' Yes, please.\n'));
    expect(await writeReply('Do you want coffee?', client)).toBe('Yes, please.');

    const request = JSON.parse(fetch.mock.calls[0]![1]!.body as string);
    expect(request.messages).toEqual([{ role: 'user', content: 'Do you want coffee?' }]);
    expect(request.system).toBe(REPLY_PROMPT);
    expect(request.output_config.format).toBeUndefined();
  });

  it.each([
    ['refusal', /declined to reply/],
    ['max_tokens', /cut off/],
    ['pause_turn', /stopped early/],
  ])('treats the stop reason %s as an error, even with some text', async (reason, expected) => {
    await expect(writeReply('Hi', fakeClient(message('Hello', reason)).client)).rejects.toThrow(expected);
  });

  it.each(['', ' \n'])('refuses the empty reply %j', async (text) => {
    await expect(writeReply('Hi', fakeClient(message(text)).client)).rejects.toThrow(/empty/);
  });

  it('explains API errors', async () => {
    const { client } = fakeClient({ type: 'error', error: { type: 'x', message: 'no' } }, 401);
    await expect(writeReply('Hi', client)).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });

  it('does not call the API for an empty message', async () => {
    const { fetch, client } = fakeClient({});
    await expect(writeReply('  ', client)).rejects.toThrow(/Type a message/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
