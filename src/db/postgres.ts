import crypto from 'node:crypto';
import { Pool } from 'pg';
import type { SeedUser } from '../config.js';
import type {
  AssistantRecord,
  AttachmentInput,
  AttachmentRecord,
  ConversationRecord,
  ConversationSettings,
  CreateWaitlistUserInput,
  MessageRecord,
  RateLimitCounts,
  SearchHit,
  SessionRecord,
  Store,
  UsageLogInput,
  UsageSummary,
  UserMemoryRecord,
  UserPreferencesRecord,
  UserRecord,
  UserRole,
  UserSource,
  UserStatus,
} from './store.js';

export interface PostgresStoreOptions {
  connectionString: string;
  ssl: boolean;
  sslRejectUnauthorized?: boolean;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  source TEXT NOT NULL DEFAULT 'seed',
  request_note TEXT NOT NULL DEFAULT '',
  rate_limit_per_minute INT,
  rate_limit_per_day INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'seed';
ALTER TABLE users ADD COLUMN IF NOT EXISTS request_note TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS rate_limit_per_minute INT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS rate_limit_per_day INT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  model TEXT NOT NULL,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  system_prompt TEXT NOT NULL DEFAULT '',
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS system_prompt TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS settings_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  prompt_tokens INT,
  completion_tokens INT,
  latency_ms INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS prompt_tokens INT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS completion_tokens INT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS latency_ms INT;

CREATE TABLE IF NOT EXISTS message_attachments (
  id UUID PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'file')),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL DEFAULT 0,
  content_text TEXT NOT NULL DEFAULT '',
  data_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  custom_instructions TEXT NOT NULL DEFAULT '',
  default_model TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_memories (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assistants (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🍋',
  system_prompt TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  temperature REAL NOT NULL DEFAULT 0.7,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS usage_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  model TEXT NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  cached_tokens INT NOT NULL DEFAULT 0,
  estimated_credits NUMERIC(12, 6) NOT NULL DEFAULT 0,
  latency_ms INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_limit_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_status ON users (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_conversations_user_updated ON conversations (user_id, pinned DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conv_id ON messages (conversation_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_attachments_msg_id ON message_attachments (message_id);
CREATE INDEX IF NOT EXISTS idx_attachments_created ON message_attachments (created_at);
CREATE INDEX IF NOT EXISTS idx_memories_user ON user_memories (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_assistants_user ON assistants (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_logs_user ON usage_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rate_limit_user_created ON rate_limit_events (user_id, created_at DESC);
`;

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  active: boolean;
  role: string;
  status: string;
  source: string;
  request_note: string;
  rate_limit_per_minute: number | null;
  rate_limit_per_day: number | null;
  created_at: Date;
}

interface ConvRow {
  id: string;
  user_id: string;
  title: string;
  model: string;
  pinned: boolean;
  system_prompt: string;
  settings_json: ConversationSettings | null;
  created_at: Date;
  updated_at: Date;
}

interface MsgRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  latency_ms: number | null;
  created_at: Date;
}

interface AttachmentRow {
  id: string;
  message_id: string;
  user_id: string;
  kind: 'image' | 'file';
  filename: string;
  mime_type: string;
  size_bytes: number;
  content_text: string;
  data_url: string;
  created_at: Date;
}

const USER_SELECT_COLS = `id, username, display_name, password_hash, active, role, status, source, request_note, rate_limit_per_minute, rate_limit_per_day, created_at`;
const CONV_SELECT_COLS = `id, user_id, title, model, pinned, system_prompt, settings_json, created_at, updated_at`;
const MSG_SELECT_COLS = `id, conversation_id, role, content, model, prompt_tokens, completion_tokens, latency_ms, created_at`;

function mapUserRow(row: UserRow): UserRecord {
  const role: UserRole = row.role === 'admin' ? 'admin' : 'user';
  const status: UserStatus =
    row.status === 'pending' || row.status === 'rejected' || row.status === 'disabled'
      ? row.status
      : 'active';
  const source: UserSource = row.source === 'waitlist' ? 'waitlist' : 'seed';
  return {
    id: Number(row.id),
    username: row.username,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    active: row.active && status === 'active',
    role,
    status,
    source,
    requestNote: row.request_note || '',
    rateLimitPerMinute: row.rate_limit_per_minute ?? null,
    rateLimitPerDay: row.rate_limit_per_day ?? null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function mapConvRow(row: ConvRow): ConversationRecord {
  return {
    id: row.id,
    userId: Number(row.user_id),
    title: row.title,
    model: row.model,
    pinned: Boolean(row.pinned),
    systemPrompt: row.system_prompt || '',
    settings: row.settings_json && typeof row.settings_json === 'object' ? row.settings_json : {},
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapMsgRow(row: MsgRow): MessageRecord {
  return {
    id: Number(row.id),
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    model: row.model,
    promptTokens: row.prompt_tokens ?? null,
    completionTokens: row.completion_tokens ?? null,
    latencyMs: row.latency_ms ?? null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function mapAttachmentRow(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    messageId: Number(row.message_id),
    userId: Number(row.user_id),
    kind: row.kind,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    contentText: row.content_text || '',
    dataUrl: row.data_url || '',
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class PostgresStore implements Store {
  private readonly pool: Pool;

  constructor(options: PostgresStoreOptions) {
    this.pool = new Pool({
      connectionString: options.connectionString,
      ssl: options.ssl
        ? { rejectUnauthorized: options.sslRejectUnauthorized ?? false }
        : undefined,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
    this.pool.on('error', (err) => {
      console.error('[pg pool error]', err.message);
    });
  }

  async initSchema(): Promise<void> {
    await this.pool.query(SCHEMA_SQL);
  }

  async syncSeedUsers(users: SeedUser[], adminUsernames: string[] = ['admin']): Promise<void> {
    if (users.length === 0) return;

    const adminSet = new Set(adminUsernames.map((u) => u.trim().toLowerCase()));
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const allowedSeedUsernames: string[] = [];

      for (const seed of users) {
        allowedSeedUsernames.push(seed.username);
        const role: UserRole = adminSet.has(seed.username) ? 'admin' : 'user';

        const existing = await client.query<UserRow>(
          `SELECT ${USER_SELECT_COLS} FROM users WHERE username = $1`,
          [seed.username]
        );

        if (existing.rows.length === 0) {
          await client.query(
            `INSERT INTO users (username, display_name, password_hash, active, role, status, source, request_note)
             VALUES ($1, $2, $3, TRUE, $4, 'active', 'seed', '')`,
            [seed.username, seed.displayName, seed.passwordHash, role]
          );
        } else {
          const row = existing.rows[0]!;
          if (row.display_name !== seed.displayName || row.role !== role || row.source !== 'seed') {
            await client.query(
              `UPDATE users
               SET display_name = $1, role = $2, source = 'seed', updated_at = NOW()
               WHERE id = $3`,
              [seed.displayName, role, row.id]
            );
          }
        }
      }

      await client.query(
        `DELETE FROM sessions
         WHERE user_id IN (
           SELECT id FROM users
           WHERE source = 'seed' AND NOT (username = ANY($1::text[]))
         )`,
        [allowedSeedUsernames]
      );
      await client.query(
        `UPDATE users
         SET active = FALSE, status = 'disabled', updated_at = NOW()
         WHERE source = 'seed' AND active = TRUE AND NOT (username = ANY($1::text[]))`,
        [allowedSeedUsernames]
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getUserByUsername(username: string): Promise<UserRecord | null> {
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_SELECT_COLS} FROM users WHERE username = $1 LIMIT 1`,
      [username]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async getUserById(userId: number): Promise<UserRecord | null> {
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_SELECT_COLS} FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async createWaitlistUser(input: CreateWaitlistUserInput): Promise<UserRecord> {
    const res = await this.pool.query<UserRow>(
      `INSERT INTO users (username, display_name, password_hash, active, role, status, source, request_note)
       VALUES ($1, $2, $3, FALSE, 'user', 'pending', 'waitlist', $4)
       RETURNING ${USER_SELECT_COLS}`,
      [input.username, input.displayName, input.passwordHash, input.requestNote]
    );
    return mapUserRow(res.rows[0]!);
  }

  async listUsers(): Promise<UserRecord[]> {
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_SELECT_COLS}
       FROM users
       ORDER BY
         CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'disabled' THEN 2 ELSE 3 END ASC,
         created_at DESC`
    );
    return res.rows.map(mapUserRow);
  }

  async countPendingUsers(): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users WHERE status = 'pending'`
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async updateUserStatus(userId: number, status: UserStatus): Promise<UserRecord | null> {
    const active = status === 'active';
    const res = await this.pool.query<UserRow>(
      `UPDATE users
       SET status = $1, active = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING ${USER_SELECT_COLS}`,
      [status, active, userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (!active) {
      await this.deleteUserSessions(userId);
    }
    return mapUserRow(row);
  }

  async updateUserPasswordHash(userId: number, passwordHash: string): Promise<UserRecord | null> {
    const res = await this.pool.query<UserRow>(
      `UPDATE users
       SET password_hash = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING ${USER_SELECT_COLS}`,
      [passwordHash, userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    await this.deleteUserSessions(userId);
    return mapUserRow(row);
  }

  async updateUserQuotas(
    userId: number,
    perMinute: number | null,
    perDay: number | null
  ): Promise<UserRecord | null> {
    const res = await this.pool.query<UserRow>(
      `UPDATE users
       SET rate_limit_per_minute = $1, rate_limit_per_day = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING ${USER_SELECT_COLS}`,
      [perMinute, perDay, userId]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async deleteWaitlistUser(userId: number): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM users WHERE id = $1 AND source = 'waitlist' AND role <> 'admin'`,
      [userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createSession(tokenHash: string, userId: number, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
      [tokenHash, userId, expiresAt.toISOString()]
    );
    await this.pool.query('DELETE FROM sessions WHERE expires_at < NOW()').catch(() => {});
  }

  async getSessionWithUser(
    tokenHash: string,
    now = new Date()
  ): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const res = await this.pool.query<
      UserRow & { token_hash: string; user_id: string; expires_at: Date }
    >(
      `SELECT s.token_hash, s.user_id, s.expires_at,
              u.id, u.username, u.display_name, u.password_hash, u.active,
              u.role, u.status, u.source, u.request_note,
              u.rate_limit_per_minute, u.rate_limit_per_day, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > $2 AND u.active = TRUE AND u.status = 'active'
       LIMIT 1`,
      [tokenHash, now.toISOString()]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      session: {
        tokenHash: row.token_hash,
        userId: Number(row.user_id),
        expiresAt: new Date(row.expires_at),
      },
      user: mapUserRow(row),
    };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  async deleteUserSessions(userId: number): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  }

  async listConversations(userId: number): Promise<ConversationRecord[]> {
    const res = await this.pool.query<ConvRow>(
      `SELECT ${CONV_SELECT_COLS}
       FROM conversations
       WHERE user_id = $1
       ORDER BY pinned DESC, updated_at DESC
       LIMIT 150`,
      [userId]
    );
    return res.rows.map(mapConvRow);
  }

  async createConversation(
    userId: number,
    title: string,
    model: string,
    options?: { systemPrompt?: string; settings?: ConversationSettings }
  ): Promise<ConversationRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query<ConvRow>(
      `INSERT INTO conversations (id, user_id, title, model, system_prompt, settings_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING ${CONV_SELECT_COLS}`,
      [
        id,
        userId,
        title,
        model,
        options?.systemPrompt ?? '',
        JSON.stringify(options?.settings ?? {}),
      ]
    );
    return mapConvRow(res.rows[0]!);
  }

  async getConversation(userId: number, conversationId: string): Promise<ConversationRecord | null> {
    const res = await this.pool.query<ConvRow>(
      `SELECT ${CONV_SELECT_COLS} FROM conversations WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [conversationId, userId]
    );
    return res.rows[0] ? mapConvRow(res.rows[0]) : null;
  }

  async updateConversationMeta(
    userId: number,
    conversationId: string,
    updates: {
      title?: string;
      model?: string;
      pinned?: boolean;
      systemPrompt?: string;
      settings?: ConversationSettings;
    }
  ): Promise<ConversationRecord | null> {
    const existing = await this.getConversation(userId, conversationId);
    if (!existing) return null;

    const nextTitle = updates.title ?? existing.title;
    const nextModel = updates.model ?? existing.model;
    const nextPinned = updates.pinned ?? existing.pinned;
    const nextSystemPrompt = updates.systemPrompt ?? existing.systemPrompt;
    const nextSettings = updates.settings
      ? { ...existing.settings, ...updates.settings }
      : existing.settings;

    const res = await this.pool.query<ConvRow>(
      `UPDATE conversations
       SET title = $1, model = $2, pinned = $3, system_prompt = $4, settings_json = $5::jsonb, updated_at = NOW()
       WHERE id = $6 AND user_id = $7
       RETURNING ${CONV_SELECT_COLS}`,
      [
        nextTitle,
        nextModel,
        nextPinned,
        nextSystemPrompt,
        JSON.stringify(nextSettings),
        conversationId,
        userId,
      ]
    );
    return res.rows[0] ? mapConvRow(res.rows[0]) : null;
  }

  async deleteConversation(userId: number, conversationId: string): Promise<boolean> {
    const res = await this.pool.query(
      'DELETE FROM conversations WHERE id = $1 AND user_id = $2',
      [conversationId, userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async branchConversation(
    userId: number,
    sourceConversationId: string,
    upToMessageId: number
  ): Promise<ConversationRecord | null> {
    const source = await this.getConversation(userId, sourceConversationId);
    if (!source) return null;

    const sourceMessages = (await this.listMessages(sourceConversationId, 300)).filter(
      (m) => m.id <= upToMessageId
    );
    const branchTitle = `${source.title.replace(/\s*\(شاخه\)$/, '').slice(0, 65)} (شاخه)`;
    const created = await this.createConversation(userId, branchTitle, source.model, {
      systemPrompt: source.systemPrompt,
      settings: source.settings,
    });

    const attMap = await this.listAttachmentsByMessageIds(sourceMessages.map((m) => m.id));
    for (const msg of sourceMessages) {
      const added = await this.addMessage(created.id, msg.role, msg.content, msg.model, {
        promptTokens: msg.promptTokens,
        completionTokens: msg.completionTokens,
        latencyMs: msg.latencyMs,
      });
      const atts = attMap.get(msg.id);
      if (atts && atts.length > 0) {
        await this.addMessageAttachments(
          added.id,
          userId,
          atts.map((a) => ({
            kind: a.kind,
            filename: a.filename,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            contentText: a.contentText,
            dataUrl: a.dataUrl,
          }))
        );
      }
    }

    return created;
  }

  async searchConversationsAndMessages(userId: number, query: string): Promise<SearchHit[]> {
    const like = `%${query.trim()}%`;
    const res = await this.pool.query<{
      id: string;
      title: string;
      snippet: string;
      updated_at: Date;
    }>(
      `SELECT DISTINCT ON (c.id)
         c.id,
         c.title,
         COALESCE(
           (SELECT m.content FROM messages m WHERE m.conversation_id = c.id AND m.content ILIKE $2 ORDER BY m.id DESC LIMIT 1),
           c.title
         ) AS snippet,
         c.updated_at
       FROM conversations c
       LEFT JOIN messages m ON m.conversation_id = c.id
       WHERE c.user_id = $1 AND (c.title ILIKE $2 OR m.content ILIKE $2)
       ORDER BY c.id, c.updated_at DESC
       LIMIT 25`,
      [userId, like]
    );
    return res.rows
      .map((r) => ({
        conversationId: r.id,
        title: r.title,
        snippet: r.snippet.replace(/\s+/g, ' ').slice(0, 140),
        updatedAt: new Date(r.updated_at).toISOString(),
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listMessages(conversationId: string, limit = 200): Promise<MessageRecord[]> {
    const res = await this.pool.query<MsgRow>(
      `SELECT ${MSG_SELECT_COLS}
       FROM (
         SELECT ${MSG_SELECT_COLS}
         FROM messages
         WHERE conversation_id = $1
         ORDER BY id DESC
         LIMIT $2
       ) sub
       ORDER BY id ASC`,
      [conversationId, limit]
    );
    const messages = res.rows.map(mapMsgRow);
    if (messages.length > 0) {
      const attMap = await this.listAttachmentsByMessageIds(messages.map((m) => m.id));
      for (const msg of messages) {
        const list = attMap.get(msg.id);
        if (list && list.length > 0) msg.attachments = list;
      }
    }
    return messages;
  }

  async addMessage(
    conversationId: string,
    role: 'user' | 'assistant',
    content: string,
    model: string | null,
    metrics?: { promptTokens?: number | null; completionTokens?: number | null; latencyMs?: number | null }
  ): Promise<MessageRecord> {
    const res = await this.pool.query<MsgRow>(
      `INSERT INTO messages (conversation_id, role, content, model, prompt_tokens, completion_tokens, latency_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${MSG_SELECT_COLS}`,
      [
        conversationId,
        role,
        content,
        model,
        metrics?.promptTokens ?? null,
        metrics?.completionTokens ?? null,
        metrics?.latencyMs ?? null,
      ]
    );
    await this.pool.query('UPDATE conversations SET updated_at = NOW() WHERE id = $1', [
      conversationId,
    ]);
    return mapMsgRow(res.rows[0]!);
  }

  async truncateMessagesFrom(
    conversationId: string,
    fromMessageId: number,
    inclusive = true
  ): Promise<void> {
    const op = inclusive ? '>=' : '>';
    await this.pool.query(
      `DELETE FROM messages WHERE conversation_id = $1 AND id ${op} $2`,
      [conversationId, fromMessageId]
    );
  }

  async addMessageAttachments(
    messageId: number,
    userId: number,
    attachments: AttachmentInput[]
  ): Promise<AttachmentRecord[]> {
    const saved: AttachmentRecord[] = [];
    for (const att of attachments) {
      const id = crypto.randomUUID();
      const res = await this.pool.query<AttachmentRow>(
        `INSERT INTO message_attachments (id, message_id, user_id, kind, filename, mime_type, size_bytes, content_text, data_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, message_id, user_id, kind, filename, mime_type, size_bytes, content_text, data_url, created_at`,
        [
          id,
          messageId,
          userId,
          att.kind,
          att.filename,
          att.mimeType,
          att.sizeBytes,
          att.contentText,
          att.dataUrl,
        ]
      );
      saved.push(mapAttachmentRow(res.rows[0]!));
    }
    return saved;
  }

  async listAttachmentsByMessageIds(messageIds: number[]): Promise<Map<number, AttachmentRecord[]>> {
    const map = new Map<number, AttachmentRecord[]>();
    if (messageIds.length === 0) return map;
    const res = await this.pool.query<AttachmentRow>(
      `SELECT id, message_id, user_id, kind, filename, mime_type, size_bytes, content_text, data_url, created_at
       FROM message_attachments
       WHERE message_id = ANY($1::bigint[])
       ORDER BY created_at ASC`,
      [messageIds]
    );
    for (const row of res.rows) {
      const rec = mapAttachmentRow(row);
      const list = map.get(rec.messageId) ?? [];
      list.push(rec);
      map.set(rec.messageId, list);
    }
    return map;
  }

  async pruneOldAttachments(olderThanDays: number): Promise<number> {
    const cutoff = new Date(Date.now() - Math.max(1, olderThanDays) * 86_400_000).toISOString();
    const res = await this.pool.query(
      `DELETE FROM message_attachments WHERE created_at < $1`,
      [cutoff]
    );
    return res.rowCount ?? 0;
  }

  async getUserPreferences(userId: number): Promise<UserPreferencesRecord> {
    const res = await this.pool.query<{
      user_id: string;
      custom_instructions: string;
      default_model: string;
      updated_at: Date;
    }>(
      `SELECT user_id, custom_instructions, default_model, updated_at
       FROM user_preferences WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) {
      return {
        userId,
        customInstructions: '',
        defaultModel: '',
        updatedAt: new Date().toISOString(),
      };
    }
    return {
      userId: Number(row.user_id),
      customInstructions: row.custom_instructions || '',
      defaultModel: row.default_model || '',
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async upsertUserPreferences(
    userId: number,
    updates: { customInstructions?: string; defaultModel?: string }
  ): Promise<UserPreferencesRecord> {
    const current = await this.getUserPreferences(userId);
    const nextInstructions = updates.customInstructions ?? current.customInstructions;
    const nextModel = updates.defaultModel ?? current.defaultModel;
    const res = await this.pool.query<{
      user_id: string;
      custom_instructions: string;
      default_model: string;
      updated_at: Date;
    }>(
      `INSERT INTO user_preferences (user_id, custom_instructions, default_model, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id) DO UPDATE
       SET custom_instructions = EXCLUDED.custom_instructions,
           default_model = EXCLUDED.default_model,
           updated_at = NOW()
       RETURNING user_id, custom_instructions, default_model, updated_at`,
      [userId, nextInstructions, nextModel]
    );
    const row = res.rows[0]!;
    return {
      userId: Number(row.user_id),
      customInstructions: row.custom_instructions || '',
      defaultModel: row.default_model || '',
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async listUserMemories(userId: number): Promise<UserMemoryRecord[]> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      content: string;
      enabled: boolean;
      created_at: Date;
    }>(
      `SELECT id, user_id, content, enabled, created_at
       FROM user_memories
       WHERE user_id = $1
       ORDER BY id DESC
       LIMIT 60`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      content: r.content,
      enabled: Boolean(r.enabled),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async addUserMemory(userId: number, content: string): Promise<UserMemoryRecord> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      content: string;
      enabled: boolean;
      created_at: Date;
    }>(
      `INSERT INTO user_memories (user_id, content, enabled)
       VALUES ($1, $2, TRUE)
       RETURNING id, user_id, content, enabled, created_at`,
      [userId, content]
    );
    const r = res.rows[0]!;
    return {
      id: Number(r.id),
      userId: Number(r.user_id),
      content: r.content,
      enabled: Boolean(r.enabled),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async toggleUserMemory(
    userId: number,
    memoryId: number,
    enabled: boolean
  ): Promise<UserMemoryRecord | null> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      content: string;
      enabled: boolean;
      created_at: Date;
    }>(
      `UPDATE user_memories SET enabled = $1 WHERE id = $2 AND user_id = $3
       RETURNING id, user_id, content, enabled, created_at`,
      [enabled, memoryId, userId]
    );
    const r = res.rows[0];
    return r
      ? {
          id: Number(r.id),
          userId: Number(r.user_id),
          content: r.content,
          enabled: Boolean(r.enabled),
          createdAt: new Date(r.created_at).toISOString(),
        }
      : null;
  }

  async deleteUserMemory(userId: number, memoryId: number): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM user_memories WHERE id = $1 AND user_id = $2`,
      [memoryId, userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listAssistants(userId: number): Promise<AssistantRecord[]> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      name: string;
      icon: string;
      system_prompt: string;
      model: string;
      temperature: number;
      created_at: Date;
    }>(
      `SELECT id, user_id, name, icon, system_prompt, model, temperature, created_at
       FROM assistants WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: Number(r.user_id),
      name: r.name,
      icon: r.icon || '🍋',
      systemPrompt: r.system_prompt,
      model: r.model || '',
      temperature: Number(r.temperature ?? 0.7),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async getAssistant(userId: number, assistantId: string): Promise<AssistantRecord | null> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      name: string;
      icon: string;
      system_prompt: string;
      model: string;
      temperature: number;
      created_at: Date;
    }>(
      `SELECT id, user_id, name, icon, system_prompt, model, temperature, created_at
       FROM assistants WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [assistantId, userId]
    );
    const r = res.rows[0];
    return r
      ? {
          id: r.id,
          userId: Number(r.user_id),
          name: r.name,
          icon: r.icon || '🍋',
          systemPrompt: r.system_prompt,
          model: r.model || '',
          temperature: Number(r.temperature ?? 0.7),
          createdAt: new Date(r.created_at).toISOString(),
        }
      : null;
  }

  async createAssistant(
    userId: number,
    input: { name: string; icon: string; systemPrompt: string; model: string; temperature: number }
  ): Promise<AssistantRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      name: string;
      icon: string;
      system_prompt: string;
      model: string;
      temperature: number;
      created_at: Date;
    }>(
      `INSERT INTO assistants (id, user_id, name, icon, system_prompt, model, temperature)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, user_id, name, icon, system_prompt, model, temperature, created_at`,
      [id, userId, input.name, input.icon, input.systemPrompt, input.model, input.temperature]
    );
    const r = res.rows[0]!;
    return {
      id: r.id,
      userId: Number(r.user_id),
      name: r.name,
      icon: r.icon || '🍋',
      systemPrompt: r.system_prompt,
      model: r.model || '',
      temperature: Number(r.temperature ?? 0.7),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async updateAssistant(
    userId: number,
    assistantId: string,
    updates: { name?: string; icon?: string; systemPrompt?: string; model?: string; temperature?: number }
  ): Promise<AssistantRecord | null> {
    const existing = await this.getAssistant(userId, assistantId);
    if (!existing) return null;
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      name: string;
      icon: string;
      system_prompt: string;
      model: string;
      temperature: number;
      created_at: Date;
    }>(
      `UPDATE assistants
       SET name = $1, icon = $2, system_prompt = $3, model = $4, temperature = $5
       WHERE id = $6 AND user_id = $7
       RETURNING id, user_id, name, icon, system_prompt, model, temperature, created_at`,
      [
        updates.name ?? existing.name,
        updates.icon ?? existing.icon,
        updates.systemPrompt ?? existing.systemPrompt,
        updates.model ?? existing.model,
        updates.temperature ?? existing.temperature,
        assistantId,
        userId,
      ]
    );
    const r = res.rows[0];
    return r
      ? {
          id: r.id,
          userId: Number(r.user_id),
          name: r.name,
          icon: r.icon || '🍋',
          systemPrompt: r.system_prompt,
          model: r.model || '',
          temperature: Number(r.temperature ?? 0.7),
          createdAt: new Date(r.created_at).toISOString(),
        }
      : null;
  }

  async deleteAssistant(userId: number, assistantId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM assistants WHERE id = $1 AND user_id = $2`,
      [assistantId, userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async recordUsageLog(entry: UsageLogInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO usage_logs (user_id, conversation_id, model, prompt_tokens, completion_tokens, cached_tokens, estimated_credits, latency_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        entry.userId,
        entry.conversationId,
        entry.model,
        Math.max(0, Math.round(entry.promptTokens)),
        Math.max(0, Math.round(entry.completionTokens)),
        Math.max(0, Math.round(entry.cachedTokens)),
        Math.max(0, entry.estimatedCredits),
        Math.max(0, Math.round(entry.latencyMs)),
      ]
    );
  }

  async getUsageSummary(days = 30): Promise<UsageSummary> {
    const safeDays = Math.min(365, Math.max(1, Math.floor(days)));
    const since = new Date(Date.now() - safeDays * 86_400_000).toISOString();

    const [byUserRes, byModelRes] = await Promise.all([
      this.pool.query<{
        user_id: string;
        username: string;
        display_name: string;
        requests: string;
        prompt_tokens: string;
        completion_tokens: string;
        estimated_credits: string;
      }>(
        `SELECT u.id AS user_id, u.username, u.display_name,
                COUNT(l.id)::text AS requests,
                COALESCE(SUM(l.prompt_tokens), 0)::text AS prompt_tokens,
                COALESCE(SUM(l.completion_tokens), 0)::text AS completion_tokens,
                COALESCE(SUM(l.estimated_credits), 0)::text AS estimated_credits
         FROM usage_logs l
         JOIN users u ON u.id = l.user_id
         WHERE l.created_at >= $1
         GROUP BY u.id, u.username, u.display_name
         ORDER BY SUM(l.prompt_tokens + l.completion_tokens) DESC`,
        [since]
      ),
      this.pool.query<{
        model: string;
        requests: string;
        prompt_tokens: string;
        completion_tokens: string;
        estimated_credits: string;
      }>(
        `SELECT model,
                COUNT(*)::text AS requests,
                COALESCE(SUM(prompt_tokens), 0)::text AS prompt_tokens,
                COALESCE(SUM(completion_tokens), 0)::text AS completion_tokens,
                COALESCE(SUM(estimated_credits), 0)::text AS estimated_credits
         FROM usage_logs
         WHERE created_at >= $1
         GROUP BY model
         ORDER BY COUNT(*) DESC`,
        [since]
      ),
    ]);

    const byUser = byUserRes.rows.map((r) => ({
      userId: Number(r.user_id),
      username: r.username,
      displayName: r.display_name,
      requests: Number(r.requests),
      promptTokens: Number(r.prompt_tokens),
      completionTokens: Number(r.completion_tokens),
      estimatedCredits: Number(r.estimated_credits),
    }));

    const byModel = byModelRes.rows.map((r) => ({
      model: r.model,
      requests: Number(r.requests),
      promptTokens: Number(r.prompt_tokens),
      completionTokens: Number(r.completion_tokens),
      estimatedCredits: Number(r.estimated_credits),
    }));

    return {
      days: safeDays,
      totalRequests: byModel.reduce((acc, m) => acc + m.requests, 0),
      totalPromptTokens: byModel.reduce((acc, m) => acc + m.promptTokens, 0),
      totalCompletionTokens: byModel.reduce((acc, m) => acc + m.completionTokens, 0),
      totalEstimatedCredits: byModel.reduce((acc, m) => acc + m.estimatedCredits, 0),
      byUser,
      byModel,
    };
  }

  async getRateLimitCounts(userId: number, now = new Date()): Promise<RateLimitCounts> {
    const minuteAgo = new Date(now.getTime() - 60_000);
    const dayAgo = new Date(now.getTime() - 86_400_000);

    const res = await this.pool.query<{
      used_minute: string;
      used_day: string;
      oldest_minute: Date | null;
      oldest_day: Date | null;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE created_at >= $2)::text AS used_minute,
         COUNT(*) FILTER (WHERE created_at >= $3)::text AS used_day,
         MIN(created_at) FILTER (WHERE created_at >= $2) AS oldest_minute,
         MIN(created_at) FILTER (WHERE created_at >= $3) AS oldest_day
       FROM rate_limit_events
       WHERE user_id = $1 AND created_at >= $3`,
      [userId, minuteAgo.toISOString(), dayAgo.toISOString()]
    );

    const row = res.rows[0];
    return {
      usedMinute: Number(row?.used_minute ?? 0),
      usedDay: Number(row?.used_day ?? 0),
      oldestMinuteEventAt: row?.oldest_minute ? new Date(row.oldest_minute) : null,
      oldestDayEventAt: row?.oldest_day ? new Date(row.oldest_day) : null,
    };
  }

  async recordRateLimitEvent(userId: number, now = new Date()): Promise<void> {
    await this.pool.query(
      'INSERT INTO rate_limit_events (user_id, created_at) VALUES ($1, $2)',
      [userId, now.toISOString()]
    );
    const cutoff = new Date(now.getTime() - 48 * 3600_000);
    await this.pool
      .query('DELETE FROM rate_limit_events WHERE created_at < $1', [cutoff.toISOString()])
      .catch(() => {});
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
