import express from 'express';
import cookieParser from 'cookie-parser';
import { connect, migrate } from './db/db.ts';
import { createCore } from './core.ts';
import { UnconfiguredLlm, type Llm } from './generation/llm.ts';
import { seedDirectory } from './directory.ts';
import { mcpHandler } from './mcp/server.ts';
import { webRoutes } from './web/routes.ts';

export interface GatewayOptions {
  databaseUrl: string;
  users: string;
  sessionSecret: string;
  secureCookies?: boolean;
  directoryPath?: URL | string;
  now?: () => Date;
  llm?: Llm;
  budgetTokens?: number;
  profileDebounceMs?: number;
}

export async function createGateway(options: GatewayOptions) {
  const sql = connect(options.databaseUrl);
  await migrate(sql);
  await seedDirectory(sql, options.directoryPath);
  const core = createCore(sql, {
    users: options.users,
    now: options.now,
    llm: options.llm ?? new UnconfiguredLlm(),
    budgetTokens: options.budgetTokens,
    profileDebounceMs: options.profileDebounceMs,
  });

  const app = express();
  app.set('trust proxy', true);
  app.post('/mcp', express.json({ limit: '25mb' }), mcpHandler(core));
  // Stateless MCP has no server-initiated stream or session to delete; GET /mcp is otherwise the MCP settings page.
  app.get('/mcp', (req, res, next) => (req.get('accept')?.includes('text/event-stream') ? res.sendStatus(405) : next()));
  app.delete('/mcp', (_req, res) => res.sendStatus(405));
  app.use(cookieParser());
  app.use(webRoutes(core, { sessionSecret: options.sessionSecret, secureCookies: options.secureCookies ?? false }));

  let timer: NodeJS.Timeout | undefined;
  const scheduler = {
    tick: () => core.moods.applyWindows(),
    start(intervalMs = 60_000) {
      timer = setInterval(() => scheduler.tick().catch((err) => console.error('mood windows', err)), intervalMs);
    },
  };

  return {
    app,
    core,
    scheduler,
    async close() {
      clearInterval(timer);
      await core.coreProfiles.idle();
      await core.generation.idle();
      await sql.end();
    },
  };
}
