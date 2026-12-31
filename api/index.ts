import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig } from '../src/config.js';
import { PostgresStore } from '../src/db/postgres.js';
import { createRequestHandler, type RequestHandler } from '../src/server.js';

let initializedHandler: RequestHandler | null = null;
let initPromise: Promise<RequestHandler> | null = null;

async function getHandler(): Promise<RequestHandler> {
  if (initializedHandler) {
    return initializedHandler;
  }

  if (!initPromise) {
    initPromise = (async () => {
      const config = loadConfig();
      if (!config.databaseUrl) {
        throw new Error('DATABASE_URL (or POSTGRES_URL) is required.');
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

      const handler = createRequestHandler({ config, store });
      initializedHandler = handler;
      return handler;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }

  return initPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const requestHandler = await getHandler();
    await requestHandler(req, res);
  } catch (err) {
    console.error('[vercel handler init error]', err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'خطا در راه‌اندازی سرور. لطفاً تنظیمات محیطی را بررسی کنید.' }));
    }
  }
}
