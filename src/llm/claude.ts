import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-sonnet-5-5';

/** A call to Claude that failed or stopped early. The message is meant for the user. */
export class ClaudeError extends Error {
  override name = 'ClaudeError';
}

/** Talks to the dev-server proxy (vite.config.ts), which puts in the real key. */
export function proxyClient(): Anthropic {
  return new Anthropic({
    baseURL: new URL('/api/anthropic', location.href).href,
    apiKey: 'set-by-the-proxy',
    // Safe only because the browser never holds a real key.
    dangerouslyAllowBrowser: true,
  });
}

function explain(err: unknown): unknown {
  if (err instanceof Anthropic.AuthenticationError) {
    return new ClaudeError('The Claude API refused the key. Set ANTHROPIC_API_KEY in .env, then restart the dev server.');
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new ClaudeError(`Claude is not available here. It only works under "npm run dev". (${err.message})`);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new ClaudeError('The Claude API is rate limiting requests. Try again in a minute.');
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new ClaudeError('Could not reach the Claude API. Is the dev server running?');
  }
  if (err instanceof Anthropic.APIError) return new ClaudeError(`The Claude API returned an error: ${err.message}`);
  return err;
}

export interface Question {
  system: string;
  text: string;
  outputConfig: Anthropic.OutputConfig;
  /** What to tell the user when Claude stops without a complete answer. */
  errors: { refused: string; tooLong: string };
}

/** Sends one message and returns the text of the complete answer. Throws a ClaudeError otherwise. */
export async function askClaude(client: Anthropic, question: Question): Promise<string> {
  const response = await client.messages
    .create({
      model: MODEL,
      max_tokens: 16000,
      system: question.system,
      messages: [{ role: 'user', content: question.text }],
      output_config: question.outputConfig,
    })
    .catch((err: unknown) => {
      throw explain(err);
    });

  // Any other stop reason can leave the answer missing or cut short.
  if (response.stop_reason === 'refusal') throw new ClaudeError(question.errors.refused);
  if (response.stop_reason === 'max_tokens') throw new ClaudeError(question.errors.tooLong);
  if (response.stop_reason !== 'end_turn') {
    throw new ClaudeError(`Claude stopped early (${response.stop_reason}).`);
  }
  return response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}
