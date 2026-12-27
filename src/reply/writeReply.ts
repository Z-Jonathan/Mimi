import type Anthropic from '@anthropic-ai/sdk';
import { askClaude, ClaudeError, proxyClient } from '../llm/claude';
import { REPLY_PROMPT } from './prompt';

/**
 * Writes Mimi's reply to the user's message, both in plain English. Each message
 * stands alone. Throws a ClaudeError if there is no complete reply.
 */
export async function writeReply(message: string, client: Anthropic = proxyClient()): Promise<string> {
  if (message.trim() === '') throw new ClaudeError('Type a message first.');

  const reply = await askClaude(client, {
    system: REPLY_PROMPT,
    text: message,
    // Short replies need little thought, and the user is waiting.
    outputConfig: { effort: 'low' },
    errors: {
      refused: 'Claude declined to reply to this message.',
      tooLong: 'The reply was too long and got cut off. Try again.',
    },
  });
  if (reply.trim() === '') throw new ClaudeError('The reply came back empty. Try again.');
  return reply.trim();
}
