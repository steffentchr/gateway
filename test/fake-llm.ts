import type { Llm, LlmRequest } from '../src/generation/llm.ts';

type Reply = string | object | Error | ((req: LlmRequest) => string | object);

// Replies are used in order; the last one repeats. Every request is kept for assertions.
export class FakeLlm implements Llm {
  requests: LlmRequest[] = [];
  private replies: Reply[];

  constructor(...replies: Reply[]) {
    this.replies = replies.length ? replies : [{ signals: [], recommendations: [] }];
  }

  reply(...replies: Reply[]) {
    this.replies = replies;
  }

  async complete(req: LlmRequest): Promise<string> {
    this.requests.push(req);
    const next = this.replies.length > 1 ? this.replies.shift()! : this.replies[0];
    const value = typeof next === 'function' ? next(req) : next;
    if (value instanceof Error) throw value;
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  get lastPrompt() {
    return this.requests.at(-1)?.user ?? '';
  }
}
