import type Anthropic from '@anthropic-ai/sdk';
import { askClaude, proxyClient } from '../llm/claude';
import type { Gloss } from './gloss';
import { GLOSS_SCHEMA, systemPrompt } from './prompt';
import { GlossError, validateGloss } from './validateGloss';

/**
 * Translates English into ASL gloss, one Gloss per sentence, using the signs in
 * `dictionary`. Throws a GlossError if any part of it can't be signed, and a
 * ClaudeError if the call itself fails.
 */
export async function textToGloss(
  text: string,
  dictionary: readonly string[],
  client: Anthropic = proxyClient(),
): Promise<Gloss[]> {
  if (text.trim() === '') throw new GlossError('Type something to translate.');

  const json = await askClaude(client, {
    system: systemPrompt(dictionary),
    text,
    outputConfig: { effort: 'medium', format: { type: 'json_schema', schema: GLOSS_SCHEMA } },
    errors: {
      refused: 'Claude declined to translate this text.',
      tooLong: 'This text is too long to translate at once.',
    },
  });
  let output: unknown;
  try {
    output = JSON.parse(json);
  } catch {
    throw new GlossError('The translation came back in the wrong format. Try again.');
  }
  return validateGloss(output, dictionary);
}
