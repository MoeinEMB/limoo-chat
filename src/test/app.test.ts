import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  DEFAULT_MODEL,
  loadConfig,
  parseSeedUsersJson,
  type AppConfig,
} from '../config.js';
import { MemoryStore } from '../db/memory.js';
import { hashPassword } from '../security/password.js';
import { createAppServer } from '../server.js';
import { AdaptionHttpClient } from '../services/adaption.js';

interface TestServerContext {
  baseUrl: string;
  server: http.Server;
  store: MemoryStore;
  setNow: (date: Date) => void;
  capturedUpstreamRequests: Array<{ url: string; authHeader: string | null; body: Record<string, unknown> }>;
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie, 'Expected Set-Cookie header');
  const firstPart = setCookie.split(';')[0];
  assert.ok(firstPart && firstPart.startsWith('fc_session='), 'Expected fc_session cookie');
  return firstPart;
}

async function createTestServer(overrides?: Partial<AppConfig>): Promise<TestServerContext> {
  const store = new MemoryStore();
  const aliceHash = hashPassword('AlicePass123!', 100_000);
  const bobHash = hashPassword('BobPass456!', 100_000);

  const seedUsers = [
    { username: 'alice', displayName: 'آلیس', passwordHash: aliceHash },
    { username: 'bob', displayName: 'بابک', passwordHash: bobHash },
  ];

  await store.initSchema();
  await store.syncSeedUsers(seedUsers, ['alice']);

  const capturedUpstreamRequests: TestServerContext['capturedUpstreamRequests'] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);

    if (url.endsWith('/models')) {
      return new Response(
        JSON.stringify({
          data: [
            { id: 'gpt-4o-mini' },
            { id: 'glm-5.3-flash' },
            { id: 'hidden-model-x' },
            { id: 'deepseek-v4.1-flash-1017' },
            { id: 'gemma-4-31b-it' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const bodyText = typeof init?.body === 'string' ? init.body : '{}';
    const body = JSON.parse(bodyText) as Record<string, unknown>;
    capturedUpstreamRequests.push({
      url,
      authHeader: headers.get('authorization'),
      body,
    });

    const modelName = String(body.model || DEFAULT_MODEL);
    const encoder = new TextEncoder();
    const chunks = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'سلام! ' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: `پاسخ از ${modelName}` } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 45 } })}\n\n`,
      'data: [DONE]\n\n',
    ];

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };

  let currentTime = new Date('2026-06-01T10:00:00.000Z');
  const config: AppConfig = {
    port: 0,
    nodeEnv: 'production',
    isProduction: true,
    databaseUrl: 'postgres://mock/test',
    databaseSsl: false,
    databaseSslRejectUnauthorized: false,
    adaptionApiKey: 'sk-llm-super-secret-key-test-only',
    adaptionBaseUrl: 'https://api.example-llm.test/v1',
    defaultModel: 'gpt-4o-mini',
    excludedModels: ['hidden-model-x'],
    sessionSecret: 'test-session-secret-with-more-than-thirty-two-characters-12345',
    sessionTtlDays: 7,
    rateLimitPerMinute: 10,
    rateLimitPerDay: 150,
    adminUsernames: ['alice'],
    seedUsers,
    ...overrides,
  };

  const adaptionClient = new AdaptionHttpClient({
    baseUrl: config.adaptionBaseUrl,
    apiKey: config.adaptionApiKey,
    defaultModel: config.defaultModel,
    excludedModels: config.excludedModels,
    fetchFn: mockFetch,
  });

  const server = createAppServer({
    config,
    store,
    adaptionClient,
    nowFn: () => currentTime,
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    server,
    store,
    setNow: (date: Date) => {
      currentTime = date;
    },
    capturedUpstreamRequests,
  };
}

describe('Limoo Chat API & Security Integration Tests', () => {
  let ctx: TestServerContext;

  before(async () => {
    ctx = await createTestServer();
  });

  after(async () => {
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    await ctx.store.close();
  });

  it('responds 200 to /healthz and /kaithhealth health checks and applies strict security headers', async () => {
    const healthRes = await fetch(`${ctx.baseUrl}/kaithhealth`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { status: string };
    assert.equal(healthJson.status, 'ok');

    const homeRes = await fetch(`${ctx.baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const csp = homeRes.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.equal(homeRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(homeRes.headers.get('strict-transport-security'));

    // Ensure frontend HTML never leaks API key, upstream provider name, or personal wording
    const html = await homeRes.text();
    assert.doesNotMatch(html, /sk-llm-super-secret-key-test-only/);
    assert.doesNotMatch(html, /adaption/i);
    assert.doesNotMatch(html, /خانواد/);
    assert.match(html, /لیمو چت/);
    assert.match(html, /manifest\.webmanifest/);

    // Verify generic LLM_* env var aliases work cleanly
    const cfg = loadConfig({
      NODE_ENV: 'development',
      LLM_API_KEY: 'sk-generic-key',
      LLM_BASE_URL: 'https://openrouter.ai/api/v1/',
      LLM_DEFAULT_MODEL: 'gemma-4-31b-it',
      LLM_EXCLUDED_MODELS: 'foo, bar',
    });
    assert.equal(cfg.adaptionApiKey, 'sk-generic-key');
    assert.equal(cfg.adaptionBaseUrl, 'https://openrouter.ai/api/v1');
    assert.equal(cfg.defaultModel, 'gemma-4-31b-it');
    assert.deepEqual(cfg.excludedModels, ['foo', 'bar']);

    // Verify PWA manifest, service worker, and PNG icons
    const manifestRes = await fetch(`${ctx.baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      display: string;
      icons: Array<{ src: string }>;
    };
    assert.equal(manifest.name, 'لیمو چت');
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.icons.some((i) => i.src === '/icons/icon-192.png'));

    const swRes = await fetch(`${ctx.baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    const iconRes = await fetch(`${ctx.baseUrl}/icons/icon-192.png`);
    assert.equal(iconRes.status, 200);
  });

  it('rejects plaintext passwords in SEED_USERS_JSON and blocks public registration', async () => {
    assert.throws(
      () =>
        parseSeedUsersJson(
          JSON.stringify([{ username: 'test', displayName: 'Test', password: 'plaintext123' }])
        ),
      /must not contain plaintext/i
    );

    const regRes = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hacker', password: 'password123' }),
    });
    assert.equal(regRes.status, 404);
  });

  it('handles valid/invalid login, secure cookies, and logout revocation', async () => {
    // Wrong password
    const badPassRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'WrongPassword!' }),
    });
    assert.equal(badPassRes.status, 401);

    // Unknown user
    const unknownRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'stranger', password: 'SomePassword123!' }),
    });
    assert.equal(unknownRes.status, 401);

    // Valid login
    const okRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'AlicePass123!' }),
    });
    assert.equal(okRes.status, 200);
    const setCookieHeader = okRes.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /Secure/i);
    assert.match(setCookieHeader, /SameSite=Lax/i);

    const cookie = extractSessionCookie(okRes);
    const body = (await okRes.json()) as {
      authenticated: boolean;
      defaultModel: string;
      models: Array<{ id: string }>;
      user: { username: string; displayName: string };
    };
    assert.equal(body.authenticated, true);
    assert.equal(body.defaultModel, 'gpt-4o-mini');
    assert.deepEqual(
      body.models.map((m) => m.id),
      ['gpt-4o-mini', 'gemma-4-31b-it', 'deepseek-v4.1-flash-1017', 'glm-5.3-flash']
    );
    assert.equal(body.user.username, 'alice');

    // Logout revokes session
    const logoutRes = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    const afterLogoutJson = (await afterLogoutMe.json()) as { authenticated: boolean };
    assert.equal(afterLogoutJson.authenticated, false);
  });

  it('streams chat responses from mocked OpenAI-compatible API and isolates user histories strictly', async () => {
    // Login as Alice
    const aliceLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'AlicePass123!' }),
    });
    const aliceCookie = extractSessionCookie(aliceLogin);

    // Login as Bob
    const bobLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: 'BobPass456!' }),
    });
    const bobCookie = extractSessionCookie(bobLogin);

    // Alice sends a Persian streaming chat message using deepseek model
    const chatRes = await fetch(`${ctx.baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: aliceCookie,
      },
      body: JSON.stringify({
        message: 'سلام! یک شعر کوتاه بگو.',
        model: 'deepseek-v4.1-flash-1017',
      }),
    });
    assert.equal(chatRes.status, 200);
    assert.match(chatRes.headers.get('content-type') || '', /text\/event-stream/);

    const sseText = await chatRes.text();
    assert.match(sseText, /event: meta/);
    assert.match(sseText, /event: delta/);
    assert.match(sseText, /سلام! /);
    assert.match(sseText, /پاسخ از deepseek-v4\.1-flash-1017/);
    assert.match(sseText, /event: done/);
    assert.doesNotMatch(sseText, /sk-llm-super-secret-key-test-only/);

    // Verify upstream request had Bearer API key and correct OpenAI-compatible endpoint
    const lastUpstream = ctx.capturedUpstreamRequests.at(-1);
    assert.ok(lastUpstream);
    assert.equal(lastUpstream.url, 'https://api.example-llm.test/v1/chat/completions');
    assert.equal(lastUpstream.authHeader, 'Bearer sk-llm-super-secret-key-test-only');
    assert.equal(lastUpstream.body.model, 'deepseek-v4.1-flash-1017');
    assert.equal(lastUpstream.body.stream, true);

    // Alice sees her conversation and saved messages
    const aliceListRes = await fetch(`${ctx.baseUrl}/api/conversations`, {
      headers: { Cookie: aliceCookie },
    });
    const aliceList = (await aliceListRes.json()) as { conversations: Array<{ id: string }> };
    assert.equal(aliceList.conversations.length, 1);
    const aliceConvId = aliceList.conversations[0]!.id;

    const aliceConvRes = await fetch(`${ctx.baseUrl}/api/conversations/${aliceConvId}`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(aliceConvRes.status, 200);
    const aliceConvData = (await aliceConvRes.json()) as {
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(aliceConvData.messages.length, 2);
    assert.equal(aliceConvData.messages[0]!.role, 'user');
    assert.equal(aliceConvData.messages[1]!.role, 'assistant');
    assert.equal(aliceConvData.messages[1]!.content, 'سلام! پاسخ از deepseek-v4.1-flash-1017');

    // Bob MUST NOT see, read, post into, or delete Alice's conversation
    const bobListRes = await fetch(`${ctx.baseUrl}/api/conversations`, {
      headers: { Cookie: bobCookie },
    });
    const bobList = (await bobListRes.json()) as { conversations: Array<{ id: string }> };
    assert.equal(bobList.conversations.length, 0);

    const bobReadRes = await fetch(`${ctx.baseUrl}/api/conversations/${aliceConvId}`, {
      headers: { Cookie: bobCookie },
    });
    assert.equal(bobReadRes.status, 404);

    const bobChatIntoAliceRes = await fetch(`${ctx.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({ conversationId: aliceConvId, message: 'تلاش غیرمجاز', model: DEFAULT_MODEL }),
    });
    assert.equal(bobChatIntoAliceRes.status, 404);

    const bobDeleteRes = await fetch(`${ctx.baseUrl}/api/conversations/${aliceConvId}`, {
      method: 'DELETE',
      headers: { Cookie: bobCookie },
    });
    assert.equal(bobDeleteRes.status, 404);

    // Alice can delete her own conversation
    const aliceDeleteRes = await fetch(`${ctx.baseUrl}/api/conversations/${aliceConvId}`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie },
    });
    assert.equal(aliceDeleteRes.status, 200);
  });

  it('enforces per-minute and daily rate limits independently per user', async () => {
    const rateCtx = await createTestServer({
      rateLimitPerMinute: 2,
      rateLimitPerDay: 3,
    });

    try {
      const aliceLogin = await fetch(`${rateCtx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'AlicePass123!' }),
      });
      const aliceCookie = extractSessionCookie(aliceLogin);

      const bobLogin = await fetch(`${rateCtx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'bob', password: 'BobPass456!' }),
      });
      const bobCookie = extractSessionCookie(bobLogin);

      // Alice sends 2 messages within the same minute -> both succeed
      for (let i = 1; i <= 2; i += 1) {
        const res = await fetch(`${rateCtx.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
          body: JSON.stringify({ message: `پیام ${i}`, model: 'gemma-4-31b-it' }),
        });
        assert.equal(res.status, 200);
        await res.text();
      }

      // 3rd message in same minute -> 429
      const thirdInMin = await fetch(`${rateCtx.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
        body: JSON.stringify({ message: 'پیام سوم', model: 'gemma-4-31b-it' }),
      });
      assert.equal(thirdInMin.status, 429);
      assert.ok(thirdInMin.headers.get('retry-after'));

      // Bob is NOT rate-limited by Alice's usage
      const bobRes = await fetch(`${rateCtx.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
        body: JSON.stringify({ message: 'پیام بابک', model: 'glm-5.3-flash' }),
      });
      assert.equal(bobRes.status, 200);
      await bobRes.text();

      // Advance time by 2 minutes -> Alice can send 3rd message of the day
      rateCtx.setNow(new Date('2026-06-01T10:02:00.000Z'));
      const thirdOfDay = await fetch(`${rateCtx.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
        body: JSON.stringify({ message: 'پیام سوم روز', model: 'glm-5.3-flash' }),
      });
      assert.equal(thirdOfDay.status, 200);
      await thirdOfDay.text();

      // Advance another 2 minutes -> 4th message hits daily cap (3/day) -> 429
      rateCtx.setNow(new Date('2026-06-01T10:04:00.000Z'));
      const fourthOfDay = await fetch(`${rateCtx.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
        body: JSON.stringify({ message: 'پیام چهارم روز', model: 'glm-5.3-flash' }),
      });
      assert.equal(fourthOfDay.status, 429);
    } finally {
      await new Promise<void>((resolve) => rateCtx.server.close(() => resolve()));
      await rateCtx.store.close();
    }
  });

  it('supports waitlist signup, blocks login until admin approves, and allows admin revocation', async () => {
    // 1. New user submits waitlist request
    const reqRes = await fetch(`${ctx.baseUrl}/api/auth/request-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'سارا',
        username: 'sara',
        password: 'SaraPassword123!',
        note: 'دوست مدیر هستم',
      }),
    });
    assert.equal(reqRes.status, 201);

    // 2. Pending user cannot log in yet (403)
    const pendingLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sara', password: 'SaraPassword123!' }),
    });
    assert.equal(pendingLogin.status, 403);

    // 3. Non-admin (bob) cannot access admin endpoints
    const bobLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: 'BobPass456!' }),
    });
    const bobCookie = extractSessionCookie(bobLogin);
    const bobAdminRes = await fetch(`${ctx.baseUrl}/api/admin/users`, {
      headers: { Cookie: bobCookie },
    });
    assert.equal(bobAdminRes.status, 403);

    // 4. Admin (alice) lists users, sees sara pending (with no passwordHash), and approves sara
    const aliceLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'AlicePass123!' }),
    });
    const aliceLoginJson = (await aliceLogin.json()) as {
      user: { role: string };
      pendingRequestsCount: number;
    };
    assert.equal(aliceLoginJson.user.role, 'admin');
    assert.equal(aliceLoginJson.pendingRequestsCount, 1);
    const aliceCookie = extractSessionCookie(aliceLogin);

    const adminListRes = await fetch(`${ctx.baseUrl}/api/admin/users`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(adminListRes.status, 200);
    const adminListText = await adminListRes.text();
    assert.doesNotMatch(adminListText, /passwordHash/i);
    const adminList = JSON.parse(adminListText) as {
      users: Array<{ id: number; username: string; status: string; requestNote: string }>;
    };
    const sara = adminList.users.find((u) => u.username === 'sara');
    assert.ok(sara);
    assert.equal(sara.status, 'pending');
    assert.equal(sara.requestNote, 'دوست مدیر هستم');

    const approveRes = await fetch(`${ctx.baseUrl}/api/admin/users/${sara.id}/approve`, {
      method: 'POST',
      headers: { Cookie: aliceCookie },
    });
    assert.equal(approveRes.status, 200);

    // 5. Sara can now log in!
    const saraLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sara', password: 'SaraPassword123!' }),
    });
    assert.equal(saraLogin.status, 200);
    const saraCookie = extractSessionCookie(saraLogin);

    // 6. Admin disables Sara -> Sara's existing session is immediately invalidated
    const disableRes = await fetch(`${ctx.baseUrl}/api/admin/users/${sara.id}/disable`, {
      method: 'POST',
      headers: { Cookie: aliceCookie },
    });
    assert.equal(disableRes.status, 200);

    const saraMeAfter = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: saraCookie },
    });
    const saraMeJson = (await saraMeAfter.json()) as { authenticated: boolean };
    assert.equal(saraMeJson.authenticated, false);

    // 7. Admin deletes waitlist user
    const delRes = await fetch(`${ctx.baseUrl}/api/admin/users/${sara.id}`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie },
    });
    assert.equal(delRes.status, 200);
  });

  it('supports harness operations: pin, rename, edit, regenerate, branch, export, search, memory, assistants, attachments & telemetry', async () => {
    // Login as Alice (admin)
    const aliceLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'AlicePass123!' }),
    });
    const aliceCookie = extractSessionCookie(aliceLogin);

    // 1. Set Custom Instructions, Memory, and Custom Assistant
    const prefRes = await fetch(`${ctx.baseUrl}/api/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ customInstructions: 'همیشه کوتاه جواب بده' }),
    });
    assert.equal(prefRes.status, 200);

    const memRes = await fetch(`${ctx.baseUrl}/api/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ content: 'کاربر برنامه‌نویس TypeScript است' }),
    });
    assert.equal(memRes.status, 201);

    const asstRes = await fetch(`${ctx.baseUrl}/api/assistants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        name: 'ویراستار',
        icon: '✍️',
        systemPrompt: 'نقش ویراستار حرفه‌ای فارسی را بازی کن.',
        model: DEFAULT_MODEL,
        temperature: 0.3,
      }),
    });
    assert.equal(asstRes.status, 201);
    const asstData = (await asstRes.json()) as { assistant: { id: string } };

    // 2. Send multimodal message (text + image + file attachment) using the assistant
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const chatRes = await fetch(`${ctx.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        message: 'این فایل و تصویر را بررسی کن',
        model: 'gemma-4-31b-it',
        assistantId: asstData.assistant.id,
        temperature: 0.4,
        attachments: [
          { kind: 'image', filename: 'snap.png', dataUrl: tinyPng },
          { kind: 'file', filename: 'notes.txt', mimeType: 'text/plain', contentText: 'محتوای فایل نمونه' },
        ],
      }),
    });
    assert.equal(chatRes.status, 200);
    const sse = await chatRes.text();
    assert.match(sse, /event: usage/);
    const convId = sse.match(/"conversationId":"([^"]+)"/)?.[1];
    const userMsgId = Number(sse.match(/"userMessageId":(\d+)/)?.[1]);
    const asstMsgId = Number(sse.match(/"messageId":(\d+)/)?.[1]);
    assert.ok(convId && userMsgId && asstMsgId);

    // Verify system prompt got instructions + memory + assistant AND user turn got multimodal content
    const upstream = ctx.capturedUpstreamRequests.at(-1);
    assert.ok(upstream);
    const msgs = upstream.body.messages as Array<{ role: string; content: unknown }>;
    const sysText = String(msgs[0]?.content || '');
    assert.match(sysText, /همیشه کوتاه جواب بده/);
    assert.match(sysText, /TypeScript/);
    assert.match(sysText, /ویراستار حرفه‌ای/);
    assert.ok(Array.isArray(msgs[1]?.content), 'Expected multimodal content parts array');

    // 3. Pin, Rename, Export, Search, Branch
    const patchRes = await fetch(`${ctx.baseUrl}/api/conversations/${convId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ title: 'گفت‌وگوی پین‌شده', pinned: true }),
    });
    assert.equal(patchRes.status, 200);

    const searchRes = await fetch(`${ctx.baseUrl}/api/search?q=${encodeURIComponent('پین‌شده')}`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as { results: Array<{ conversationId: string }> };
    assert.ok(searchJson.results.some((r) => r.conversationId === convId));

    const exportRes = await fetch(`${ctx.baseUrl}/api/conversations/${convId}/export?format=md`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(exportRes.status, 200);
    assert.match(await exportRes.text(), /# گفت‌وگوی پین‌شده/);

    const branchRes = await fetch(`${ctx.baseUrl}/api/conversations/${convId}/branch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ upToMessageId: asstMsgId }),
    });
    assert.equal(branchRes.status, 201);

    // 4. Regenerate & Edit message
    const regenRes = await fetch(`${ctx.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        conversationId: convId,
        mode: 'regenerate',
        targetMessageId: asstMsgId,
        model: DEFAULT_MODEL,
      }),
    });
    assert.equal(regenRes.status, 200);
    await regenRes.text();

    const editRes = await fetch(`${ctx.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        conversationId: convId,
        mode: 'edit',
        targetMessageId: userMsgId,
        message: 'پیام ویرایش‌شده',
        model: DEFAULT_MODEL,
      }),
    });
    assert.equal(editRes.status, 200);
    await editRes.text();

    // 5. Admin Telemetry, Per-User Quota, Password Reset & Attachment Prune
    const usageRes = await fetch(`${ctx.baseUrl}/api/admin/usage?days=30`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(usageRes.status, 200);
    const usageJson = (await usageRes.json()) as {
      summary: { totalRequests: number; totalPromptTokens: number };
    };
    assert.ok(usageJson.summary.totalRequests >= 3);
    assert.ok(usageJson.summary.totalPromptTokens >= 360);

    const bobUser = await ctx.store.getUserByUsername('bob');
    assert.ok(bobUser);
    const quotaRes = await fetch(`${ctx.baseUrl}/api/admin/users/${bobUser.id}/quota`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ perMinute: 5, perDay: 50 }),
    });
    assert.equal(quotaRes.status, 200);

    const resetPassRes = await fetch(`${ctx.baseUrl}/api/admin/users/${bobUser.id}/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ password: 'NewBobPassword789!' }),
    });
    assert.equal(resetPassRes.status, 200);

    const bobNewLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: 'NewBobPassword789!' }),
    });
    assert.equal(bobNewLogin.status, 200);

    const pruneRes = await fetch(`${ctx.baseUrl}/api/admin/attachments/prune`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ olderThanDays: 30 }),
    });
    assert.equal(pruneRes.status, 200);
  });
});
