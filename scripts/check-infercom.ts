// Sends one real generation to Infercom and checks the reply parses: INFERCOM_API_KEY=… npm run check:infercom
import { generate } from '../src/generation/engine.ts';
import { DEFAULT_MODEL, InfercomLlm } from '../src/generation/llm.ts';

const apiKey = process.env.INFERCOM_API_KEY;
if (!apiKey) {
  console.error('Set INFERCOM_API_KEY');
  process.exit(1);
}

const author = (name: string) => ({ native_id: name, display_name: name });
const post = (id: string, who: string, text: string) => ({ native_id: id, url: `https://bsky.app/profile/x/post/${id}`, author: author(who), created_at: '2026-12-10T08:00:00Z', text });

const started = Date.now();
const result = await generate(
  {
    mood: { name: 'Morning commute', prompt: 'Industry news about European social platforms, and people I should follow up with' },
    capsules: [
      {
        capsule_version: 1,
        platform: 'bluesky',
        pushed_at: new Date().toISOString(),
        feed: [
          post('1', 'Anna Berg', 'Rebuild open-sources its directory of 695 European social platforms this week'),
          post('2', 'Bo Lund', 'Our football club moved its group chat from Facebook to Oase'),
          post('3', 'Cy Ek', 'Lunch was great today'),
        ],
      },
    ],
    done: new Set(),
    budgetTokens: 4000,
  },
  new InfercomLlm(apiKey, process.env.INFERCOM_MODEL || DEFAULT_MODEL),
);
console.log(JSON.stringify(result, null, 2));
console.log(`OK: ${result.signals.length} signals in ${Date.now() - started} ms`);
