import Anthropic from '@anthropic-ai/sdk';
import type { Gloss } from './gloss';
import { GLOSS_SCHEMA, systemPrompt } from './prompt';
import { GlossError, validateGloss } from './validateGloss';

const MODEL = 'claude-sonnet-5-5';

/** Talks to the dev-server proxy (vite.config.ts), which puts in the real key. */
function proxyClient(): Anthropic {
  return new Anthropic({
    baseURL: new URL('/api/anthropic', location.href).href,
    apiKey: 'set-by-the-proxy',
    // Safe only because the browser never holds a real key.
    dangerouslyAllowBrowser: true,
  });
}

function explain(err: unknown): unknown {
  if (err instanceof Anthropic.AuthenticationError) {
    return new GlossError('The Claude API refused the key. Set ANTHROPIC_API_KEY in .env, then restart the dev server.');
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new GlossError(`Translation is not available here. It only works under "npm run dev". (${err.message})`);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new GlossError('The Claude API is rate limiting requests. Try again in a minute.');
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new GlossError('Could not reach the Claude API. Is the dev server running?');
  }
  if (err instanceof Anthropic.APIError) return new GlossError(`The Claude API returned an error: ${err.message}`);
  return err;
}

/**
 * Translates English into ASL gloss, one Gloss per sentence, using the signs in
 * `dictionary`. Throws a GlossError if any part of it can't be signed.
 */
export async function textToGloss(
  text: string,
  dictionary: readonly string[],
  client: Anthropic = proxyClient(),
): Promise<Gloss[]> {
  if (text.trim() === '') throw new GlossError('Type something to translate.');

  const response = await client.messages
    .create({
      model: MODEL,
      max_tokens: 16000,
      system: systemPrompt(dictionary),
      messages: [{ role: 'user', content: text }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: GLOSS_SCHEMA } },
    })
    .catch((err: unknown) => {
      throw explain(err);
    });

  // Any other stop reason can leave the JSON missing or cut short.
  if (response.stop_reason === 'refusal') throw new GlossError('Claude declined to translate this text.');
  if (response.stop_reason === 'max_tokens') throw new GlossError('This text is too long to translate at once.');
  if (response.stop_reason !== 'end_turn') {
    throw new GlossError(`The translation stopped early (${response.stop_reason}).`);
  }

  const json = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
  let output: unknown;
  try {
    output = JSON.parse(json);
  } catch {
    throw new GlossError('The translation came back in the wrong format. Try again.');
  }
  return validateGloss(output, dictionary);
}
