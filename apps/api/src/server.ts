import { loadConfig } from './config.js';
import { buildApp } from './app.js';

async function start() {
  const config = loadConfig();
  const app = await buildApp({ config });

  await app.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`Route Planner API listening on http://localhost:${config.port}`);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
