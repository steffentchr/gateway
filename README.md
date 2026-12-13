# Gateway

A copy of your context from every social platform you use, and moods that decide what you see. See issue #1 for the spec, `GLOSSARY.md` for the language and `docs/adr/` for decisions.

## Run

Needs Node 24+ and PostgreSQL.

```sh
npm install
export DATABASE_URL=postgres://… SESSION_SECRET=… GATEWAY_USERS="$(npm run -s hash-password -- steffen 'a password')"
npm start
```

On start, Gateway migrates the database and loads the Directory from `data/directory.json`.

| Variable | |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `GATEWAY_USERS` | Comma-separated `username:scrypt$salt$key` entries; `npm run hash-password -- <user> <password>` prints one |
| `SESSION_SECRET` | Signs session cookies |
| `PORT` | Defaults to 3000 |

## Deploy

Railway: one service from this repo plus a Railway Postgres. `railway.json` sets the start command. Set the variables above on the service (`DATABASE_URL` from the Postgres plugin, `NODE_ENV=production` for secure cookies).

## Test

Tests run against a real PostgreSQL server and create a throwaway database per test file.

```sh
docker run -d --name gateway-pg -e POSTGRES_USER=gateway -e POSTGRES_PASSWORD=gateway -e POSTGRES_DB=gateway -p 55432:5432 postgres:17
npm test            # or TEST_DATABASE_URL=postgres://… npm test
npm run typecheck
```
