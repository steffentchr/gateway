import OpenAI from 'openai';
import { GatewayError } from '../errors.ts';

export interface LlmRequest {
  system: string;
  user: string;
}

// Every judgement Gateway makes goes through this (ADR 0001).
export interface Llm {
  complete(req: LlmRequest): Promise<string>;
}

export const INFERCOM_BASE_URL = 'https://api.infercom.ai/v1';
export const DEFAULT_MODEL = 'gpt-oss-120b';

export class InfercomLlm implements Llm {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(apiKey: string, model = DEFAULT_MODEL) {
    this.client = new OpenAI({ apiKey, baseURL: INFERCOM_BASE_URL });
    this.model = model;
  }

  async complete(req: LlmRequest): Promise<string> {
    const res = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
    });
    return res.choices[0]?.message?.content ?? '';
  }
}

export class UnconfiguredLlm implements Llm {
  async complete(): Promise<string> {
    throw new GatewayError('Generation needs INFERCOM_API_KEY to be set');
  }
}
