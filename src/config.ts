import { isValidPasswordHash } from './security/password.js';

export interface ModelInfo {
  id: string;
  label: string;
  tag: string;
  description: string;
}

export interface SeedUser {
  username: string;
  displayName: string;
  passwordHash: string;
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  databaseUrl: string;
  databaseSsl: boolean;
  databaseSslRejectUnauthorized: boolean;
  adaptionApiKey: string;
  adaptionBaseUrl: string;
  defaultModel: string;
  excludedModels: string[];
  sessionSecret: string;
  sessionTtlDays: number;
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
  adminUsernames: string[];
  seedUsers: SeedUser[];
}

export const DEFAULT_MODEL = 'gpt-4o-mini';

export const FALLBACK_MODELS: readonly ModelInfo[] = [
  {
    id: 'gpt-4o-mini',
    label: 'GPT-4o Mini',
    tag: 'سریع',
    description: 'سریع و متعادل برای گفت‌وگوی روزمره',
  },
  {
    id: 'gemma-4-31b-it',
    label: 'Gemma 4 31B',
    tag: 'فارسی روان',
    description: 'سریع، فارسی بسیار روان و پشتیبانی از تصویر',
  },
  {
    id: 'qwen4-35b-a3b',
    label: 'Qwen 4 35B',
    tag: 'خیلی سریع',
    description: 'فوق‌العاده سریع و کم‌مصرف برای کارهای سبک و روزانه',
  },
  {
    id: 'deepseek-v4.1-flash-1017',
    label: 'DeepSeek V4.1 Flash',
    tag: 'استدلال و کد',
    description: 'دقیق برای تحلیل، ریاضی، برنامه‌نویسی و پرسش‌های پیچیده',
  },
  {
    id: 'qwen3.5-397b',
    label: 'Qwen 3.5 397B',
    tag: 'قدرتمند',
    description: 'مدل بزرگ و عمیق برای سوال‌های پیچیده و تخصصی',
  },
  {
    id: 'glm-5.3-flash',
    label: 'GLM 5.3 Flash',
    tag: 'متعادل',
    description: 'مناسب برای پاسخ‌های ساختاریافته و منظم',
  },
] as const;

export const ALLOWED_MODELS = FALLBACK_MODELS;

const KNOWN_MODEL_MAP = new Map<string, ModelInfo>(FALLBACK_MODELS.map((m) => [m.id, m]));
const KNOWN_ORDER = new Map<string, number>(FALLBACK_MODELS.map((m, idx) => [m.id, idx]));

function humanizeModelId(id: string): string {
  return id
    .replace(/^[^/]+\//, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bGlm\b/g, 'GLM')
    .replace(/\bGpt\b/g, 'GPT')
    .replace(/\bIt\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function describeModelId(id: string): ModelInfo {
  const known = KNOWN_MODEL_MAP.get(id);
  if (known) return known;

  const lower = id.toLowerCase();
  let tag = 'مدل هوش مصنوعی';
  let description = 'پاسخ‌گویی هوشمند با استریم زنده';
  if (lower.includes('flash') || lower.includes('mini') || lower.includes('lite') || lower.includes('haiku')) {
    tag = 'سریع';
    description = 'پاسخ‌گویی سریع و سبک برای استفاده‌ی روزمره';
  } else if (lower.includes('deepseek') || lower.includes('reason') || lower.includes('r1') || lower.includes('o1') || lower.includes('o3')) {
    tag = 'استدلال';
    description = 'مناسب برای تحلیل، منطق و برنامه‌نویسی';
  } else if (lower.includes('397b') || lower.includes('405b') || lower.includes('pro') || lower.includes('opus') || lower.includes('sonnet')) {
    tag = 'قدرتمند';
    description = 'مناسب برای وظایف پیچیده و پاسخ‌های عمیق';
  }

  return {
    id,
    label: humanizeModelId(id) || id,
    tag,
    description,
  };
}

export function sortModels(models: ModelInfo[], preferredDefault?: string): ModelInfo[] {
  return [...models].sort((a, b) => {
    if (preferredDefault) {
      if (a.id === preferredDefault) return -1;
      if (b.id === preferredDefault) return 1;
    }
    const aOrder = KNOWN_ORDER.get(a.id);
    const bOrder = KNOWN_ORDER.get(b.id);
    if (aOrder !== undefined && bOrder !== undefined) return aOrder - bOrder;
    if (aOrder !== undefined) return -1;
    if (bOrder !== undefined) return 1;
    return a.id.localeCompare(b.id);
  });
}

export function isExcludedModel(id: string, excludedList: readonly string[]): boolean {
  if (excludedList.length === 0) return false;
  const lower = id.toLowerCase();
  return excludedList.some((pattern) => {
    const p = pattern.trim().toLowerCase();
    return Boolean(p) && (lower === p || lower.includes(p));
  });
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function parseSeedUsersJson(raw: string | undefined): SeedUser[] {
  if (!raw || !raw.trim()) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('SEED_USERS_JSON is not valid JSON.');
  }

  if (!Array.isArray(parsed)) {
    throw new Error('SEED_USERS_JSON must be a JSON array.');
  }

  const seen = new Set<string>();
  const users: SeedUser[] = [];

  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`SEED_USERS_JSON[${i}] must be an object.`);
    }

    const record = item as Record<string, unknown>;
    if ('password' in record && record.password !== undefined) {
      throw new Error(
        `SEED_USERS_JSON[${i}] must not contain plaintext "password"; use "passwordHash".`
      );
    }

    const rawUsername = typeof record.username === 'string' ? normalizeUsername(record.username) : '';
    const displayName = typeof record.displayName === 'string' ? record.displayName.trim() : '';
    const passwordHash = typeof record.passwordHash === 'string' ? record.passwordHash.trim() : '';

    if (!rawUsername || !/^[a-z0-9._-]{2,32}$/.test(rawUsername)) {
      throw new Error(
        `SEED_USERS_JSON[${i}].username must be 2-32 chars (letters, digits, ., _, -).`
      );
    }
    if (seen.has(rawUsername)) {
      throw new Error(`Duplicate username in SEED_USERS_JSON: ${rawUsername}`);
    }
    if (!displayName || displayName.length > 64) {
      throw new Error(`SEED_USERS_JSON[${i}].displayName must be 1-64 characters.`);
    }
    if (!isValidPasswordHash(passwordHash)) {
      throw new Error(
        `SEED_USERS_JSON[${i}].passwordHash must be a valid pbkdf2_sha512 hash.`
      );
    }

    seen.add(rawUsername);
    users.push({ username: rawUsername, displayName, passwordHash });
  }

  return users;
}

function parsePositiveInt(value: string | undefined, fallback: number, name: string): number {
  if (!value || !value.trim()) return fallback;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function detectDatabaseSsl(envSsl: string | undefined, databaseUrl: string): boolean {
  if (envSsl !== undefined && envSsl.trim() !== '') {
    const normalized = envSsl.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  }
  return /sslmode=(require|verify-ca|verify-full|no-verify)/i.test(databaseUrl);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = (env.NODE_ENV || 'development').trim();
  const isProduction = nodeEnv === 'production';
  const port = parsePositiveInt(env.PORT, 8080, 'PORT');
  const databaseUrl = (env.DATABASE_URL || env.POSTGRES_URL || '').trim();
  const adaptionApiKey = (
    env.LLM_API_KEY ||
    env.OPENAI_API_KEY ||
    env.ADAPTION_API_KEY ||
    ''
  ).trim();
  const adaptionBaseUrl = (
    env.LLM_BASE_URL ||
    env.OPENAI_BASE_URL ||
    env.ADAPTION_BASE_URL ||
    'https://api.openai.com/v1'
  )
    .trim()
    .replace(/\/+$/, '');
  const defaultModel = (env.LLM_DEFAULT_MODEL || DEFAULT_MODEL).trim();
  const excludedModels = (env.LLM_EXCLUDED_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const sessionSecret = (env.SESSION_SECRET || '').trim();
  const sessionTtlDays = parsePositiveInt(env.SESSION_TTL_DAYS, 14, 'SESSION_TTL_DAYS');
  const rateLimitPerMinute = parsePositiveInt(
    env.RATE_LIMIT_PER_MINUTE,
    10,
    'RATE_LIMIT_PER_MINUTE'
  );
  const rateLimitPerDay = parsePositiveInt(
    env.RATE_LIMIT_PER_DAY,
    150,
    'RATE_LIMIT_PER_DAY'
  );
  const seedUsers = parseSeedUsersJson(env.SEED_USERS_JSON);

  const explicitAdmins = (env.ADMIN_USERNAMES || '')
    .split(',')
    .map((u) => normalizeUsername(u))
    .filter(Boolean);
  const adminUsernames =
    explicitAdmins.length > 0
      ? explicitAdmins
      : seedUsers[0]?.username
        ? [seedUsers[0].username]
        : ['admin'];

  if (isProduction) {
    if (!databaseUrl) throw new Error('DATABASE_URL is required in production.');
    if (!adaptionApiKey) {
      throw new Error('LLM_API_KEY (or OPENAI_API_KEY) is required in production.');
    }
    if (sessionSecret.length < 32) {
      throw new Error('SESSION_SECRET must be at least 32 characters in production.');
    }
    if (seedUsers.length === 0) {
      throw new Error('SEED_USERS_JSON must define at least one user in production.');
    }
  }

  return {
    port,
    nodeEnv,
    isProduction,
    databaseUrl,
    databaseSsl: detectDatabaseSsl(env.DATABASE_SSL, databaseUrl),
    databaseSslRejectUnauthorized:
      (env.DATABASE_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase() === 'true',
    adaptionApiKey,
    adaptionBaseUrl,
    defaultModel,
    excludedModels,
    sessionSecret: sessionSecret || 'dev-only-insecure-session-secret-change-me-32chars',
    sessionTtlDays,
    rateLimitPerMinute,
    rateLimitPerDay,
    adminUsernames,
    seedUsers,
  };
}
