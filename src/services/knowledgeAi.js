import axios from 'axios';

export const hasAiKey = () => Boolean(String(process.env.OPENAI_API_KEY ?? '').trim());

/*
 * In languages it barely knows, the model can get stuck repeating one word.
 */
export const isRepetitive = (text) => /(?:^|\s)(\S+)(?:\s+\1){3,}(?=\s|$)/u.test(String(text));

/* One OpenAI request that must answer with a JSON object. */
export async function askJson(system, input, { temperature = 0.3 } = {}) {
  const { data } = await axios.post(
    'https://api.openai.com/v1/chat/completions',
    {
      model: process.env.KNOWLEDGE_MODEL || 'gpt-4.1-mini',
      temperature,
      max_tokens: 12000,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(input) },
      ],
    },
    {
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      timeout: 90000,
    },
  );
  return JSON.parse(data.choices[0].message.content);
}
