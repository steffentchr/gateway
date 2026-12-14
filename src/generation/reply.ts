import type { z } from 'zod';
import type { Llm, LlmRequest } from './llm.ts';

export const CHARS_PER_TOKEN = 4;

// Models sometimes wrap their JSON in prose or a code fence.
function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

// Asks for a JSON reply and validates it, trying once more on an invalid reply.
// When both replies are invalid, says what was wrong with the last one.
export async function askJson<T>(llm: Llm, req: LlmRequest, schema: z.ZodType<T>): Promise<{ value: T } | { error: string }> {
  let error = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await llm.complete(req);
    try {
      const parsed = schema.safeParse(extractJson(raw));
      if (parsed.success) return { value: parsed.data };
      error = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    } catch (err) {
      error = String(err);
    }
  }
  return { error };
}
