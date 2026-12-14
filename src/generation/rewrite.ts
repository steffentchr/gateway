import { z } from 'zod';
import { GatewayError } from '../errors.ts';
import type { Llm } from './llm.ts';
import { askJson } from './reply.ts';

const SYSTEM = `You rewrite a mood's prompt for Gateway, the user's own feed reader.
The prompt says, in the user's words, what this mood should show them. The user describes a change.
Return the whole prompt with the change folded in: keep everything the change doesn't touch, in the user's voice and language, as plain sentences.
Reply with one JSON object and nothing else: {"prompt": string}`;

export async function rewriteMoodPrompt(llm: Llm, mood: { name: string; prompt: string }, change: string): Promise<string> {
  if (!change.trim()) throw new GatewayError('Say what you would like to change');
  const reply = await askJson(
    llm,
    { system: SYSTEM, user: `Mood: ${mood.name}\nCurrent prompt: ${mood.prompt}\nChange: ${change.trim()}` },
    z.object({ prompt: z.string().min(1) }),
  );
  if ('error' in reply) throw new GatewayError("The model didn't return a prompt; try again");
  return reply.value.prompt.trim();
}
