import { loadConfig } from './config.js';
import { PostgresStore } from './db/postgres.js';
import { createAppServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();

  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to start the server.');
  }

  const store = new PostgresStore({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl,
    sslRejectUnauthorized: config.databaseSslRejectUnauthorized,
  });

  await store.initSchema();
  if (config.seedUsers.length > 0) {
    await store.syncSeedUsers(config.seedUsers, config.adminUsernames);
  }

  const server = createAppServer({ config, store });

  await new Promise<void>((resolve) => {
    server.listen(config.port, '0.0.0.0', () => {
      console.log(
        `limoo-chat listening on http://0.0.0.0:${config.port} (env=${config.nodeEnv}, users=${config.seedUsers.length})`
      );
      resolve();
    });
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
