import Anthropic from '@anthropic-ai/sdk';
import { vi } from 'vitest';

/** For tests: the real SDK with a fake network. */
export function fakeClient(body: unknown, status = 200) {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
  return { fetch, client: new Anthropic({ apiKey: 'test', baseURL: 'http://test.invalid', maxRetries: 0, fetch }) };
}

/** For tests: an API response with this text. */
export const message = (text: string, stop_reason = 'end_turn') => ({
  type: 'message',
  role: 'assistant',
  stop_reason,
  content: [{ type: 'thinking', thinking: '', signature: 'x' }, ...(text ? [{ type: 'text', text }] : [])],
});
