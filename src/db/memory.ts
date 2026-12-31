import crypto from 'node:crypto';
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
  UserStatus,
} from './store.js';

export class MemoryStore implements Store {
  private nextUserId = 1;
  private nextMessageId = 1;
  private nextMemoryId = 1;
  private users = new Map<number, UserRecord>();
  private sessions = new Map<string, SessionRecord>();
  private conversations = new Map<string, ConversationRecord>();
  private messages = new Map<string, MessageRecord[]>();
  private attachments = new Map<string, AttachmentRecord>();
  private preferences = new Map<number, UserPreferencesRecord>();
  private memories = new Map<number, UserMemoryRecord>();
  private assistants = new Map<string, AssistantRecord>();
  private usageLogs: Array<UsageLogInput & { createdAt: Date }> = [];
  private rateEvents = new Map<number, Date[]>();

  async initSchema(): Promise<void> {}

  async syncSeedUsers(seedUsers: SeedUser[], adminUsernames: string[] = ['admin']): Promise<void> {
    const allowed = new Set(seedUsers.map((u) => u.username));
    const adminSet = new Set(adminUsernames.map((u) => u.trim().toLowerCase()));

    for (const seed of seedUsers) {
      const role: UserRole = adminSet.has(seed.username) ? 'admin' : 'user';
      const existing = [...this.users.values()].find((u) => u.username === seed.username);
      if (!existing) {
        const id = this.nextUserId++;
        this.users.set(id, {
          id,
          username: seed.username,
          displayName: seed.displayName,
          passwordHash: seed.passwordHash,
          active: true,
          role,
          status: 'active',
          source: 'seed',
          requestNote: '',
          rateLimitPerMinute: null,
          rateLimitPerDay: null,
          createdAt: new Date().toISOString(),
        });
      } else {
        existing.displayName = seed.displayName;
        existing.role = role;
        existing.source = 'seed';
      }
    }

    for (const user of this.users.values()) {
      if (user.source === 'seed' && !allowed.has(user.username)) {
        user.active = false;
        user.status = 'disabled';
        await this.deleteUserSessions(user.id);
      }
    }
  }

  async getUserByUsername(username: string): Promise<UserRecord | null> {
    const found = [...this.users.values()].find((u) => u.username === username);
    return found ? { ...found } : null;
  }

  async getUserById(userId: number): Promise<UserRecord | null> {
    const found = this.users.get(userId);
    return found ? { ...found } : null;
  }

  async createWaitlistUser(input: CreateWaitlistUserInput): Promise<UserRecord> {
    const id = this.nextUserId++;
    const record: UserRecord = {
      id,
      username: input.username,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      active: false,
      role: 'user',
      status: 'pending',
      source: 'waitlist',
      requestNote: input.requestNote,
      rateLimitPerMinute: null,
      rateLimitPerDay: null,
      createdAt: new Date().toISOString(),
    };
    this.users.set(id, record);
    return { ...record };
  }

  async listUsers(): Promise<UserRecord[]> {
    const rank: Record<UserStatus, number> = { pending: 0, active: 1, disabled: 2, rejected: 3 };
    return [...this.users.values()]
      .sort((a, b) => rank[a.status] - rank[b.status] || b.createdAt.localeCompare(a.createdAt))
      .map((u) => ({ ...u }));
  }

  async countPendingUsers(): Promise<number> {
    let count = 0;
    for (const user of this.users.values()) {
      if (user.status === 'pending') count += 1;
    }
    return count;
  }

  async updateUserStatus(userId: number, status: UserStatus): Promise<UserRecord | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    user.status = status;
    user.active = status === 'active';
    if (!user.active) {
      await this.deleteUserSessions(userId);
    }
    return { ...user };
  }

  async updateUserPasswordHash(userId: number, passwordHash: string): Promise<UserRecord | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    user.passwordHash = passwordHash;
    await this.deleteUserSessions(userId);
    return { ...user };
  }

  async updateUserQuotas(
    userId: number,
    perMinute: number | null,
    perDay: number | null
  ): Promise<UserRecord | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    user.rateLimitPerMinute = perMinute;
    user.rateLimitPerDay = perDay;
    return { ...user };
  }

  async deleteWaitlistUser(userId: number): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user || user.source !== 'waitlist' || user.role === 'admin') return false;
    await this.deleteUserSessions(userId);
    this.users.delete(userId);
    return true;
  }

  async createSession(tokenHash: string, userId: number, expiresAt: Date): Promise<void> {
    this.sessions.set(tokenHash, { tokenHash, userId, expiresAt });
  }

  async getSessionWithUser(
    tokenHash: string,
    now = new Date()
  ): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt.getTime() <= now.getTime()) {
      if (session) this.sessions.delete(tokenHash);
      return null;
    }
    const user = this.users.get(session.userId);
    if (!user || !user.active || user.status !== 'active') return null;
    return { session, user: { ...user } };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  async deleteUserSessions(userId: number): Promise<void> {
    for (const [tokenHash, session] of this.sessions.entries()) {
      if (session.userId === userId) {
        this.sessions.delete(tokenHash);
      }
    }
  }

  async listConversations(userId: number): Promise<ConversationRecord[]> {
    return [...this.conversations.values()]
      .filter((c) => c.userId === userId)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({ ...c, settings: { ...c.settings } }));
  }

  async createConversation(
    userId: number,
    title: string,
    model: string,
    options?: { systemPrompt?: string; settings?: ConversationSettings }
  ): Promise<ConversationRecord> {
    const now = new Date().toISOString();
    const record: ConversationRecord = {
      id: crypto.randomUUID(),
      userId,
      title,
      model,
      pinned: false,
      systemPrompt: options?.systemPrompt ?? '',
      settings: { ...(options?.settings ?? {}) },
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.set(record.id, record);
    this.messages.set(record.id, []);
    return { ...record, settings: { ...record.settings } };
  }

  async getConversation(userId: number, conversationId: string): Promise<ConversationRecord | null> {
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.userId !== userId) return null;
    return { ...conv, settings: { ...conv.settings } };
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
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.userId !== userId) return null;
    if (updates.title !== undefined) conv.title = updates.title;
    if (updates.model !== undefined) conv.model = updates.model;
    if (updates.pinned !== undefined) conv.pinned = updates.pinned;
    if (updates.systemPrompt !== undefined) conv.systemPrompt = updates.systemPrompt;
    if (updates.settings !== undefined) conv.settings = { ...conv.settings, ...updates.settings };
    conv.updatedAt = new Date().toISOString();
    return { ...conv, settings: { ...conv.settings } };
  }

  async deleteConversation(userId: number, conversationId: string): Promise<boolean> {
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.userId !== userId) return false;
    const msgs = this.messages.get(conversationId) ?? [];
    for (const m of msgs) {
      for (const [attId, att] of this.attachments.entries()) {
        if (att.messageId === m.id) this.attachments.delete(attId);
      }
    }
    this.conversations.delete(conversationId);
    this.messages.delete(conversationId);
    return true;
  }

  async branchConversation(
    userId: number,
    sourceConversationId: string,
    upToMessageId: number
  ): Promise<ConversationRecord | null> {
    const source = await this.getConversation(userId, sourceConversationId);
    if (!source) return null;
    const msgs = (await this.listMessages(sourceConversationId, 300)).filter(
      (m) => m.id <= upToMessageId
    );
    const branchTitle = `${source.title.replace(/\s*\(شاخه\)$/, '').slice(0, 65)} (شاخه)`;
    const created = await this.createConversation(userId, branchTitle, source.model, {
      systemPrompt: source.systemPrompt,
      settings: source.settings,
    });
    for (const msg of msgs) {
      const added = await this.addMessage(created.id, msg.role, msg.content, msg.model, {
        promptTokens: msg.promptTokens,
        completionTokens: msg.completionTokens,
        latencyMs: msg.latencyMs,
      });
      if (msg.attachments && msg.attachments.length > 0) {
        await this.addMessageAttachments(
          added.id,
          userId,
          msg.attachments.map((a) => ({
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
    const q = query.trim().toLowerCase();
    const hits: SearchHit[] = [];
    for (const conv of this.conversations.values()) {
      if (conv.userId !== userId) continue;
      const msgs = this.messages.get(conv.id) ?? [];
      const matchingMsg = [...msgs].reverse().find((m) => m.content.toLowerCase().includes(q));
      if (conv.title.toLowerCase().includes(q) || matchingMsg) {
        hits.push({
          conversationId: conv.id,
          title: conv.title,
          snippet: (matchingMsg?.content || conv.title).replace(/\s+/g, ' ').slice(0, 140),
          updatedAt: conv.updatedAt,
        });
      }
    }
    return hits.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 25);
  }

  async listMessages(conversationId: string, limit = 200): Promise<MessageRecord[]> {
    const list = (this.messages.get(conversationId) ?? []).slice(-limit).map((m) => ({ ...m }));
    const attMap = await this.listAttachmentsByMessageIds(list.map((m) => m.id));
    for (const msg of list) {
      const atts = attMap.get(msg.id);
      if (atts && atts.length > 0) msg.attachments = atts;
    }
    return list;
  }

  async addMessage(
    conversationId: string,
    role: 'user' | 'assistant',
    content: string,
    model: string | null,
    metrics?: { promptTokens?: number | null; completionTokens?: number | null; latencyMs?: number | null }
  ): Promise<MessageRecord> {
    const list = this.messages.get(conversationId) ?? [];
    const now = new Date().toISOString();
    const msg: MessageRecord = {
      id: this.nextMessageId++,
      conversationId,
      role,
      content,
      model,
      promptTokens: metrics?.promptTokens ?? null,
      completionTokens: metrics?.completionTokens ?? null,
      latencyMs: metrics?.latencyMs ?? null,
      createdAt: now,
    };
    list.push(msg);
    this.messages.set(conversationId, list);
    const conv = this.conversations.get(conversationId);
    if (conv) conv.updatedAt = now;
    return { ...msg };
  }

  async truncateMessagesFrom(
    conversationId: string,
    fromMessageId: number,
    inclusive = true
  ): Promise<void> {
    const list = this.messages.get(conversationId) ?? [];
    const kept: MessageRecord[] = [];
    for (const msg of list) {
      const remove = inclusive ? msg.id >= fromMessageId : msg.id > fromMessageId;
      if (remove) {
        for (const [attId, att] of this.attachments.entries()) {
          if (att.messageId === msg.id) this.attachments.delete(attId);
        }
      } else {
        kept.push(msg);
      }
    }
    this.messages.set(conversationId, kept);
  }

  async addMessageAttachments(
    messageId: number,
    userId: number,
    attachments: AttachmentInput[]
  ): Promise<AttachmentRecord[]> {
    const now = new Date().toISOString();
    const created: AttachmentRecord[] = [];
    for (const att of attachments) {
      const rec: AttachmentRecord = {
        id: crypto.randomUUID(),
        messageId,
        userId,
        kind: att.kind,
        filename: att.filename,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        contentText: att.contentText,
        dataUrl: att.dataUrl,
        createdAt: now,
      };
      this.attachments.set(rec.id, rec);
      created.push({ ...rec });
    }
    return created;
  }

  async listAttachmentsByMessageIds(messageIds: number[]): Promise<Map<number, AttachmentRecord[]>> {
    const set = new Set(messageIds);
    const map = new Map<number, AttachmentRecord[]>();
    for (const att of this.attachments.values()) {
      if (!set.has(att.messageId)) continue;
      const list = map.get(att.messageId) ?? [];
      list.push({ ...att });
      map.set(att.messageId, list);
    }
    return map;
  }

  async pruneOldAttachments(olderThanDays: number): Promise<number> {
    const cutoff = Date.now() - Math.max(1, olderThanDays) * 86_400_000;
    let count = 0;
    for (const [id, att] of this.attachments.entries()) {
      if (new Date(att.createdAt).getTime() < cutoff) {
        this.attachments.delete(id);
        count += 1;
      }
    }
    return count;
  }

  async getUserPreferences(userId: number): Promise<UserPreferencesRecord> {
    const found = this.preferences.get(userId);
    if (found) return { ...found };
    return {
      userId,
      customInstructions: '',
      defaultModel: '',
      updatedAt: new Date().toISOString(),
    };
  }

  async upsertUserPreferences(
    userId: number,
    updates: { customInstructions?: string; defaultModel?: string }
  ): Promise<UserPreferencesRecord> {
    const current = await this.getUserPreferences(userId);
    const next: UserPreferencesRecord = {
      userId,
      customInstructions: updates.customInstructions ?? current.customInstructions,
      defaultModel: updates.defaultModel ?? current.defaultModel,
      updatedAt: new Date().toISOString(),
    };
    this.preferences.set(userId, next);
    return { ...next };
  }

  async listUserMemories(userId: number): Promise<UserMemoryRecord[]> {
    return [...this.memories.values()]
      .filter((m) => m.userId === userId)
      .sort((a, b) => b.id - a.id)
      .map((m) => ({ ...m }));
  }

  async addUserMemory(userId: number, content: string): Promise<UserMemoryRecord> {
    const id = this.nextMemoryId++;
    const rec: UserMemoryRecord = {
      id,
      userId,
      content,
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    this.memories.set(id, rec);
    return { ...rec };
  }

  async toggleUserMemory(
    userId: number,
    memoryId: number,
    enabled: boolean
  ): Promise<UserMemoryRecord | null> {
    const rec = this.memories.get(memoryId);
    if (!rec || rec.userId !== userId) return null;
    rec.enabled = enabled;
    return { ...rec };
  }

  async deleteUserMemory(userId: number, memoryId: number): Promise<boolean> {
    const rec = this.memories.get(memoryId);
    if (!rec || rec.userId !== userId) return false;
    this.memories.delete(memoryId);
    return true;
  }

  async listAssistants(userId: number): Promise<AssistantRecord[]> {
    return [...this.assistants.values()]
      .filter((a) => a.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({ ...a }));
  }

  async getAssistant(userId: number, assistantId: string): Promise<AssistantRecord | null> {
    const a = this.assistants.get(assistantId);
    if (!a || a.userId !== userId) return null;
    return { ...a };
  }

  async createAssistant(
    userId: number,
    input: { name: string; icon: string; systemPrompt: string; model: string; temperature: number }
  ): Promise<AssistantRecord> {
    const rec: AssistantRecord = {
      id: crypto.randomUUID(),
      userId,
      name: input.name,
      icon: input.icon || '🍋',
      systemPrompt: input.systemPrompt,
      model: input.model || '',
      temperature: input.temperature,
      createdAt: new Date().toISOString(),
    };
    this.assistants.set(rec.id, rec);
    return { ...rec };
  }

  async updateAssistant(
    userId: number,
    assistantId: string,
    updates: { name?: string; icon?: string; systemPrompt?: string; model?: string; temperature?: number }
  ): Promise<AssistantRecord | null> {
    const rec = this.assistants.get(assistantId);
    if (!rec || rec.userId !== userId) return null;
    if (updates.name !== undefined) rec.name = updates.name;
    if (updates.icon !== undefined) rec.icon = updates.icon;
    if (updates.systemPrompt !== undefined) rec.systemPrompt = updates.systemPrompt;
    if (updates.model !== undefined) rec.model = updates.model;
    if (updates.temperature !== undefined) rec.temperature = updates.temperature;
    return { ...rec };
  }

  async deleteAssistant(userId: number, assistantId: string): Promise<boolean> {
    const rec = this.assistants.get(assistantId);
    if (!rec || rec.userId !== userId) return false;
    this.assistants.delete(assistantId);
    return true;
  }

  async recordUsageLog(entry: UsageLogInput): Promise<void> {
    this.usageLogs.push({ ...entry, createdAt: new Date() });
  }

  async getUsageSummary(days = 30): Promise<UsageSummary> {
    const safeDays = Math.min(365, Math.max(1, Math.floor(days)));
    const cutoff = Date.now() - safeDays * 86_400_000;
    const recent = this.usageLogs.filter((l) => l.createdAt.getTime() >= cutoff);

    const userMap = new Map<
      number,
      {
        userId: number;
        username: string;
        displayName: string;
        requests: number;
        promptTokens: number;
        completionTokens: number;
        estimatedCredits: number;
      }
    >();
    const modelMap = new Map<
      string,
      {
        model: string;
        requests: number;
        promptTokens: number;
        completionTokens: number;
        estimatedCredits: number;
      }
    >();

    for (const log of recent) {
      const u = this.users.get(log.userId);
      const uEntry = userMap.get(log.userId) ?? {
        userId: log.userId,
        username: u?.username ?? `user_${log.userId}`,
        displayName: u?.displayName ?? 'کاربر',
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCredits: 0,
      };
      uEntry.requests += 1;
      uEntry.promptTokens += log.promptTokens;
      uEntry.completionTokens += log.completionTokens;
      uEntry.estimatedCredits += log.estimatedCredits;
      userMap.set(log.userId, uEntry);

      const mEntry = modelMap.get(log.model) ?? {
        model: log.model,
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCredits: 0,
      };
      mEntry.requests += 1;
      mEntry.promptTokens += log.promptTokens;
      mEntry.completionTokens += log.completionTokens;
      mEntry.estimatedCredits += log.estimatedCredits;
      modelMap.set(log.model, mEntry);
    }

    const byUser = [...userMap.values()];
    const byModel = [...modelMap.values()];

    return {
      days: safeDays,
      totalRequests: byModel.reduce((a, b) => a + b.requests, 0),
      totalPromptTokens: byModel.reduce((a, b) => a + b.promptTokens, 0),
      totalCompletionTokens: byModel.reduce((a, b) => a + b.completionTokens, 0),
      totalEstimatedCredits: byModel.reduce((a, b) => a + b.estimatedCredits, 0),
      byUser,
      byModel,
    };
  }

  async getRateLimitCounts(userId: number, now = new Date()): Promise<RateLimitCounts> {
    const events = this.rateEvents.get(userId) ?? [];
    const minuteCutoff = now.getTime() - 60_000;
    const dayCutoff = now.getTime() - 86_400_000;

    const minuteEvents = events.filter((d) => d.getTime() >= minuteCutoff);
    const dayEvents = events.filter((d) => d.getTime() >= dayCutoff);

    return {
      usedMinute: minuteEvents.length,
      usedDay: dayEvents.length,
      oldestMinuteEventAt: minuteEvents[0] ?? null,
      oldestDayEventAt: dayEvents[0] ?? null,
    };
  }

  async recordRateLimitEvent(userId: number, now = new Date()): Promise<void> {
    const events = this.rateEvents.get(userId) ?? [];
    events.push(now);
    const cutoff = now.getTime() - 48 * 3600_000;
    this.rateEvents.set(
      userId,
      events.filter((d) => d.getTime() >= cutoff)
    );
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {}
}
