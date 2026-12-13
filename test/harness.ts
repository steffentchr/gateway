import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import postgres from 'postgres';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ADMIN_URL } from './global-setup.ts';
import { createGateway, type GatewayOptions } from '../src/gateway.ts';
import { hashPassword } from '../src/auth/passwords.ts';

export const PASSWORD = 'correct horse battery staple';

export interface TestGateway {
  baseUrl: string;
  gateway: Awaited<ReturnType<typeof createGateway>>;
  close(): Promise<void>;
}

// Each call gets its own empty database, so test files can run in parallel.
export async function startGateway(options: Partial<GatewayOptions> & { usernames?: string[] } = {}): Promise<TestGateway> {
  const dbName = `test_${randomBytes(6).toString('hex')}`;
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;

  const usernames = options.usernames ?? ['steffen'];
  const users = usernames.map((u) => `${u}:${hashPassword(PASSWORD)}`).join(',');
  const gateway = await createGateway({
    databaseUrl: url.toString(),
    users,
    sessionSecret: 'test-secret',
    ...options,
  });
  const server = gateway.app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    gateway,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await gateway.close();
      await admin.unsafe(`drop database ${dbName} with (force)`);
      await admin.end();
    },
  };
}

export class Browser {
  cookie = '';
  readonly baseUrl: string;
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async get(path: string) {
    return this.request('GET', path);
  }

  async post(path: string, form: Record<string, string | string[]> = {}) {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(form)) for (const one of [v].flat()) body.append(k, one);
    return this.request('POST', path, body);
  }

  private async request(method: string, path: string, body?: URLSearchParams) {
    const res = await fetch(this.baseUrl + path, {
      method,
      body,
      redirect: 'manual',
      headers: this.cookie ? { cookie: this.cookie } : {},
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  }
}

export async function signIn(baseUrl: string, username = 'steffen', password = PASSWORD) {
  const browser = new Browser(baseUrl);
  const res = await browser.post('/sign-in', { username, password });
  if (res.status !== 303) throw new Error(`sign-in failed: ${res.status}`);
  return browser;
}

export async function createToken(browser: Browser, name = 'test') {
  const res = await browser.post('/mcp/tokens', { name });
  const match = res.html.match(/data-token="([^"]+)"/);
  if (!match) throw new Error('no token in response');
  return match[1];
}

export async function connectMcp(baseUrl: string, token: string) {
  const client = new Client({ name: 'gateway-tests', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', baseUrl), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return {
    client,
    async call<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const res = (await client.callTool({ name, arguments: args })) as any;
      if (res.isError) throw new Error(res.content?.[0]?.text ?? 'tool error');
      return res.structuredContent ?? JSON.parse(res.content[0].text);
    },
    async callError(name: string, args: Record<string, unknown> = {}): Promise<string> {
      const res = (await client.callTool({ name, arguments: args })) as any;
      if (!res.isError) throw new Error(`expected ${name} to fail`);
      return res.content?.[0]?.text ?? '';
    },
    close: () => client.close(),
  };
}

export async function signedInMcp(t: TestGateway, username = 'steffen') {
  const browser = await signIn(t.baseUrl, username);
  const token = await createToken(browser);
  return { browser, mcp: await connectMcp(t.baseUrl, token) };
}
