import express from 'express';
import cookieParser from 'cookie-parser';
import { connect, migrate } from './db/db.ts';
import { createCore } from './core.ts';
import { seedDirectory } from './directory.ts';
import { mcpHandler } from './mcp/server.ts';
import { webRoutes } from './web/routes.ts';

export interface GatewayOptions {
  databaseUrl: string;
  users: string;
  sessionSecret: string;
  secureCookies?: boolean;
  directoryPath?: URL | string;
}

export async function createGateway(options: GatewayOptions) {
  const sql = connect(options.databaseUrl);
  await migrate(sql);
  await seedDirectory(sql, options.directoryPath);
  const core = createCore(sql, { users: options.users });

  const app = express();
  app.set('trust proxy', true);
  app.post('/mcp', express.json({ limit: '25mb' }), mcpHandler(core));
  // Stateless MCP has no server-initiated stream or session to delete; GET /mcp is otherwise the MCP settings page.
  app.get('/mcp', (req, res, next) => (req.get('accept')?.includes('text/event-stream') ? res.sendStatus(405) : next()));
  app.delete('/mcp', (_req, res) => res.sendStatus(405));
  app.use(cookieParser());
  app.use(webRoutes(core, { sessionSecret: options.sessionSecret, secureCookies: options.secureCookies ?? false }));

  return {
    app,
    core,
    async close() {
      await sql.end();
    },
  };
}
