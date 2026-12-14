import express, { type NextFunction, type Request, type Response, Router } from 'express';
import type { Account } from '../auth/accounts.ts';
import { SESSION_COOKIE, readSession, signSession } from '../auth/sessions.ts';
import type { Core } from '../core.ts';
import { GatewayError, NotFoundError } from '../errors.ts';
import { parseWindowLines } from '../moods.ts';
import { html } from './html.ts';
import { layout } from './layout.ts';
import type { PageResult } from './page.ts';
import { accountPage } from './pages/account.ts';
import { agentPage } from './pages/agent.ts';
import { capsulePage } from './pages/connections.ts';
import { directoryPage, explorePage, platformPage } from './pages/explore.ts';
import { feedPage } from './pages/feed.ts';
import { controlsPage } from './pages/controls.ts';
import { moodEditPage } from './pages/moods.ts';
import { peoplePage, personPage } from './pages/people.ts';
import { doneStep, mcpStep, platformsStep, worldStep, zeroPage } from './pages/start.ts';
import { codePage, emailPage, welcomePage } from './pages/welcome.ts';

export interface WebOptions {
  sessionSecret: string;
  secureCookies: boolean;
}

// Only same-site paths, so a crafted form can't bounce the user elsewhere.
function localPath(value: unknown, fallback: string) {
  const path = String(value ?? '');
  return path.startsWith('/') && !path.startsWith('//') ? path : fallback;
}

// Post refs from a form, "platform:native_id", one field per post.
function postRefs(value: unknown) {
  return [value ?? []]
    .flat()
    .map(String)
    .filter((r) => r.includes(':'))
    .map((r) => {
      const at = r.indexOf(':');
      return { platform_id: r.slice(0, at), native_id: r.slice(at + 1) };
    });
}

const SETUP_TOKEN = 'Made during setup';

type Handler = (req: Request, res: Response, account: Account) => Promise<PageResult | void>;

export function webRoutes(core: Core, options: WebOptions) {
  const router = Router();
  router.use(express.urlencoded({ extended: false }));

  const render = (res: Response, page: PageResult, signedIn: boolean, status = 200, agentBadge = 0) =>
    res
      .status(status)
      .type('html')
      .send(layout(page.title, page.body, { signedIn, tab: page.tab, foot: page.foot, back: page.back, agentBadge }).value);

  const errorPage = (message: string): PageResult => ({ title: 'Error', body: html`<p class="error">${message}</p>`, back: '/feed' });

  const accountFor = async (req: Request) => {
    const accountId = readSession(req.cookies?.[SESSION_COOKIE], options.sessionSecret);
    return accountId ? core.accounts.find(accountId) : null;
  };

  const page = (handler: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    const account = await accountFor(req);
    if (!account) return res.redirect(303, '/');
    try {
      const result = await handler(req, res, account);
      if (result && !res.headersSent) render(res, result, true, 200, await core.nudges.newCount(account.id));
    } catch (err) {
      if (!(err instanceof GatewayError)) return next(err);
      render(res, errorPage(err.message), true, err instanceof NotFoundError ? 404 : 400);
    }
  };

  const redirect = (to: string) => (_req: Request, res: Response) => res.redirect(301, to);

  router.get('/', async (req, res) => {
    if (await accountFor(req)) return res.redirect(303, '/feed');
    render(res, welcomePage(), false);
  });

  router.get('/sign-in', redirect('/'));
  router.get('/sign-in/email', (_req, res) => render(res, emailPage(), false));

  router.post('/sign-in/email', async (req, res, next) => {
    const email = String(req.body.email ?? '');
    try {
      await core.accounts.sendSignInCode(email);
    } catch (err) {
      if (!(err instanceof GatewayError)) return next(err);
      return render(res, emailPage(err.message, email), false, 400);
    }
    res.redirect(303, `/sign-in/code?email=${encodeURIComponent(email.trim().toLowerCase())}`);
  });

  router.get('/sign-in/code', (req, res) => render(res, codePage(String(req.query.email ?? '')), false));

  router.post('/sign-in/code', async (req, res, next) => {
    const email = String(req.body.email ?? '');
    let result;
    try {
      result = await core.accounts.signIn(email, String(req.body.code ?? ''));
    } catch (err) {
      if (!(err instanceof GatewayError)) return next(err);
      return render(res, codePage(email, err.message), false, 401);
    }
    res.cookie(SESSION_COOKIE, signSession(result.account.id, options.sessionSecret), {
      httpOnly: true,
      sameSite: 'lax',
      secure: options.secureCookies,
      maxAge: 1000 * 60 * 60 * 24 * 365,
    });
    res.redirect(303, result.account.onboardedAt ? '/feed' : '/start');
  });

  router.post('/sign-out', (_req, res) => {
    res.clearCookie(SESSION_COOKIE);
    res.redirect(303, '/');
  });

  router.get('/start', page(async (_req, res, account) => {
    if (account.onboardedAt) return res.redirect(303, '/feed');
    return zeroPage();
  }));
  router.get('/start/platforms', page(async (req, _res, account) => platformsStep(core, account, String(req.query.query ?? ''))));
  router.post('/start/platforms', page(async (req, res, account) => {
    const chosen = new Set([req.body.platforms ?? []].flat().map(String));
    // Only the platforms the step showed change; anything connected elsewhere stays.
    for (const id of new Set([req.body.shown ?? []].flat().map(String))) {
      if (chosen.has(id)) await core.connections.connect(account.id, id);
      else await core.connections.disconnect(account.id, id);
    }
    res.redirect(303, '/start/mcp');
  }));
  router.get('/start/mcp', page(async (req, _res, account) => mcpStep(core, account, `${req.protocol}://${req.get('host')}`)));
  router.post('/start/mcp', page(async (req, _res, account) => {
    const host = `${req.protocol}://${req.get('host')}`;
    const made = (await core.tokens.list(account.id)).some((token) => token.name === SETUP_TOKEN && !token.revokedAt);
    if (made) return mcpStep(core, account, host, undefined, true);
    const { token } = await core.tokens.create(account.id, SETUP_TOKEN);
    return mcpStep(core, account, host, token);
  }));
  router.get('/start/world', page(async (req, _res, account) => worldStep(core, account, req.query as Record<string, string>)));
  router.get('/start/done', page(async (_req, _res, account) => doneStep(core, account)));
  for (const path of ['/start/done', '/start/skip']) {
    router.post(path, page(async (_req, res, account) => {
      await core.accounts.markOnboarded(account.id);
      res.redirect(303, '/feed');
    }));
  }

  router.get('/feed', page(async (_req, _res, account) => feedPage(core, account)));
  router.get('/people', page(async (_req, _res, account) => peoplePage(core, account)));
  router.get('/people/:id', page(async (req, _res, account) => personPage(core, account, Number(req.params.id))));

  router.post('/people/never-miss', page(async (req, res, account) => {
    const ref = String(req.body.ref ?? '');
    await core.people.neverMissAuthor(account.id, { ref, name: String(req.body.name ?? ''), platformId: ref.split(':')[0] });
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.post('/people/:id', page(async (req, res, account) => {
    const id = Number(req.params.id);
    await core.people.update(account.id, id, {
      note: String(req.body.note ?? ''),
      closeFriend: req.body.close_friend === '1',
      neverMiss: req.body.never_miss === '1',
    });
    res.redirect(303, `/people/${id}`);
  }));

  router.post('/people/:id/split', page(async (req, res, account) => {
    const id = Number(req.params.id);
    await core.people.split(account.id, id, String(req.body.contact_ref ?? ''));
    res.redirect(303, `/people/${id}`);
  }));

  router.post('/people/:id/merge', page(async (req, res, account) => {
    const id = Number(req.params.id);
    await core.people.merge(account.id, id, Number(req.body.other_person_id));
    res.redirect(303, `/people/${id}`);
  }));
  router.get('/explore', page(async (req, _res, account) => explorePage(core, account, req.query as Record<string, string>)));
  router.get('/explore/directory', page(async (req, _res, account) => directoryPage(core, account, req.query as Record<string, string>)));
  router.get('/agent', page(async (_req, _res, account) => agentPage(core, account)));

  router.post('/agent/handle', page(async (req, res, account) => {
    await core.nudges.handle(account.id, postRefs(req.body.posts));
    res.redirect(303, '/agent');
  }));

  router.post('/agent/nudges/:id/done', page(async (req, res, account) => {
    await core.nudges.markDone(account.id, Number(req.params.id));
    res.redirect(303, localPath(req.body.back, '/agent'));
  }));

  router.post('/agent/nudges/:id/put-off', page(async (req, res, account) => {
    await core.nudges.putOff(account.id, Number(req.params.id));
    res.redirect(303, localPath(req.body.back, '/agent'));
  }));

  router.post('/agent/wishes', page(async (req, res, account) => {
    await core.wishes.add(account.id, String(req.body.text ?? ''));
    res.redirect(303, '/agent');
  }));

  router.post('/agent/wishes/:id', page(async (req, res, account) => {
    await core.wishes.set(account.id, Number(req.params.id), req.body.active === '1');
    res.redirect(303, '/agent');
  }));

  router.post('/agent/wishes/:id/remove', page(async (req, res, account) => {
    await core.wishes.remove(account.id, Number(req.params.id));
    res.redirect(303, '/agent');
  }));

  router.post('/feed/refresh', page(async (req, res, account) => {
    await core.generation.refresh(account.id);
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.post('/feed/done', page(async (req, res, account) => {
    await core.generation.markDone(account.id, postRefs(req.body.posts));
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.post('/feed/dismiss', page(async (req, res, account) => {
    await core.generation.dismiss(account.id, String(req.body.recommendation_id ?? ''));
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.post('/feed/not-the-same-person', page(async (req, res, account) => {
    await core.people.notSamePerson(account.id, String(req.body.ref_a ?? ''), String(req.body.ref_b ?? ''));
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.get('/platforms/:id', page(async (req, _res, account) => platformPage(core, account, String(req.params.id))));

  router.post('/connect/:id', page(async (req, res, account) => {
    await core.connections.connect(account.id, String(req.params.id));
    res.redirect(303, localPath(req.body.back, '/explore'));
  }));

  router.post('/connect/:id/disconnect', page(async (req, res, account) => {
    await core.connections.disconnect(account.id, String(req.params.id));
    res.redirect(303, localPath(req.body.back, '/explore'));
  }));

  router.get('/connections/:id/capsule', page(async (req, _res, account) => capsulePage(core, account, String(req.params.id))));

  router.post('/connections/:id/capsule/delete', page(async (req, res, account) => {
    await core.capsules.delete(account.id, String(req.params.id));
    res.redirect(303, '/explore');
  }));

  router.post('/connections/:id/disconnect', page(async (req, res, account) => {
    const platformId = String(req.params.id);
    await core.connections.disconnect(account.id, platformId);
    if (req.body.delete_capsule === '1') await core.capsules.delete(account.id, platformId);
    res.redirect(303, '/explore');
  }));

  router.get('/feed/controls', page(async (_req, _res, account) => controlsPage(core, account)));

  router.post('/feed/controls/rewrite', page(async (req, _res, account) => {
    const change = String(req.body.change ?? '');
    return controlsPage(core, account, { change, prompt: await core.generation.rewritePrompt(account.id, change) });
  }));

  router.post('/feed/controls/save', page(async (req, res, account) => {
    await core.moods.update(account.id, Number(req.body.mood_id), { prompt: String(req.body.prompt ?? '') });
    res.redirect(303, '/feed');
  }));

  router.post('/feed/controls/prioritise', page(async (req, res, account) => {
    await core.moods.update(account.id, Number(req.body.mood_id), { prioritiseCloseFriends: req.body.on === '1' });
    res.redirect(303, '/feed/controls');
  }));

  router.post('/feed/layout', page(async (req, res, account) => {
    await core.accounts.setLayout(account.id, String(req.body.layout ?? ''));
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.get('/moods', redirect('/feed/controls'));

  router.post('/moods', page(async (req, res, account) => {
    await core.moods.create(account.id, {
      name: String(req.body.name ?? ''),
      prompt: String(req.body.prompt ?? ''),
      windows: parseWindowLines(String(req.body.windows ?? '')),
    });
    res.redirect(303, '/feed/controls');
  }));

  router.get('/moods/:id', page(async (req, _res, account) => moodEditPage(core, account, Number(req.params.id))));

  router.post('/moods/:id', page(async (req, res, account) => {
    await core.moods.update(account.id, Number(req.params.id), {
      name: String(req.body.name ?? ''),
      prompt: String(req.body.prompt ?? ''),
      windows: parseWindowLines(String(req.body.windows ?? '')),
    });
    res.redirect(303, '/feed/controls');
  }));

  router.post('/moods/:id/current', page(async (req, res, account) => {
    await core.moods.setCurrent(account.id, Number(req.params.id));
    res.redirect(303, localPath(req.body.back, '/feed'));
  }));

  router.post('/moods/:id/delete', page(async (req, res, account) => {
    await core.moods.delete(account.id, Number(req.params.id));
    res.redirect(303, '/feed/controls');
  }));

  router.get('/account', page(async (req, _res, account) => accountPage(core, account, req)));

  router.post('/account/email', page(async (req, _res, account) => {
    const email = String(req.body.email ?? '').trim().toLowerCase();
    await core.accounts.sendEmailChangeCode(account.id, email);
    return accountPage(core, account, req, { pendingEmail: email });
  }));

  router.post('/account/email/confirm', page(async (req, res, account) => {
    await core.accounts.changeEmail(account.id, String(req.body.email ?? ''), String(req.body.code ?? ''));
    res.redirect(303, '/account');
  }));

  router.post('/account/profile', page(async (req, res, account) => {
    await core.coreProfiles.edit(account.id, String(req.body.edits ?? ''));
    res.redirect(303, '/account#profile');
  }));

  router.post('/account/time-zone', page(async (req, res, account) => {
    await core.moods.setTimeZone(account.id, String(req.body.time_zone ?? '').trim());
    res.redirect(303, '/account#time-zone');
  }));

  router.post('/mcp/tokens', page(async (req, _res, account) => {
    const { token } = await core.tokens.create(account.id, String(req.body.name ?? '').trim());
    return accountPage(core, account, req, { newToken: token });
  }));

  router.post('/mcp/tokens/:id/revoke', page(async (req, res, account) => {
    await core.tokens.revoke(account.id, Number(req.params.id));
    res.redirect(303, '/account#mcp');
  }));

  router.get('/now', redirect('/feed'));
  router.get('/connect', redirect('/explore/directory'));
  router.get('/connections', redirect('/explore'));
  router.get('/me', redirect('/account#profile'));
  // A form posted from a page loaded before the move keeps working.
  for (const [from, to] of [['refresh', 'refresh'], ['done', 'done'], ['dismiss', 'dismiss'], ['mismatch', 'not-the-same-person']]) {
    router.post(`/now/${from}`, (_req, res) => res.redirect(308, `/feed/${to}`));
  }

  return router;
}
