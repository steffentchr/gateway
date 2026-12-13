import { createGateway } from './gateway.ts';
import { DEFAULT_MODEL, InfercomLlm } from './generation/llm.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const gateway = await createGateway({
  databaseUrl: required('DATABASE_URL'),
  users: required('GATEWAY_USERS'),
  sessionSecret: required('SESSION_SECRET'),
  secureCookies: process.env.NODE_ENV === 'production',
  llm: process.env.INFERCOM_API_KEY ? new InfercomLlm(process.env.INFERCOM_API_KEY, process.env.INFERCOM_MODEL || DEFAULT_MODEL) : undefined,
  budgetTokens: process.env.GENERATION_TOKEN_BUDGET ? Number(process.env.GENERATION_TOKEN_BUDGET) : undefined,
});

gateway.scheduler.start();

const port = Number(process.env.PORT ?? 3000);
const server = gateway.app.listen(port, () => console.log(`Gateway listening on :${port}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => gateway.close().then(() => process.exit(0))));
}
