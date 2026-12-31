import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MODEL,
  normalizeUsername,
  type AppConfig,
  type ModelInfo,
} from './config.js';
import type {
  AttachmentInput,
  ConversationSettings,
  Store,
  UserRecord,
} from './db/store.js';
import { applySecurityHeaders, verifySameOrigin } from './security/headers.js';
import { hashPassword, verifyPassword } from './security/password.js';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSignedCookieValue,
  generateSessionToken,
  hashSessionToken,
  isSecureRequest,
  parseCookies,
  verifySignedCookieValue,
} from './security/session.js';
import {
  AdaptionHttpClient,
  UpstreamApiError,
  type AdaptionClient,
  type ReasoningEffort,
} from './services/adaption.js';
import {
  approximateTokenCount,
  buildMultimodalHistory,
  buildSystemPrompt,
  estimateCredits,
} from './services/context.js';
import { LoginAttemptLimiter, checkUserChatRateLimit } from './services/rateLimit.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const SHARED_MARKDOWN_PATH = path.join(__dirname, 'shared', 'markdown.js');

const MAX_JSON_BODY_BYTES = 1_500_000;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_ATTACHMENTS_PER_MSG = 3;
const MAX_IMAGE_DATA_URL_CHARS = 480_000;
const MAX_FILE_TEXT_CHARS = 30_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export interface CreateServerOptions {
  config: AppConfig;
  store: Store;
  adaptionClient?: AdaptionClient;
  nowFn?: () => Date;
}

class HttpError extends Error {
  readonly status: number;
  readonly retryAfter?: number;

  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed !== undefined) {
    if (typeof preParsed === 'string') {
      if (!preParsed.trim()) return {};
      let parsed: unknown;
      try {
        parsed = JSON.parse(preParsed);
      } catch {
        throw new HttpError(400, 'فرمت درخواست نامعتبر است.');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new HttpError(400, 'بدنه درخواست باید یک آبجکت JSON باشد.');
      }
      return parsed as Record<string, unknown>;
    }
    if (Buffer.isBuffer(preParsed)) {
      if (preParsed.length === 0) return {};
      let parsed: unknown;
      try {
        parsed = JSON.parse(preParsed.toString('utf8'));
      } catch {
        throw new HttpError(400, 'فرمت درخواست نامعتبر است.');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new HttpError(400, 'بدنه درخواست باید یک آبجکت JSON باشد.');
      }
      return parsed as Record<string, unknown>;
    }
    if (preParsed && typeof preParsed === 'object' && !Array.isArray(preParsed)) {
      return preParsed as Record<string, unknown>;
    }
    throw new HttpError(400, 'بدنه درخواست باید یک آبجکت JSON باشد.');
  }

  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new HttpError(413, 'حجم درخواست یا فایل پیوست بیش از حد مجاز است.');
    }
    chunks.push(buf);
  }

  if (total === 0) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'فرمت درخواست نامعتبر است.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'بدنه درخواست باید یک آبجکت JSON باشد.');
  }
  return parsed as Record<string, unknown>;
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]!.trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function makeConversationTitle(firstMessage: string): string {
  const singleLine = firstMessage.replace(/\s+/g, ' ').trim();
  if (!singleLine) return 'گفت‌وگوی جدید';
  return singleLine.length > 48 ? `${singleLine.slice(0, 48)}…` : singleLine;
}

function parseAttachments(raw: unknown): AttachmentInput[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  if (raw.length > MAX_ATTACHMENTS_PER_MSG) {
    throw new HttpError(400, `حداکثر ${MAX_ATTACHMENTS_PER_MSG} فایل پیوست در هر پیام مجاز است.`);
  }

  const result: AttachmentInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpError(400, 'فرمت فایل پیوست نامعتبر است.');
    }
    const rec = item as Record<string, unknown>;
    const kind = rec.kind === 'image' ? 'image' : rec.kind === 'file' ? 'file' : null;
    if (!kind) {
      throw new HttpError(400, 'نوع فایل پیوست پشتیبانی نمی‌شود.');
    }

    const filename =
      typeof rec.filename === 'string' && rec.filename.trim()
        ? rec.filename.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120)
        : kind === 'image'
          ? 'image.webp'
          : 'document.txt';

    if (kind === 'image') {
      const dataUrl = typeof rec.dataUrl === 'string' ? rec.dataUrl.trim() : '';
      if (!IMAGE_DATA_URL_REGEX.test(dataUrl)) {
        throw new HttpError(400, 'فرمت تصویر پیوست معتبر نیست (فقط PNG/JPEG/WebP/GIF).');
      }
      if (dataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
        throw new HttpError(400, 'حجم تصویر پیوست پس از فشرده‌سازی بیش از حد مجاز است.');
      }
      const mimeMatch = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
      result.push({
        kind: 'image',
        filename,
        mimeType: mimeMatch?.[1]?.toLowerCase() ?? 'image/webp',
        sizeBytes: Math.round((dataUrl.length * 3) / 4),
        contentText: '',
        dataUrl,
      });
    } else {
      const contentText = typeof rec.contentText === 'string' ? rec.contentText : '';
      if (!contentText.trim()) {
        throw new HttpError(400, `فایل «${filename}» متن قابل‌خواندنی ندارد.`);
      }
      if (contentText.length > MAX_FILE_TEXT_CHARS) {
        throw new HttpError(400, `متن فایل «${filename}» بیش از حد طولانی است.`);
      }
      const mimeType =
        typeof rec.mimeType === 'string' && rec.mimeType.trim()
          ? rec.mimeType.trim().slice(0, 80)
          : 'text/plain';
      result.push({
        kind: 'file',
        filename,
        mimeType,
        sizeBytes: Buffer.byteLength(contentText, 'utf8'),
        contentText,
        dataUrl: '',
      });
    }
  }
  return result;
}

function parseReasoningEffort(raw: unknown): ReasoningEffort | undefined {
  if (raw === 'none' || raw === 'low' || raw === 'medium' || raw === 'high') {
    return raw;
  }
  return undefined;
}

function parseTemperature(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.min(1.5, Math.max(0, Number(raw.toFixed(2))));
}

function formatConversationMarkdown(
  title: string,
  messages: Array<{ role: string; content: string; model: string | null; createdAt: string }>
): string {
  const lines: string[] = [`# ${title}`, ''];
  for (const m of messages) {
    const speaker = m.role === 'user' ? 'کاربر' : `لیمو${m.model ? ` (${m.model})` : ''}`;
    lines.push(`## ${speaker}`, '', m.content, '', '---', '');
  }
  return lines.join('\n');
}

function writeSseEvent(res: ServerResponse, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function serveStaticFile(
  res: ServerResponse,
  filePath: string,
  contentType: string,
  cacheControl: string
): Promise<void> {
  const content = await fs.readFile(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'Content-Length': content.length,
  });
  res.end(content);
}

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

export function createRequestHandler(options: CreateServerOptions): RequestHandler {
  const { config, store } = options;
  const nowFn = options.nowFn ?? (() => new Date());
  const adaptionClient =
    options.adaptionClient ??
    new AdaptionHttpClient({
      baseUrl: config.adaptionBaseUrl,
      apiKey: config.adaptionApiKey,
      defaultModel: config.defaultModel,
      excludedModels: config.excludedModels,
    });
  const loginLimiter = new LoginAttemptLimiter();
  const waitlistLimiter = new LoginAttemptLimiter(5, 60 * 60_000);

  async function authenticateRequest(
    req: IncomingMessage
  ): Promise<{ user: UserRecord; tokenHash: string } | null> {
    const cookies = parseCookies(req.headers.cookie);
    const signedCookie = cookies[SESSION_COOKIE_NAME];
    if (!signedCookie) return null;

    const token = verifySignedCookieValue(signedCookie, config.sessionSecret);
    if (!token) return null;

    const tokenHash = hashSessionToken(token);
    const found = await store.getSessionWithUser(tokenHash, nowFn());
    if (!found) return null;
    return { user: found.user, tokenHash };
  }

  function requireSameOriginForMutation(req: IncomingMessage): void {
    if (!verifySameOrigin(req)) {
      throw new HttpError(403, 'درخواست از مبدا نامعتبر رد شد.');
    }
  }

  async function getAvailableModels(): Promise<{ models: ModelInfo[]; defaultModel: string }> {
    const models = await adaptionClient.listModels();
    const preferred = config.defaultModel || DEFAULT_MODEL;
    const defaultModel = models.some((m) => m.id === preferred)
      ? preferred
      : (models[0]?.id ?? preferred);
    return { models, defaultModel };
  }

  function getEffectiveLimits(user: UserRecord): { perMinute: number; perDay: number } {
    return {
      perMinute: user.rateLimitPerMinute ?? config.rateLimitPerMinute,
      perDay: user.rateLimitPerDay ?? config.rateLimitPerDay,
    };
  }

  async function buildAuthPayload(user: UserRecord): Promise<Record<string, unknown>> {
    const eff = getEffectiveLimits(user);
    const [counts, modelData, pendingCount, preferences, assistants] = await Promise.all([
      store.getRateLimitCounts(user.id, nowFn()),
      getAvailableModels(),
      user.role === 'admin' ? store.countPendingUsers() : Promise.resolve(0),
      store.getUserPreferences(user.id),
      store.listAssistants(user.id),
    ]);

    return {
      authenticated: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
      },
      pendingRequestsCount: pendingCount,
      models: modelData.models,
      defaultModel: preferences.defaultModel || modelData.defaultModel,
      preferences,
      assistants,
      limits: {
        perMinute: eff.perMinute,
        perDay: eff.perDay,
        usedMinute: counts.usedMinute,
        usedDay: counts.usedDay,
      },
    };
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = (req.method || 'GET').toUpperCase();
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    // Health check routes
    if ((method === 'GET' || method === 'HEAD') && (pathname === '/kaithhealth' || pathname === '/healthz')) {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(JSON.stringify({ status: 'ok' }));
      }
      return;
    }

    applySecurityHeaders(req, res, config.isProduction);

    try {
      // Static assets (for standalone Node execution)
      if (method === 'GET' && pathname === '/') {
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'index.html'),
          'text/html; charset=utf-8',
          'no-cache'
        );
        return;
      }
      if (method === 'GET' && pathname === '/styles.css') {
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'styles.css'),
          'text/css; charset=utf-8',
          'public, max-age=300'
        );
        return;
      }
      if (method === 'GET' && pathname === '/client.js') {
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'client.js'),
          'application/javascript; charset=utf-8',
          'public, max-age=300'
        );
        return;
      }
      if (method === 'GET' && pathname === '/artifacts.js') {
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'artifacts.js'),
          'application/javascript; charset=utf-8',
          'public, max-age=300'
        );
        return;
      }
      if (method === 'GET' && pathname === '/shared/markdown.js') {
        await serveStaticFile(
          res,
          SHARED_MARKDOWN_PATH,
          'application/javascript; charset=utf-8',
          'public, max-age=300'
        );
        return;
      }
      if (method === 'GET' && pathname === '/favicon.svg') {
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'favicon.svg'),
          'image/svg+xml',
          'public, max-age=3600'
        );
        return;
      }
      if (method === 'GET' && pathname === '/manifest.webmanifest') {
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'manifest.webmanifest'),
          'application/manifest+json; charset=utf-8',
          'public, max-age=300'
        );
        return;
      }
      if (method === 'GET' && pathname === '/sw.js') {
        res.setHeader('Service-Worker-Allowed', '/');
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'sw.js'),
          'application/javascript; charset=utf-8',
          'no-cache'
        );
        return;
      }
      if (
        method === 'GET' &&
        (pathname === '/icons/icon-192.png' ||
          pathname === '/icons/icon-512.png' ||
          pathname === '/icons/apple-touch-icon.png')
      ) {
        const iconName = path.basename(pathname);
        await serveStaticFile(
          res,
          path.join(PUBLIC_DIR, 'icons', iconName),
          'image/png',
          'public, max-age=86400'
        );
        return;
      }

      // Auth: current user info
      if (method === 'GET' && pathname === '/api/auth/me') {
        const auth = await authenticateRequest(req);
        if (!auth) {
          sendJson(res, 200, { authenticated: false });
          return;
        }
        sendJson(res, 200, await buildAuthPayload(auth.user));
        return;
      }

      // Auth: login
      if (method === 'POST' && pathname === '/api/auth/login') {
        requireSameOriginForMutation(req);
        const body = await readJsonBody(req);
        const username = typeof body.username === 'string' ? normalizeUsername(body.username) : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (!username || !password) {
          throw new HttpError(400, 'نام کاربری و رمز عبور را وارد کنید.');
        }

        const attemptKey = `${getClientIp(req)}:${username}`;
        const limitState = loginLimiter.check(attemptKey);
        if (!limitState.allowed) {
          throw new HttpError(
            429,
            'تعداد تلاش‌های ناموفق ورود بیش از حد مجاز بوده است. لطفاً چند دقیقه بعد دوباره امتحان کنید.',
            limitState.retryAfterSeconds
          );
        }

        const user = await store.getUserByUsername(username);
        const passwordMatches =
          user !== null && (await verifyPassword(password, user.passwordHash));

        if (!passwordMatches || !user) {
          loginLimiter.recordFailure(attemptKey);
          throw new HttpError(401, 'نام کاربری یا رمز عبور اشتباه است.');
        }

        if (user.status === 'pending') {
          throw new HttpError(
            403,
            'حساب شما در صف انتظار تأیید است. پس از تأیید مدیر می‌توانید وارد شوید.'
          );
        }
        if (user.status === 'rejected') {
          throw new HttpError(403, 'درخواست عضویت این حساب تأیید نشده است.');
        }
        if (!user.active || user.status !== 'active') {
          throw new HttpError(403, 'دسترسی این حساب غیرفعال شده است.');
        }

        loginLimiter.reset(attemptKey);
        const token = generateSessionToken();
        const tokenHash = hashSessionToken(token);
        const ttlSeconds = config.sessionTtlDays * 86_400;
        const expiresAt = new Date(nowFn().getTime() + ttlSeconds * 1000);
        await store.createSession(tokenHash, user.id, expiresAt);

        const signedValue = createSignedCookieValue(token, config.sessionSecret);
        const secure = isSecureRequest(req, config.isProduction);
        res.setHeader('Set-Cookie', buildSessionCookieHeader(signedValue, ttlSeconds, secure));

        sendJson(res, 200, await buildAuthPayload(user));
        return;
      }

      // Auth: waitlist access request
      if (method === 'POST' && pathname === '/api/auth/request-access') {
        requireSameOriginForMutation(req);
        const ipKey = `waitlist:${getClientIp(req)}`;
        const wlCheck = waitlistLimiter.check(ipKey);
        if (!wlCheck.allowed) {
          throw new HttpError(
            429,
            'تعداد درخواست‌های عضویت از این دستگاه بیش از حد مجاز بوده است. لطفاً کمی بعد دوباره تلاش کنید.',
            wlCheck.retryAfterSeconds
          );
        }

        const body = await readJsonBody(req);
        const username = typeof body.username === 'string' ? normalizeUsername(body.username) : '';
        const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';

        if (!username || !/^[a-z0-9._-]{3,24}$/.test(username)) {
          throw new HttpError(
            400,
            'نام کاربری باید بین ۳ تا ۲۴ کاراکتر و فقط شامل حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.'
          );
        }
        if (!displayName || displayName.length < 2 || displayName.length > 40) {
          throw new HttpError(400, 'نام نمایشی باید بین ۲ تا ۴۰ کاراکتر باشد.');
        }
        if (password.length < 8 || password.length > 128) {
          throw new HttpError(400, 'رمز عبور باید حداقل ۸ کاراکتر باشد.');
        }

        const existing = await store.getUserByUsername(username);
        if (existing) {
          throw new HttpError(409, 'این نام کاربری قبلاً ثبت شده است. لطفاً نام دیگری انتخاب کنید.');
        }

        waitlistLimiter.recordFailure(ipKey);
        const passwordHash = hashPassword(password);
        await store.createWaitlistUser({
          username,
          displayName,
          passwordHash,
          requestNote: note,
        });

        sendJson(res, 201, {
          ok: true,
          status: 'pending',
          message:
            'درخواست عضویت شما در صف انتظار ثبت شد. پس از تأیید مدیر، می‌توانید با همین نام کاربری و رمز عبور وارد شوید.',
        });
        return;
      }

      // Auth: logout
      if (method === 'POST' && pathname === '/api/auth/logout') {
        requireSameOriginForMutation(req);
        const auth = await authenticateRequest(req);
        if (auth) {
          await store.deleteSession(auth.tokenHash);
        }
        const secure = isSecureRequest(req, config.isProduction);
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(secure));
        sendJson(res, 200, { ok: true });
        return;
      }

      // Unknown /api/auth/* routes return 404
      if (pathname.startsWith('/api/auth/')) {
        throw new HttpError(404, 'مسیر مورد نظر یافت نشد.');
      }

      // Protected API routes below require authentication
      if (pathname.startsWith('/api/')) {
        const auth = await authenticateRequest(req);
        if (!auth) {
          throw new HttpError(401, 'لطفاً ابتدا وارد حساب کاربری خود شوید.');
        }
        const user = auth.user;

        // Admin endpoints
        if (pathname.startsWith('/api/admin/')) {
          if (user.role !== 'admin') {
            throw new HttpError(403, 'دسترسی به این بخش فقط برای مدیر امکان‌پذیر است.');
          }

          if (method === 'GET' && pathname === '/api/admin/users') {
            const allUsers = await store.listUsers();
            sendJson(res, 200, {
              defaultLimits: {
                perMinute: config.rateLimitPerMinute,
                perDay: config.rateLimitPerDay,
              },
              users: allUsers.map((u) => ({
                id: u.id,
                username: u.username,
                displayName: u.displayName,
                role: u.role,
                status: u.status,
                source: u.source,
                requestNote: u.requestNote,
                rateLimitPerMinute: u.rateLimitPerMinute,
                rateLimitPerDay: u.rateLimitPerDay,
                createdAt: u.createdAt,
              })),
            });
            return;
          }

          if (method === 'GET' && pathname === '/api/admin/usage') {
            const daysRaw = Number.parseInt(url.searchParams.get('days') || '30', 10);
            const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(365, daysRaw) : 30;
            const summary = await store.getUsageSummary(days);
            sendJson(res, 200, { summary });
            return;
          }

          if (method === 'POST' && pathname === '/api/admin/attachments/prune') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const days =
              typeof body.olderThanDays === 'number' && Number.isFinite(body.olderThanDays)
                ? Math.max(1, Math.min(365, Math.floor(body.olderThanDays)))
                : 30;
            const deletedCount = await store.pruneOldAttachments(days);
            sendJson(res, 200, { ok: true, deletedCount });
            return;
          }

          const actionMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/(approve|reject|disable)$/);
          if (method === 'POST' && actionMatch) {
            requireSameOriginForMutation(req);
            const targetId = Number.parseInt(actionMatch[1]!, 10);
            const action = actionMatch[2]!;
            if (targetId === user.id && action !== 'approve') {
              throw new HttpError(400, 'نمی‌توانید حساب مدیر خودتان را غیرفعال کنید.');
            }
            const nextStatus =
              action === 'approve' ? 'active' : action === 'reject' ? 'rejected' : 'disabled';
            const updated = await store.updateUserStatus(targetId, nextStatus);
            if (!updated) {
              throw new HttpError(404, 'کاربر مورد نظر یافت نشد.');
            }
            sendJson(res, 200, { ok: true });
            return;
          }

          const passMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/password$/);
          if (method === 'POST' && passMatch) {
            requireSameOriginForMutation(req);
            const targetId = Number.parseInt(passMatch[1]!, 10);
            const body = await readJsonBody(req);
            const newPassword = typeof body.password === 'string' ? body.password : '';
            if (newPassword.length < 8 || newPassword.length > 128) {
              throw new HttpError(400, 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
            }
            const updated = await store.updateUserPasswordHash(targetId, hashPassword(newPassword));
            if (!updated) {
              throw new HttpError(404, 'کاربر مورد نظر یافت نشد.');
            }
            sendJson(res, 200, { ok: true });
            return;
          }

          const quotaMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/quota$/);
          if (method === 'PATCH' && quotaMatch) {
            requireSameOriginForMutation(req);
            const targetId = Number.parseInt(quotaMatch[1]!, 10);
            const body = await readJsonBody(req);
            const perMinute =
              body.perMinute === null || body.perMinute === ''
                ? null
                : typeof body.perMinute === 'number' && Number.isFinite(body.perMinute) && body.perMinute > 0
                  ? Math.min(120, Math.floor(body.perMinute))
                  : null;
            const perDay =
              body.perDay === null || body.perDay === ''
                ? null
                : typeof body.perDay === 'number' && Number.isFinite(body.perDay) && body.perDay > 0
                  ? Math.min(10_000, Math.floor(body.perDay))
                  : null;
            const updated = await store.updateUserQuotas(targetId, perMinute, perDay);
            if (!updated) {
              throw new HttpError(404, 'کاربر مورد نظر یافت نشد.');
            }
            sendJson(res, 200, {
              ok: true,
              rateLimitPerMinute: updated.rateLimitPerMinute,
              rateLimitPerDay: updated.rateLimitPerDay,
            });
            return;
          }

          const delUserMatch = pathname.match(/^\/api\/admin\/users\/(\d+)$/);
          if (method === 'DELETE' && delUserMatch) {
            requireSameOriginForMutation(req);
            const targetId = Number.parseInt(delUserMatch[1]!, 10);
            if (targetId === user.id) {
              throw new HttpError(400, 'نمی‌توانید حساب خودتان را حذف کنید.');
            }
            const removed = await store.deleteWaitlistUser(targetId);
            if (!removed) {
              throw new HttpError(404, 'این کاربر قابل حذف نیست یا یافت نشد.');
            }
            sendJson(res, 200, { ok: true });
            return;
          }

          throw new HttpError(404, 'مسیر مدیریت یافت نشد.');
        }

        // GET /api/models
        if (method === 'GET' && pathname === '/api/models') {
          sendJson(res, 200, await getAvailableModels());
          return;
        }

        // GET /api/search?q=...
        if (method === 'GET' && pathname === '/api/search') {
          const q = (url.searchParams.get('q') || '').trim();
          if (!q) {
            sendJson(res, 200, { results: [] });
            return;
          }
          const results = await store.searchConversationsAndMessages(user.id, q.slice(0, 120));
          sendJson(res, 200, { results });
          return;
        }

        // User Preferences
        if (pathname === '/api/preferences') {
          if (method === 'GET') {
            const preferences = await store.getUserPreferences(user.id);
            sendJson(res, 200, { preferences });
            return;
          }
          if (method === 'PUT') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const customInstructions =
              typeof body.customInstructions === 'string'
                ? body.customInstructions.trim().slice(0, 2000)
                : undefined;
            let defaultModel: string | undefined;
            if (typeof body.defaultModel === 'string') {
              const trimmed = body.defaultModel.trim();
              if (!trimmed) {
                defaultModel = '';
              } else {
                const { models } = await getAvailableModels();
                if (models.some((m) => m.id === trimmed)) {
                  defaultModel = trimmed;
                }
              }
            }
            const preferences = await store.upsertUserPreferences(user.id, {
              customInstructions,
              defaultModel,
            });
            sendJson(res, 200, { preferences });
            return;
          }
        }

        // User Memories
        if (pathname === '/api/memories') {
          if (method === 'GET') {
            const memories = await store.listUserMemories(user.id);
            sendJson(res, 200, { memories });
            return;
          }
          if (method === 'POST') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const content = typeof body.content === 'string' ? body.content.trim() : '';
            if (!content || content.length > 400) {
              throw new HttpError(400, 'متن حافظه باید بین ۱ تا ۴۰۰ کاراکتر باشد.');
            }
            const existing = await store.listUserMemories(user.id);
            if (existing.length >= 50) {
              throw new HttpError(400, 'حداکثر ۵۰ مورد حافظه قابل ذخیره است.');
            }
            const memory = await store.addUserMemory(user.id, content);
            sendJson(res, 201, { memory });
            return;
          }
        }

        const memMatch = pathname.match(/^\/api\/memories\/(\d+)$/);
        if (memMatch) {
          const memId = Number.parseInt(memMatch[1]!, 10);
          if (method === 'PATCH') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const enabled = Boolean(body.enabled);
            const memory = await store.toggleUserMemory(user.id, memId, enabled);
            if (!memory) throw new HttpError(404, 'حافظه مورد نظر یافت نشد.');
            sendJson(res, 200, { memory });
            return;
          }
          if (method === 'DELETE') {
            requireSameOriginForMutation(req);
            const ok = await store.deleteUserMemory(user.id, memId);
            if (!ok) throw new HttpError(404, 'حافظه مورد نظر یافت نشد.');
            sendJson(res, 200, { ok: true });
            return;
          }
        }

        // Custom Assistants
        if (pathname === '/api/assistants') {
          if (method === 'GET') {
            const assistants = await store.listAssistants(user.id);
            sendJson(res, 200, { assistants });
            return;
          }
          if (method === 'POST') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const name = typeof body.name === 'string' ? body.name.trim().slice(0, 50) : '';
            const icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 8) : '🍋';
            const systemPrompt =
              typeof body.systemPrompt === 'string' ? body.systemPrompt.trim().slice(0, 3000) : '';
            const model = typeof body.model === 'string' ? body.model.trim().slice(0, 80) : '';
            const temperature = parseTemperature(body.temperature) ?? 0.7;

            if (!name || !systemPrompt) {
              throw new HttpError(400, 'نام و دستورالعمل دستیار الزامی است.');
            }
            const assistant = await store.createAssistant(user.id, {
              name,
              icon,
              systemPrompt,
              model,
              temperature,
            });
            sendJson(res, 201, { assistant });
            return;
          }
        }

        const asstMatch = pathname.match(/^\/api\/assistants\/([^/]+)$/);
        if (asstMatch) {
          const assistantId = asstMatch[1]!;
          if (!UUID_REGEX.test(assistantId)) {
            throw new HttpError(404, 'دستیار یافت نشد.');
          }
          if (method === 'PATCH') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const updated = await store.updateAssistant(user.id, assistantId, {
              name: typeof body.name === 'string' ? body.name.trim().slice(0, 50) : undefined,
              icon: typeof body.icon === 'string' ? body.icon.trim().slice(0, 8) : undefined,
              systemPrompt:
                typeof body.systemPrompt === 'string'
                  ? body.systemPrompt.trim().slice(0, 3000)
                  : undefined,
              model: typeof body.model === 'string' ? body.model.trim().slice(0, 80) : undefined,
              temperature: parseTemperature(body.temperature),
            });
            if (!updated) throw new HttpError(404, 'دستیار یافت نشد.');
            sendJson(res, 200, { assistant: updated });
            return;
          }
          if (method === 'DELETE') {
            requireSameOriginForMutation(req);
            const ok = await store.deleteAssistant(user.id, assistantId);
            if (!ok) throw new HttpError(404, 'دستیار یافت نشد.');
            sendJson(res, 200, { ok: true });
            return;
          }
        }

        // Conversations collection
        if (method === 'GET' && pathname === '/api/conversations') {
          const conversations = await store.listConversations(user.id);
          sendJson(res, 200, { conversations });
          return;
        }

        if (method === 'POST' && pathname === '/api/conversations') {
          requireSameOriginForMutation(req);
          const body = await readJsonBody(req);
          const { models, defaultModel } = await getAvailableModels();
          const allowedIds = new Set(models.map((m) => m.id));
          const model =
            typeof body.model === 'string' && allowedIds.has(body.model)
              ? body.model
              : defaultModel;
          const title =
            typeof body.title === 'string' && body.title.trim()
              ? body.title.trim().slice(0, 80)
              : 'گفت‌وگوی جدید';
          const systemPrompt =
            typeof body.systemPrompt === 'string' ? body.systemPrompt.trim().slice(0, 2000) : '';
          const conversation = await store.createConversation(user.id, title, model, {
            systemPrompt,
          });
          sendJson(res, 201, { conversation });
          return;
        }

        // POST /api/conversations/:id/branch
        const branchMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/branch$/);
        if (method === 'POST' && branchMatch) {
          requireSameOriginForMutation(req);
          const sourceId = branchMatch[1]!;
          if (!UUID_REGEX.test(sourceId)) throw new HttpError(404, 'گفت‌وگو یافت نشد.');
          const body = await readJsonBody(req);
          const upToMessageId =
            typeof body.upToMessageId === 'number' && Number.isFinite(body.upToMessageId)
              ? Math.floor(body.upToMessageId)
              : Number.MAX_SAFE_INTEGER;
          const branched = await store.branchConversation(user.id, sourceId, upToMessageId);
          if (!branched) throw new HttpError(404, 'گفت‌وگو یافت نشد.');
          sendJson(res, 201, { conversation: branched });
          return;
        }

        // GET /api/conversations/:id/export
        const exportMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/export$/);
        if (method === 'GET' && exportMatch) {
          const convId = exportMatch[1]!;
          if (!UUID_REGEX.test(convId)) throw new HttpError(404, 'گفت‌وگو یافت نشد.');
          const conversation = await store.getConversation(user.id, convId);
          if (!conversation) throw new HttpError(404, 'گفت‌وگو یافت نشد.');
          const messages = await store.listMessages(conversation.id, 500);
          const format = (url.searchParams.get('format') || 'md').toLowerCase();

          if (format === 'json') {
            const payload = JSON.stringify({ conversation, messages }, null, 2);
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': `attachment; filename="limoo-chat-${convId.slice(0, 8)}.json"`,
              'Cache-Control': 'no-store',
            });
            res.end(payload);
            return;
          }

          const md = formatConversationMarkdown(conversation.title, messages);
          res.writeHead(200, {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': `attachment; filename="limoo-chat-${convId.slice(0, 8)}.md"`,
            'Cache-Control': 'no-store',
          });
          res.end(md);
          return;
        }

        // GET / PATCH / DELETE /api/conversations/:id
        const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
        if (convMatch) {
          const conversationId = convMatch[1]!;
          if (!UUID_REGEX.test(conversationId)) {
            throw new HttpError(404, 'گفت‌وگو یافت نشد.');
          }

          if (method === 'GET') {
            const conversation = await store.getConversation(user.id, conversationId);
            if (!conversation) {
              throw new HttpError(404, 'گفت‌وگو یافت نشد.');
            }
            const messages = await store.listMessages(conversation.id);
            sendJson(res, 200, { conversation, messages });
            return;
          }

          if (method === 'PATCH') {
            requireSameOriginForMutation(req);
            const body = await readJsonBody(req);
            const updates: {
              title?: string;
              pinned?: boolean;
              systemPrompt?: string;
              settings?: ConversationSettings;
            } = {};
            if (typeof body.title === 'string' && body.title.trim()) {
              updates.title = body.title.trim().slice(0, 80);
            }
            if (typeof body.pinned === 'boolean') {
              updates.pinned = body.pinned;
            }
            if (typeof body.systemPrompt === 'string') {
              updates.systemPrompt = body.systemPrompt.trim().slice(0, 2000);
            }
            if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
              const s = body.settings as Record<string, unknown>;
              updates.settings = {
                temperature: parseTemperature(s.temperature),
                reasoningEffort: parseReasoningEffort(s.reasoningEffort),
                assistantId: typeof s.assistantId === 'string' ? s.assistantId : s.assistantId === null ? null : undefined,
                webSearch: typeof s.webSearch === 'boolean' ? s.webSearch : undefined,
              };
            }
            const updated = await store.updateConversationMeta(user.id, conversationId, updates);
            if (!updated) throw new HttpError(404, 'گفت‌وگو یافت نشد.');
            sendJson(res, 200, { conversation: updated });
            return;
          }

          if (method === 'DELETE') {
            requireSameOriginForMutation(req);
            const deleted = await store.deleteConversation(user.id, conversationId);
            if (!deleted) {
              throw new HttpError(404, 'گفت‌وگو یافت نشد.');
            }
            sendJson(res, 200, { ok: true });
            return;
          }
        }

        // POST /api/chat (SSE streaming with modes, multimodal attachments, memory & tools)
        if (method === 'POST' && pathname === '/api/chat') {
          requireSameOriginForMutation(req);
          const body = await readJsonBody(req);
          const mode =
            body.mode === 'regenerate' || body.mode === 'edit' || body.mode === 'continue'
              ? body.mode
              : 'send';
          const messageText = typeof body.message === 'string' ? body.message.trim() : '';
          const attachments = parseAttachments(body.attachments);
          const targetMessageId =
            typeof body.targetMessageId === 'number' && Number.isFinite(body.targetMessageId)
              ? Math.floor(body.targetMessageId)
              : null;

          const { models, defaultModel } = await getAvailableModels();
          const allowedIds = new Set(models.map((m) => m.id));
          const requestedModel =
            typeof body.model === 'string' && body.model.trim() ? body.model.trim() : defaultModel;
          const requestedConversationId =
            typeof body.conversationId === 'string' && body.conversationId.trim()
              ? body.conversationId.trim()
              : null;
          const temperature = parseTemperature(body.temperature);
          const reasoningEffort = parseReasoningEffort(body.reasoningEffort);
          const webSearch = body.webSearch === true;
          const assistantId =
            typeof body.assistantId === 'string' && UUID_REGEX.test(body.assistantId)
              ? body.assistantId
              : null;

          if ((mode === 'send' || mode === 'edit') && !messageText && attachments.length === 0) {
            throw new HttpError(400, 'متن پیام یا فایل پیوست نمی‌تواند خالی باشد.');
          }
          if (messageText.length > MAX_MESSAGE_CHARS) {
            throw new HttpError(
              400,
              `حداکثر طول هر پیام ${MAX_MESSAGE_CHARS.toLocaleString('fa-IR')} کاراکتر است.`
            );
          }
          if (!allowedIds.has(requestedModel)) {
            throw new HttpError(400, 'مدل انتخاب‌شده معتبر نیست.');
          }

          const now = nowFn();
          const effLimits = getEffectiveLimits(user);
          const rateCheck = await checkUserChatRateLimit(
            store,
            user.id,
            effLimits.perMinute,
            effLimits.perDay,
            now
          );
          if (!rateCheck.allowed) {
            throw new HttpError(
              429,
              rateCheck.reason || 'به سقف مجاز ارسال پیام رسیدید.',
              rateCheck.retryAfterSeconds
            );
          }

          let conversation =
            requestedConversationId && UUID_REGEX.test(requestedConversationId)
              ? await store.getConversation(user.id, requestedConversationId)
              : null;

          if (requestedConversationId && !conversation) {
            throw new HttpError(404, 'گفت‌وگوی مورد نظر یافت نشد.');
          }
          if ((mode === 'regenerate' || mode === 'edit' || mode === 'continue') && !conversation) {
            throw new HttpError(400, 'برای این عملیات باید یک گفت‌وگوی فعال انتخاب شده باشد.');
          }

          let isNewConversation = false;
          const effectiveTitleSeed =
            messageText || (attachments[0] ? `فایل: ${attachments[0].filename}` : 'گفت‌وگوی جدید');

          if (!conversation) {
            conversation = await store.createConversation(
              user.id,
              makeConversationTitle(effectiveTitleSeed),
              requestedModel,
              {
                settings: {
                  temperature,
                  reasoningEffort,
                  assistantId,
                  webSearch,
                },
              }
            );
            isNewConversation = true;
          } else {
            const updates: { title?: string; model?: string; settings?: ConversationSettings } = {
              settings: {
                ...(temperature !== undefined ? { temperature } : {}),
                ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
                ...(assistantId !== null ? { assistantId } : {}),
                webSearch,
              },
            };
            if (conversation.model !== requestedModel) updates.model = requestedModel;
            if (conversation.title === 'گفت‌وگوی جدید' && mode === 'send') {
              updates.title = makeConversationTitle(effectiveTitleSeed);
              conversation.title = updates.title;
            }
            await store.updateConversationMeta(user.id, conversation.id, updates);
          }

          await store.recordRateLimitEvent(user.id, now);

          let savedUserMessageId: number | null = null;
          if (mode === 'edit') {
            if (!targetMessageId) {
              throw new HttpError(400, 'شناسه‌ی پیام برای ویرایش مشخص نشده است.');
            }
            await store.truncateMessagesFrom(conversation.id, targetMessageId, true);
            const savedUser = await store.addMessage(conversation.id, 'user', messageText, null);
            savedUserMessageId = savedUser.id;
            if (attachments.length > 0) {
              await store.addMessageAttachments(savedUser.id, user.id, attachments);
            }
          } else if (mode === 'regenerate') {
            const existingMsgs = await store.listMessages(conversation.id, 200);
            if (targetMessageId) {
              await store.truncateMessagesFrom(conversation.id, targetMessageId, true);
            } else {
              const lastAssistant = [...existingMsgs].reverse().find((m) => m.role === 'assistant');
              if (lastAssistant) {
                await store.truncateMessagesFrom(conversation.id, lastAssistant.id, true);
              }
            }
          } else if (mode === 'continue') {
            const savedUser = await store.addMessage(
              conversation.id,
              'user',
              'لطفاً ادامه‌ی پاسخ قبلی را از همان‌جا که قطع شد تکمیل کن.',
              null
            );
            savedUserMessageId = savedUser.id;
          } else {
            const savedUser = await store.addMessage(conversation.id, 'user', messageText, null);
            savedUserMessageId = savedUser.id;
            if (attachments.length > 0) {
              await store.addMessageAttachments(savedUser.id, user.id, attachments);
            }
          }

          // Assemble full harness context (preferences + memories + assistant + multimodal history)
          const [preferences, memories, assistant, history] = await Promise.all([
            store.getUserPreferences(user.id),
            store.listUserMemories(user.id),
            assistantId ? store.getAssistant(user.id, assistantId) : Promise.resolve(null),
            store.listMessages(conversation.id, 60),
          ]);

          const systemPrompt = buildSystemPrompt({
            customInstructions: preferences.customInstructions,
            memories,
            assistantPrompt: assistant?.systemPrompt,
            conversationPrompt: conversation.systemPrompt,
          });
          const { messages: promptMessages, compactedCount } = buildMultimodalHistory(
            systemPrompt,
            history
          );
          const effectiveTemperature = temperature ?? assistant?.temperature;

          // Switch to SSE stream response
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          res.flushHeaders?.();

          const updatedLimits = {
            perMinute: effLimits.perMinute,
            perDay: effLimits.perDay,
            usedMinute: rateCheck.usedMinute + 1,
            usedDay: rateCheck.usedDay + 1,
          };

          writeSseEvent(res, 'meta', {
            conversationId: conversation.id,
            title: conversation.title,
            model: requestedModel,
            userMessageId: savedUserMessageId,
            isNewConversation,
            compactedCount,
            limits: updatedLimits,
          });

          const abortController = new AbortController();
          req.on('close', () => {
            if (!res.writableEnded) {
              abortController.abort();
            }
          });

          const startedAt = Date.now();
          let fullAssistantText = '';
          let promptTokens = 0;
          let completionTokens = 0;
          let cachedTokens = 0;
          const citations: Array<{ title: string; url: string }> = [];

          try {
            for await (const chunk of adaptionClient.streamChatCompletion({
              model: requestedModel,
              messages: promptMessages,
              temperature: effectiveTemperature,
              reasoningEffort,
              webSearch,
              signal: abortController.signal,
            })) {
              if (chunk.type === 'thinking') {
                writeSseEvent(res, 'thinking', { content: chunk.text });
              } else if (chunk.type === 'tool') {
                writeSseEvent(res, 'tool', {
                  name: chunk.name,
                  status: chunk.status,
                  detail: chunk.detail,
                });
              } else if (chunk.type === 'citation') {
                citations.push({ title: chunk.title, url: chunk.url });
                writeSseEvent(res, 'citation', { title: chunk.title, url: chunk.url });
              } else if (chunk.type === 'usage') {
                promptTokens = chunk.promptTokens;
                completionTokens = chunk.completionTokens;
                cachedTokens = chunk.cachedTokens;
              } else {
                fullAssistantText += chunk.text;
                writeSseEvent(res, 'delta', { content: chunk.text });
              }
            }

            const latencyMs = Math.max(1, Date.now() - startedAt);

            if (fullAssistantText.trim()) {
              if (citations.length > 0) {
                const linksBlock =
                  '\n\n---\n**منابع:**\n' +
                  citations.map((c, idx) => `${idx + 1}. [${c.title}](${c.url})`).join('\n');
                fullAssistantText += linksBlock;
                writeSseEvent(res, 'delta', { content: linksBlock });
              }

              if (promptTokens === 0 && completionTokens === 0) {
                promptTokens = approximateTokenCount(
                  promptMessages
                    .map((m) => (typeof m.content === 'string' ? m.content : ''))
                    .join(' ')
                );
                completionTokens = approximateTokenCount(fullAssistantText);
              }

              const credits = estimateCredits(
                requestedModel,
                promptTokens,
                completionTokens,
                cachedTokens
              );

              const saved = await store.addMessage(
                conversation.id,
                'assistant',
                fullAssistantText,
                requestedModel,
                { promptTokens, completionTokens, latencyMs }
              );

              await store
                .recordUsageLog({
                  userId: user.id,
                  conversationId: conversation.id,
                  model: requestedModel,
                  promptTokens,
                  completionTokens,
                  cachedTokens,
                  estimatedCredits: credits,
                  latencyMs,
                })
                .catch(() => {});

              writeSseEvent(res, 'usage', {
                promptTokens,
                completionTokens,
                cachedTokens,
                estimatedCredits: credits,
                latencyMs,
              });
              writeSseEvent(res, 'done', {
                conversationId: conversation.id,
                messageId: saved.id,
                limits: updatedLimits,
                metrics: { promptTokens, completionTokens, latencyMs },
              });
            } else if (!abortController.signal.aborted) {
              writeSseEvent(res, 'error', {
                message: 'پاسخی از مدل دریافت نشد. لطفاً دوباره تلاش کنید.',
              });
            }
          } catch (err) {
            if (fullAssistantText.trim()) {
              await store
                .addMessage(conversation.id, 'assistant', fullAssistantText, requestedModel, {
                  latencyMs: Date.now() - startedAt,
                })
                .catch(() => {});
            }
            const errMessage =
              err instanceof UpstreamApiError
                ? err.message
                : 'خطایی هنگام دریافت پاسخ رخ داد. لطفاً دوباره تلاش کنید.';
            writeSseEvent(res, 'error', { message: errMessage });
          } finally {
            if (!res.writableEnded) {
              res.end();
            }
          }
          return;
        }
      }

      throw new HttpError(404, 'مسیر مورد نظر یافت نشد.');
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (err instanceof HttpError) {
        if (err.retryAfter !== undefined) {
          res.setHeader('Retry-After', String(err.retryAfter));
        }
        sendJson(res, err.status, { error: err.message });
        return;
      }
      console.error('[server error]', err instanceof Error ? err.message : 'Unknown error');
      sendJson(res, 500, { error: 'خطای داخلی سرور رخ داد.' });
    }
  };
}

export function createAppServer(options: CreateServerOptions): http.Server {
  const handler = createRequestHandler(options);
  return http.createServer((req, res) => {
    void handler(req, res);
  });
}
