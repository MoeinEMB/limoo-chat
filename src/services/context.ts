import type { MessageRecord, UserMemoryRecord } from '../db/store.js';

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export const BASE_SYSTEM_PROMPT = [
  'شما «لیمو»، یک دستیار هوشمند فارسی‌زبان، دقیق، صمیمی و کاربردی هستید.',
  'پاسخ‌ها را شفاف، منظم و قابل‌فهم بنویسید. اگر کاربر به فارسی پرسید به فارسی روان و طبیعی پاسخ دهید و در صورت نیاز از مارک‌داون تمیز (تیتر، لیست، جدول، فرمول ریاضی LaTeX با $ و $$، نمودار mermaid یا بلوک کد) استفاده کنید.',
].join(' ');

export interface BuildSystemPromptOptions {
  customInstructions?: string;
  memories?: UserMemoryRecord[];
  assistantPrompt?: string;
  conversationPrompt?: string;
}

export function buildSystemPrompt(options: BuildSystemPromptOptions): string {
  const sections: string[] = [BASE_SYSTEM_PROMPT];

  if (options.assistantPrompt && options.assistantPrompt.trim()) {
    sections.push(`نقش و دستورالعمل این دستیار:\n${options.assistantPrompt.trim()}`);
  }

  if (options.conversationPrompt && options.conversationPrompt.trim()) {
    sections.push(`تنظیمات خاص این گفت‌وگو:\n${options.conversationPrompt.trim()}`);
  }

  if (options.customInstructions && options.customInstructions.trim()) {
    sections.push(`ترجیحات شخصی کاربر:\n${options.customInstructions.trim()}`);
  }

  const activeMemories = (options.memories ?? []).filter((m) => m.enabled && m.content.trim());
  if (activeMemories.length > 0) {
    const bulletList = activeMemories
      .slice(0, 25)
      .map((m) => `- ${m.content.trim()}`)
      .join('\n');
    sections.push(`حافظه‌ی ثبت‌شده‌ی کاربر (در صورت مرتبط بودن لحاظ کن):\n${bulletList}`);
  }

  return sections.join('\n\n');
}

function formatMessageContent(msg: MessageRecord): string | ContentPart[] {
  const attachments = msg.attachments ?? [];
  if (attachments.length === 0) {
    return msg.content;
  }

  const textParts: string[] = [];
  const imageParts: ContentPart[] = [];

  for (const att of attachments) {
    if (att.kind === 'file' && att.contentText) {
      textParts.push(
        `[فایل پیوست: ${att.filename}]\n\`\`\`\n${att.contentText.slice(0, 14_000)}\n\`\`\``
      );
    } else if (att.kind === 'image' && att.dataUrl) {
      imageParts.push({
        type: 'image_url',
        image_url: { url: att.dataUrl },
      });
    }
  }

  const combinedText = [msg.content, ...textParts].filter(Boolean).join('\n\n');

  if (imageParts.length === 0) {
    return combinedText;
  }

  return [{ type: 'text', text: combinedText || 'لطفاً این تصویر را بررسی کن.' }, ...imageParts];
}

function contentCharLength(content: string | ContentPart[]): number {
  if (typeof content === 'string') return content.length;
  let total = 0;
  for (const part of content) {
    total += part.type === 'text' ? part.text.length : 1200;
  }
  return total;
}

export function buildMultimodalHistory(
  systemPrompt: string,
  messages: MessageRecord[],
  maxMessages = 28,
  maxChars = 26_000
): { messages: ChatMessageInput[]; compactedCount: number } {
  const selected: ChatMessageInput[] = [];
  let totalChars = 0;
  let includedCount = 0;

  // Always prefer the most recent turns within the budget
  const recentSlice = messages.slice(-maxMessages);
  for (let i = recentSlice.length - 1; i >= 0; i -= 1) {
    const item = recentSlice[i]!;
    const formatted = formatMessageContent(item);
    const len = contentCharLength(formatted);
    if (selected.length > 0 && totalChars + len > maxChars) {
      break;
    }
    selected.unshift({ role: item.role, content: formatted });
    totalChars += len;
    includedCount += 1;
  }

  const compactedCount = Math.max(0, messages.length - includedCount);
  let effectiveSystemPrompt = systemPrompt;

  if (compactedCount > 0) {
    const dropped = messages.slice(0, compactedCount);
    const topicHints = dropped
      .filter((m) => m.role === 'user')
      .slice(0, 4)
      .map((m) => m.content.replace(/\s+/g, ' ').trim().slice(0, 90))
      .filter(Boolean);
    if (topicHints.length > 0) {
      effectiveSystemPrompt += `\n\n[خلاصه‌ی موضوعات قبلی در این گفت‌وگو (${compactedCount} پیام قدیمی‌تر فشرده شده): ${topicHints.join(' | ')}]`;
    }
  }

  return {
    messages: [{ role: 'system', content: effectiveSystemPrompt }, ...selected],
    compactedCount,
  };
}

// Credits per 1M tokens (official Adaption Labs pricing table)
const MODEL_PRICING_PER_1M: Record<
  string,
  { input: number; cachedInput: number; output: number }
> = {
  'gemma-4-31b-it': { input: 0.09, cachedInput: 0.05, output: 0.34 },
  'gemma-4-26b-a4b-it': { input: 0.077, cachedInput: 0.043, output: 0.26 },
  'glm-5.3-flash': { input: 0.15, cachedInput: 0.03, output: 0.5 },
  'glm-5.2': { input: 1.4, cachedInput: 0.26, output: 4.4 },
  'deepseek-v4.1-flash-1017': { input: 0.3, cachedInput: 0.006, output: 1.2 },
  'qwen3.5-397b': { input: 0.55, cachedInput: 0.23, output: 3.5 },
  'qwen4-35b-a3b': { input: 0.06, cachedInput: 0.003, output: 0.36 },
  'nemotron-SEA-LION-v4.8-120b-a12b': { input: 0.08, cachedInput: 0.016, output: 0.45 },
};

export function estimateCredits(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
  cachedTokens = 0
): number {
  const rate = MODEL_PRICING_PER_1M[modelId] ?? {
    input: 0.2,
    cachedInput: 0.05,
    output: 0.8,
  };
  const safeCached = Math.min(Math.max(0, cachedTokens), Math.max(0, promptTokens));
  const uncachedInput = Math.max(0, promptTokens - safeCached);
  const credits =
    (uncachedInput * rate.input +
      safeCached * rate.cachedInput +
      Math.max(0, completionTokens) * rate.output) /
    1_000_000;
  return Number(credits.toFixed(6));
}

export function approximateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.5));
}
