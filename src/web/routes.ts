import express, { type NextFunction, type Request, type Response, Router } from 'express';
import type { Account } from '../auth/accounts.ts';
import { SESSION_COOKIE, readSession, signSession } from '../auth/sessions.ts';
import type { Core } from '../core.ts';
import { GatewayError, NotFoundError } from '../errors.ts';
import { html, type Html } from './html.ts';
import { layout } from './layout.ts';
import { connectPage, platformPage } from './pages/connect.ts';
import { capsulePage, connectionsPage } from './pages/connections.ts';
import { mcpPage } from './pages/mcp.ts';
import { nowPage } from './pages/now.ts';
import { mePage } from './pages/me.ts';
import { moodEditPage, moodsPage } from './pages/moods.ts';
import { parseWindowLines } from '../moods.ts';
import { signInPage } from './pages/sign-in.ts';

export interface WebOptions {
  sessionSecret: string;
  secureCookies: boolean;
}

// Only same-site paths, so a crafted form can't bounce the user elsewhere.
function localPath(value: unknown, fallback: string) {
  const path = String(value ?? '');
  return path.startsWith('/') && !path.startsWith('//') ? path : fallback;
}

type Page = (req: Request, res: Response, account: Account) => Promise<Html | void>;

export function webRoutes(core: Core, options: WebOptions) {
  const router = Router();
  router.use(express.urlencoded({ extended: false }));

  const send = (res: Response, title: string, body: Html, status = 200) =>
    res.status(status).type('html').send(layout(title, body, { signedIn: true }).value);

  const page = (title: string, handler: Page) => async (req: Request, res: Response, next: NextFunction) => {
    const accountId = readSession(req.cookies?.[SESSION_COOKIE], options.sessionSecret);
    const account = accountId ? await core.accounts.find(accountId) : null;
    if (!account) return res.redirect(303, '/sign-in');
    try {
      const body = await handler(req, res, account);
      if (body && !res.headersSent) send(res, title, body);
    } catch (err) {
      if (!(err instanceof GatewayError)) return next(err);
      send(res, title, html`<p class="error">${err.message}</p>`, err instanceof NotFoundError ? 404 : 400);
    }
  };

  router.get('/', (_req, res) => res.redirect(303, '/now'));

  router.get('/sign-in', (_req, res) => {
    res.type('html').send(layout('Sign in', signInPage()).value);
  });

  router.post('/sign-in', async (req, res) => {
    const result = await core.accounts.signIn(String(req.body.username ?? ''), String(req.body.password ?? ''));
    if (!result) {
      res.status(401).type('html').send(layout('Sign in', signInPage('Wrong username or password.')).value);
      return;
    }
    res.cookie(SESSION_COOKIE, signSession(result.account.id, options.sessionSecret), {
      httpOnly: true,
      sameSite: 'lax',
      secure: options.secureCookies,
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    res.redirect(303, result.isNew ? '/connect' : '/now');
  });

  router.post('/sign-out', (_req, res) => {
    res.clearCookie(SESSION_COOKIE);
    res.redirect(303, '/sign-in');
  });

  router.get('/now', page('Now', async (_req, _res, account) => nowPage(core, account)));

  router.post('/now/refresh', page('Now', async (_req, res, account) => {
    await core.generation.refresh(account.id);
    res.redirect(303, '/now');
  }));

  router.post('/now/done', page('Now', async (req, res, account) => {
    const posts = [req.body.posts ?? []]
      .flat()
      .map(String)
      .filter((r) => r.includes(':'))
      .map((r) => {
        const at = r.indexOf(':');
        return { platform_id: r.slice(0, at), native_id: r.slice(at + 1) };
      });
    await core.generation.markDone(account.id, posts);
    res.redirect(303, '/now');
  }));

  router.post('/now/dismiss', page('Now', async (req, res, account) => {
    await core.generation.dismiss(account.id, String(req.body.recommendation_id ?? ''));
    res.redirect(303, '/now');
  }));

  router.post('/now/mismatch', page('Now', async (req, res, account) => {
    await core.generation.flagMismatch(account.id, String(req.body.person_a ?? ''), String(req.body.person_b ?? ''));
    res.redirect(303, '/now');
  }));

  router.get('/me', page('Core profile', async (_req, _res, account) => mePage(core, account)));

  router.post('/me', page('Core profile', async (req, res, account) => {
    await core.coreProfiles.edit(account.id, String(req.body.edits ?? ''));
    res.redirect(303, '/me');
  }));

  router.get('/connect', page('Connect', (req, _res, account) => connectPage(core, account, req.query as Record<string, string>)));

  router.get('/platforms/:id', page('Platform', async (req, _res, account) => platformPage(core, account, String(req.params.id))));

  router.post('/connect/:id', page('Connect', async (req, res, account) => {
    await core.connections.connect(account.id, String(req.params.id));
    res.redirect(303, localPath(req.body.back, '/connect'));
  }));

  router.post('/connect/:id/disconnect', page('Connect', async (req, res, account) => {
    await core.connections.disconnect(account.id, String(req.params.id));
    res.redirect(303, localPath(req.body.back, '/connect'));
  }));

  router.get('/connections', page('Connections', async (_req, _res, account) => connectionsPage(core, account)));

  router.get('/connections/:id/capsule', page('Capsule', async (req, _res, account) => capsulePage(core, account, String(req.params.id))));

  router.post('/connections/:id/capsule/delete', page('Connections', async (req, res, account) => {
    await core.capsules.delete(account.id, String(req.params.id));
    res.redirect(303, '/connections');
  }));

  router.post('/connections/:id/disconnect', page('Connections', async (req, res, account) => {
    const platformId = String(req.params.id);
    await core.connections.disconnect(account.id, platformId);
    if (req.body.delete_capsule === '1') await core.capsules.delete(account.id, platformId);
    res.redirect(303, '/connections');
  }));

  router.get('/moods', page('Moods', async (_req, _res, account) => moodsPage(core, account)));

  router.post('/moods', page('Moods', async (req, res, account) => {
    const { name, prompt } = req.body;
    await core.moods.create(account.id, { name: String(name ?? ''), prompt: String(prompt ?? ''), windows: parseWindowLines(String(req.body.windows ?? '')) });
    res.redirect(303, '/moods');
  }));

  router.post('/moods/time-zone', page('Moods', async (req, res, account) => {
    await core.moods.setTimeZone(account.id, String(req.body.time_zone ?? '').trim());
    res.redirect(303, '/moods');
  }));

  router.get('/moods/:id', page('Mood', async (req, _res, account) => moodEditPage(core, account, Number(req.params.id))));

  router.post('/moods/:id', page('Mood', async (req, res, account) => {
    await core.moods.update(account.id, Number(req.params.id), {
      name: String(req.body.name ?? ''),
      prompt: String(req.body.prompt ?? ''),
      windows: parseWindowLines(String(req.body.windows ?? '')),
    });
    res.redirect(303, '/moods');
  }));

  router.post('/moods/:id/current', page('Moods', async (req, res, account) => {
    await core.moods.setCurrent(account.id, Number(req.params.id));
    res.redirect(303, localPath(req.body.back, '/moods'));
  }));

  router.post('/moods/:id/delete', page('Moods', async (req, res, account) => {
    await core.moods.delete(account.id, Number(req.params.id));
    res.redirect(303, '/moods');
  }));

  router.get('/mcp', page('MCP', async (req, _res, account) => mcpPage(core, account, req)));

  router.post('/mcp/tokens', page('MCP', async (req, _res, account) => {
    const { token } = await core.tokens.create(account.id, String(req.body.name ?? '').trim());
    return mcpPage(core, account, req, token);
  }));

  router.post('/mcp/tokens/:id/revoke', page('MCP', async (req, res, account) => {
    await core.tokens.revoke(account.id, Number(req.params.id));
    res.redirect(303, '/mcp');
  }));

  return router;
}
