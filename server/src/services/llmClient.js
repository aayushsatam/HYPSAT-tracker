// The only file that knows which LLM provider is used. Swap providers here.
const config = require('../config');
const offline = require('./offlineLlm');

let client;

/** Sends one prompt and returns the reply text and the model that wrote it. */
async function complete({ system, prompt }) {
  // Only the demo sets this; it never calls any external service.
  if (process.env.LLM_OFFLINE === '1') {
    return { text: offline.write(prompt), model: offline.MODEL };
  }
  if (!config.LLM_API_KEY) throw new Error('LLM_API_KEY is not set');
  const Anthropic = require('@anthropic-ai/sdk');
  client ??= new Anthropic({ apiKey: config.LLM_API_KEY, timeout: 120_000 });
  const response = await client.messages.create({
    model: config.LLM_MODEL,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content: prompt }],
  });
  if (response.stop_reason === 'refusal') throw new Error('The model declined');
  if (response.stop_reason === 'max_tokens') throw new Error('The reply was cut off');
  const text = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return { text, model: response.model };
}

module.exports = { complete };
