import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z, type ZodRawShape } from 'zod';
import type { Core } from '../core.ts';
import { GatewayError } from '../errors.ts';
import { presentConnection, presentPlatform, presentPlatformCard } from '../present.ts';

type Handler<S extends ZodRawShape> = (args: z.infer<z.ZodObject<S>>) => Promise<unknown>;

function addTool<S extends ZodRawShape>(server: McpServer, name: string, description: string, shape: S, handler: Handler<S>) {
  server.registerTool(name, { description, inputSchema: shape }, (async (args: z.infer<z.ZodObject<S>>) => {
    try {
      const result = await handler(args);
      return { content: [{ type: 'text', text: JSON.stringify(result ?? { ok: true }) }] };
    } catch (err) {
      if (err instanceof GatewayError) return { isError: true, content: [{ type: 'text', text: err.message }] };
      throw err;
    }
  }) as any);
}

export function buildMcpServer(core: Core, accountId: number) {
  const server = new McpServer({ name: 'gateway', version: '0.1.0' });

  addTool(
    server,
    'list_platforms',
    'List platforms in the Directory: twelve global platforms first, then European ones. Non-social and closed platforms are hidden unless include_hidden is true.',
    {
      query: z.string().optional().describe('Part of the platform name'),
      tier: z.enum(['global', 'european']).optional(),
      country: z.string().optional(),
      category: z.string().optional().describe('A Rebuild category such as Dating, Groups or Microblogging'),
      include_hidden: z.boolean().optional(),
      limit: z.number().int().min(1).max(1000).optional(),
      offset: z.number().int().min(0).optional(),
    },
    async (a) => {
      const { total, platforms } = await core.directory.list({
        query: a.query, tier: a.tier, country: a.country, category: a.category,
        includeHidden: a.include_hidden, limit: a.limit, offset: a.offset,
      });
      return { total, platforms: platforms.map(presentPlatform) };
    },
  );

  addTool(server, 'get_platform_card', "A platform's card: what it is for, who uses it, features, languages, apps and the capsule sections it likely has. card is null when the platform's site couldn't be read.", { platform_id: z.string() }, async (a) =>
    presentPlatformCard(await core.directory.get(a.platform_id)),
  );

  addTool(server, 'list_connections', 'The platforms the user has connected.', {}, async () => ({
    connections: (await core.connections.list(accountId)).map(presentConnection),
  }));

  addTool(server, 'connect_platform', 'Connect a Directory platform to the user.', { platform_id: z.string() }, async (a) => {
    await core.connections.connect(accountId, a.platform_id);
  });

  addTool(server, 'disconnect_platform', 'Disconnect a platform. With delete_capsule, its capsule is deleted too.', { platform_id: z.string(), delete_capsule: z.boolean().optional() }, async (a) => {
    await core.connections.disconnect(accountId, a.platform_id);
  });

  return server;
}

// Stateless Streamable HTTP: one server per request, scoped to the token's account.
export function mcpHandler(core: Core) {
  return async (req: Request, res: Response) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const accountId = token ? await core.tokens.accountFor(token) : null;
    if (!accountId || !(await core.accounts.find(accountId))) {
      res.status(401).json({ error: 'A valid MCP token is required. Create one on the MCP page.' });
      return;
    }
    const server = buildMcpServer(core, accountId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  };
}
