# Gateway

A copy of your context from every social platform you use, and moods that decide what you see. See issue #1 for the spec, `GLOSSARY.md` for the language and `docs/adr/` for decisions.

## Run

Needs Node 24+ and PostgreSQL.

```sh
npm install
export DATABASE_URL=postgres://… SESSION_SECRET=…
npm start
```

On start, Gateway migrates the database and loads the Directory from `data/directory.json`. Anyone can sign up with an email address and a 6-digit code.

| Variable | |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `RESEND_API_KEY` | Resend key for sending sign-in codes; without it, codes are printed to the server log |
| `MAIL_FROM` | Sender address on a domain verified in Resend, e.g. `Gateway <login@example.com>`; required with `RESEND_API_KEY` |
| `SESSION_SECRET` | Signs session cookies |
| `INFERCOM_API_KEY` | Infercom key for generation and the core profile; without it, runs fail with a clear error |
| `INFERCOM_MODEL` | Defaults to `gpt-oss-120b` |
| `GENERATION_TOKEN_BUDGET` | Prompt budget per run, default 30000 |
| `PORT` | Defaults to 3000 |

## Deploy

Railway: one service from this repo plus a Railway Postgres. `railway.json` sets the start command. Set the variables above on the service (`DATABASE_URL` from the Postgres plugin, `NODE_ENV=production` for secure cookies).

## Test

Tests run against a real PostgreSQL server and create a throwaway database per test file.

```sh
docker run -d --name gateway-pg -e POSTGRES_USER=gateway -e POSTGRES_PASSWORD=gateway -e POSTGRES_DB=gateway -p 55432:5432 postgres:17
npm test            # or TEST_DATABASE_URL=postgres://… npm test
npm run typecheck
INFERCOM_API_KEY=… npm run check:infercom   # one real generation, not part of npm test
```
