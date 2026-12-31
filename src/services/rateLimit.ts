import type { Store } from '../db/store.js';

export interface ChatLimitCheck {
  allowed: boolean;
  perMinute: number;
  perDay: number;
  usedMinute: number;
  usedDay: number;
  retryAfterSeconds: number;
  reason?: string;
}

export async function checkUserChatRateLimit(
  store: Store,
  userId: number,
  perMinute: number,
  perDay: number,
  now = new Date()
): Promise<ChatLimitCheck> {
  const counts = await store.getRateLimitCounts(userId, now);

  if (counts.usedMinute >= perMinute) {
    const oldestMs = counts.oldestMinuteEventAt?.getTime() ?? now.getTime();
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestMs + 60_000 - now.getTime()) / 1000));
    return {
      allowed: false,
      perMinute,
      perDay,
      usedMinute: counts.usedMinute,
      usedDay: counts.usedDay,
      retryAfterSeconds,
      reason: `به سقف مجاز ${perMinute} پیام در دقیقه رسیدید. لطفاً ${retryAfterSeconds} ثانیه صبر کنید.`,
    };
  }

  if (counts.usedDay >= perDay) {
    const oldestMs = counts.oldestDayEventAt?.getTime() ?? now.getTime();
    const retryAfterSeconds = Math.max(60, Math.ceil((oldestMs + 86_400_000 - now.getTime()) / 1000));
    return {
      allowed: false,
      perMinute,
      perDay,
      usedMinute: counts.usedMinute,
      usedDay: counts.usedDay,
      retryAfterSeconds,
      reason: `به سقف مجاز روزانه (${perDay} پیام در ۲۴ ساعت) رسیدید. لطفاً بعداً دوباره امتحان کنید.`,
    };
  }

  return {
    allowed: true,
    perMinute,
    perDay,
    usedMinute: counts.usedMinute,
    usedDay: counts.usedDay,
    retryAfterSeconds: 0,
  };
}

export class LoginAttemptLimiter {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly attempts = new Map<string, number[]>();

  constructor(maxAttempts = 10, windowMs = 15 * 60_000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const list = (this.attempts.get(key) ?? []).filter((ts) => nowMs - ts < this.windowMs);
    if (list.length === 0) {
      this.attempts.delete(key);
      return { allowed: true, retryAfterSeconds: 0 };
    }
    this.attempts.set(key, list);
    if (list.length >= this.maxAttempts) {
      const oldest = list[0]!;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      return { allowed: false, retryAfterSeconds };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordFailure(key: string, nowMs = Date.now()): void {
    const list = (this.attempts.get(key) ?? []).filter((ts) => nowMs - ts < this.windowMs);
    list.push(nowMs);
    this.attempts.set(key, list);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
