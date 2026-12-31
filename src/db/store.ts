import type { SeedUser } from '../config.js';

export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'pending' | 'rejected' | 'disabled';
export type UserSource = 'seed' | 'waitlist';

export interface UserRecord {
  id: number;
  username: string;
  displayName: string;
  passwordHash: string;
  active: boolean;
  role: UserRole;
  status: UserStatus;
  source: UserSource;
  requestNote: string;
  rateLimitPerMinute: number | null;
  rateLimitPerDay: number | null;
  createdAt: string;
}

export interface SessionRecord {
  tokenHash: string;
  userId: number;
  expiresAt: Date;
}

export interface ConversationSettings {
  temperature?: number;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  assistantId?: string | null;
  webSearch?: boolean;
}

export interface ConversationRecord {
  id: string;
  userId: number;
  title: string;
  model: string;
  pinned: boolean;
  systemPrompt: string;
  settings: ConversationSettings;
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentRecord {
  id: string;
  messageId: number;
  userId: number;
  kind: 'image' | 'file';
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentText: string;
  dataUrl: string;
  createdAt: string;
}

export interface AttachmentInput {
  kind: 'image' | 'file';
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentText: string;
  dataUrl: string;
}

export interface MessageRecord {
  id: number;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  latencyMs: number | null;
  attachments?: AttachmentRecord[];
  createdAt: string;
}

export interface UserPreferencesRecord {
  userId: number;
  customInstructions: string;
  defaultModel: string;
  updatedAt: string;
}

export interface UserMemoryRecord {
  id: number;
  userId: number;
  content: string;
  enabled: boolean;
  createdAt: string;
}

export interface AssistantRecord {
  id: string;
  userId: number;
  name: string;
  icon: string;
  systemPrompt: string;
  model: string;
  temperature: number;
  createdAt: string;
}

export interface UsageLogInput {
  userId: number;
  conversationId: string | null;
  model: string;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  estimatedCredits: number;
  latencyMs: number;
}

export interface UsageSummary {
  days: number;
  totalRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalEstimatedCredits: number;
  byUser: Array<{
    userId: number;
    username: string;
    displayName: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    estimatedCredits: number;
  }>;
  byModel: Array<{
    model: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    estimatedCredits: number;
  }>;
}

export interface SearchHit {
  conversationId: string;
  title: string;
  snippet: string;
  updatedAt: string;
}

export interface RateLimitCounts {
  usedMinute: number;
  usedDay: number;
  oldestMinuteEventAt: Date | null;
  oldestDayEventAt: Date | null;
}

export interface CreateWaitlistUserInput {
  username: string;
  displayName: string;
  passwordHash: string;
  requestNote: string;
}

export interface Store {
  initSchema(): Promise<void>;
  syncSeedUsers(users: SeedUser[], adminUsernames?: string[]): Promise<void>;
  getUserByUsername(username: string): Promise<UserRecord | null>;
  getUserById(userId: number): Promise<UserRecord | null>;
  createWaitlistUser(input: CreateWaitlistUserInput): Promise<UserRecord>;
  listUsers(): Promise<UserRecord[]>;
  countPendingUsers(): Promise<number>;
  updateUserStatus(userId: number, status: UserStatus): Promise<UserRecord | null>;
  updateUserPasswordHash(userId: number, passwordHash: string): Promise<UserRecord | null>;
  updateUserQuotas(
    userId: number,
    perMinute: number | null,
    perDay: number | null
  ): Promise<UserRecord | null>;
  deleteWaitlistUser(userId: number): Promise<boolean>;

  createSession(tokenHash: string, userId: number, expiresAt: Date): Promise<void>;
  getSessionWithUser(
    tokenHash: string,
    now?: Date
  ): Promise<{ session: SessionRecord; user: UserRecord } | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: number): Promise<void>;

  listConversations(userId: number): Promise<ConversationRecord[]>;
  createConversation(
    userId: number,
    title: string,
    model: string,
    options?: { systemPrompt?: string; settings?: ConversationSettings }
  ): Promise<ConversationRecord>;
  getConversation(userId: number, conversationId: string): Promise<ConversationRecord | null>;
  updateConversationMeta(
    userId: number,
    conversationId: string,
    updates: {
      title?: string;
      model?: string;
      pinned?: boolean;
      systemPrompt?: string;
      settings?: ConversationSettings;
    }
  ): Promise<ConversationRecord | null>;
  deleteConversation(userId: number, conversationId: string): Promise<boolean>;
  branchConversation(
    userId: number,
    sourceConversationId: string,
    upToMessageId: number
  ): Promise<ConversationRecord | null>;
  searchConversationsAndMessages(userId: number, query: string): Promise<SearchHit[]>;

  listMessages(conversationId: string, limit?: number): Promise<MessageRecord[]>;
  addMessage(
    conversationId: string,
    role: 'user' | 'assistant',
    content: string,
    model: string | null,
    metrics?: { promptTokens?: number | null; completionTokens?: number | null; latencyMs?: number | null }
  ): Promise<MessageRecord>;
  truncateMessagesFrom(
    conversationId: string,
    fromMessageId: number,
    inclusive?: boolean
  ): Promise<void>;
  addMessageAttachments(
    messageId: number,
    userId: number,
    attachments: AttachmentInput[]
  ): Promise<AttachmentRecord[]>;
  listAttachmentsByMessageIds(messageIds: number[]): Promise<Map<number, AttachmentRecord[]>>;
  pruneOldAttachments(olderThanDays: number): Promise<number>;

  getUserPreferences(userId: number): Promise<UserPreferencesRecord>;
  upsertUserPreferences(
    userId: number,
    updates: { customInstructions?: string; defaultModel?: string }
  ): Promise<UserPreferencesRecord>;

  listUserMemories(userId: number): Promise<UserMemoryRecord[]>;
  addUserMemory(userId: number, content: string): Promise<UserMemoryRecord>;
  toggleUserMemory(userId: number, memoryId: number, enabled: boolean): Promise<UserMemoryRecord | null>;
  deleteUserMemory(userId: number, memoryId: number): Promise<boolean>;

  listAssistants(userId: number): Promise<AssistantRecord[]>;
  getAssistant(userId: number, assistantId: string): Promise<AssistantRecord | null>;
  createAssistant(
    userId: number,
    input: { name: string; icon: string; systemPrompt: string; model: string; temperature: number }
  ): Promise<AssistantRecord>;
  updateAssistant(
    userId: number,
    assistantId: string,
    updates: { name?: string; icon?: string; systemPrompt?: string; model?: string; temperature?: number }
  ): Promise<AssistantRecord | null>;
  deleteAssistant(userId: number, assistantId: string): Promise<boolean>;

  recordUsageLog(entry: UsageLogInput): Promise<void>;
  getUsageSummary(days?: number): Promise<UsageSummary>;

  getRateLimitCounts(userId: number, now?: Date): Promise<RateLimitCounts>;
  recordRateLimitEvent(userId: number, now?: Date): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}
