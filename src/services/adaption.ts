import {
  FALLBACK_MODELS,
  describeModelId,
  isExcludedModel,
  sortModels,
  type ModelInfo,
} from '../config.js';
import type { ChatMessageInput } from './context.js';

export type { ChatMessageInput } from './context.js';

export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export interface StreamCompletionParams {
  model: string;
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: ReasoningEffort;
  webSearch?: boolean;
  signal?: AbortSignal;
}

export type StreamChunk =
  | { type: 'content'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool'; name: string; status: 'running' | 'done' | 'fallback'; detail?: string }
  | { type: 'citation'; title: string; url: string }
  | { type: 'usage'; promptTokens: number; completionTokens: number; cachedTokens: number };

export interface AdaptionClient {
  listModels(): Promise<ModelInfo[]>;
  streamChatCompletion(params: StreamCompletionParams): AsyncGenerator<StreamChunk, void, void>;
}

export class UpstreamApiError extends Error {
  readonly statusCode: number;
  readonly retryAfterSeconds?: number;

  constructor(message: string, statusCode: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'UpstreamApiError';
    this.statusCode = statusCode;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const NON_CHAT_MODEL_PATTERN = /(embed|embedding|rerank|whisper|tts|audio|moderation|dall-e|imagen)/i;
const MODELS_CACHE_TTL_MS = 10 * 60_000;

export class AdaptionHttpClient implements AdaptionClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly defaultModel?: string;
  private readonly excludedModels: readonly string[];
  private readonly fetchFn: typeof fetch;
  private cachedModels: ModelInfo[] | null = null;
  private cachedModelsAt = 0;

  constructor(options: {
    baseUrl: string;
    apiKey: string;
    defaultModel?: string;
    excludedModels?: readonly string[];
    fetchFn?: typeof fetch;
  }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel;
    this.excludedModels = options.excludedModels ?? [];
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async listModels(): Promise<ModelInfo[]> {
    const now = Date.now();
    if (this.cachedModels && now - this.cachedModelsAt < MODELS_CACHE_TTL_MS) {
      return this.cachedModels;
    }

    if (!this.apiKey) {
      return [...FALLBACK_MODELS];
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      let response: Response;
      try {
        response = await this.fetchFn(`${this.baseUrl}/models`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        return this.cachedModels ?? [...FALLBACK_MODELS];
      }

      const payload = (await response.json()) as unknown;
      const rawItems = Array.isArray(payload)
        ? payload
        : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
          ? (payload as { data: unknown[] }).data
          : [];

      const seen = new Set<string>();
      const discovered: ModelInfo[] = [];

      for (const item of rawItems) {
        const id =
          typeof item === 'string'
            ? item.trim()
            : item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
              ? (item as { id: string }).id.trim()
              : '';
        if (
          !id ||
          seen.has(id) ||
          NON_CHAT_MODEL_PATTERN.test(id) ||
          isExcludedModel(id, this.excludedModels)
        ) {
          continue;
        }
        seen.add(id);
        discovered.push(describeModelId(id));
      }

      if (discovered.length > 0) {
        const sorted = sortModels(discovered, this.defaultModel);
        this.cachedModels = sorted;
        this.cachedModelsAt = now;
        return sorted;
      }
    } catch {
      // Fall back to curated list when /models is unreachable
    }

    return this.cachedModels ?? [...FALLBACK_MODELS];
  }

  async *streamChatCompletion(params: StreamCompletionParams): AsyncGenerator<StreamChunk, void, void> {
    if (!this.apiKey) {
      throw new UpstreamApiError('کلید سرویس هوش مصنوعی روی سرور تنظیم نشده است.', 503);
    }

    // If webSearch is requested, try OpenAI-compatible Responses API with web_search tool first
    if (params.webSearch) {
      const handled = yield* this.tryResponsesApiWithWebSearch(params);
      if (handled) return;
      yield {
        type: 'tool',
        name: 'web_search',
        status: 'fallback',
        detail: 'جستجوی زنده در وب برای این مدل در دسترس نبود؛ پاسخ مستقیم تولید می‌شود.',
      };
    }

    yield* this.streamViaChatCompletions(params);
  }

  private async *tryResponsesApiWithWebSearch(
    params: StreamCompletionParams
  ): AsyncGenerator<StreamChunk, boolean, void> {
    yield {
      type: 'tool',
      name: 'web_search',
      status: 'running',
      detail: 'در حال جستجو در وب…',
    };

    const inputItems = params.messages.map((m) => {
      if (typeof m.content === 'string') {
        return { role: m.role, content: m.content };
      }
      return {
        role: m.role,
        content: m.content.map((part) =>
          part.type === 'text'
            ? { type: 'input_text', text: part.text }
            : { type: 'input_image', image_url: part.image_url.url }
        ),
      };
    });

    const body: Record<string, unknown> = {
      model: params.model,
      input: inputItems,
      tools: [{ type: 'web_search' }],
      stream: true,
    };
    if (typeof params.temperature === 'number' && Number.isFinite(params.temperature)) {
      body.temperature = params.temperature;
    }

    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/responses`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal: params.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return true;
      return false;
    }

    if (!response.ok || !response.body) {
      if (response.status === 429) {
        throw new UpstreamApiError(
          'تعداد درخواست‌ها موقتاً به سقف مجاز رسیده است. چند ثانیه بعد دوباره تلاش کنید.',
          429,
          15
        );
      }
      return false;
    }

    let yieldedAnyContent = false;
    const seenCitations = new Set<string>();
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nl = buffer.indexOf('\n');
        while (nl !== -1) {
          const line = buffer.slice(0, nl).replace(/\r$/, '');
          buffer = buffer.slice(nl + 1);
          nl = buffer.indexOf('\n');

          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;

          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(dataStr) as Record<string, unknown>;
          } catch {
            continue;
          }

          const eventType = String(parsed.type || '');
          if (eventType === 'response.output_text.delta' && typeof parsed.delta === 'string') {
            if (!yieldedAnyContent) {
              yield { type: 'tool', name: 'web_search', status: 'done', detail: 'جستجوی وب انجام شد.' };
            }
            yieldedAnyContent = true;
            yield { type: 'content', text: parsed.delta };
          } else if (
            (eventType === 'response.reasoning_summary_text.delta' ||
              eventType === 'response.reasoning_text.delta') &&
            typeof parsed.delta === 'string'
          ) {
            yield { type: 'thinking', text: parsed.delta };
          } else if (eventType === 'response.web_search_call.completed') {
            yield { type: 'tool', name: 'web_search', status: 'done', detail: 'نتایج وب دریافت شد.' };
          } else if (eventType === 'response.output_text.annotation.added') {
            const ann = parsed.annotation as Record<string, unknown> | undefined;
            if (ann && typeof ann.url === 'string' && !seenCitations.has(ann.url)) {
              seenCitations.add(ann.url);
              yield {
                type: 'citation',
                title: typeof ann.title === 'string' && ann.title ? ann.title : ann.url,
                url: ann.url,
              };
            }
          } else if (eventType === 'response.completed') {
            const respObj = parsed.response as Record<string, unknown> | undefined;
            const usage = respObj?.usage as Record<string, unknown> | undefined;
            if (usage) {
              yield {
                type: 'usage',
                promptTokens: Number(usage.input_tokens ?? usage.prompt_tokens ?? 0),
                completionTokens: Number(usage.output_tokens ?? usage.completion_tokens ?? 0),
                cachedTokens: Number(
                  (usage.input_tokens_details as Record<string, unknown> | undefined)?.cached_tokens ?? 0
                ),
              };
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    return yieldedAnyContent;
  }

  private async *streamViaChatCompletions(
    params: StreamCompletionParams
  ): AsyncGenerator<StreamChunk, void, void> {
    const endpoint = `${this.baseUrl}/chat/completions`;
    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      stream: true,
      stream_options: { include_usage: true },
    };

    if (typeof params.temperature === 'number' && Number.isFinite(params.temperature)) {
      body.temperature = Math.min(2, Math.max(0, params.temperature));
    }
    if (typeof params.maxTokens === 'number' && params.maxTokens > 0) {
      body.max_tokens = Math.min(16_384, Math.floor(params.maxTokens));
    }
    if (params.reasoningEffort && params.reasoningEffort !== 'none') {
      body.reasoning_effort = params.reasoningEffort;
    }

    let response: Response;
    try {
      response = await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal: params.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      throw new UpstreamApiError('ارتباط با سرور هوش مصنوعی برقرار نشد. لطفاً دوباره تلاش کنید.', 502);
    }

    // If upstream rejected optional params (like reasoning_effort or stream_options), retry once cleanly
    if (response.status === 400 && (body.reasoning_effort || body.stream_options)) {
      const cleanBody: Record<string, unknown> = {
        model: params.model,
        messages: params.messages,
        stream: true,
      };
      if (body.temperature !== undefined) cleanBody.temperature = body.temperature;
      response = await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(cleanBody),
        signal: params.signal,
      });
    }

    if (!response.ok) {
      const retryRaw = response.headers.get('retry-after');
      const retryAfter = retryRaw ? Number.parseInt(retryRaw, 10) : undefined;
      if (response.status === 429) {
        throw new UpstreamApiError(
          'تعداد درخواست‌ها موقتاً به سقف مجاز رسیده است. چند ثانیه بعد دوباره تلاش کنید.',
          429,
          Number.isFinite(retryAfter) ? retryAfter : 15
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new UpstreamApiError('احراز هویت سرور با سرویس هوش مصنوعی ناموفق بود.', 502);
      }
      throw new UpstreamApiError(
        'سرویس در حال حاضر خطا برگرداند. لطفاً کمی بعد دوباره امتحان کنید.',
        502
      );
    }

    if (!response.body) {
      throw new UpstreamApiError('پاسخ استریمی دریافت نشد.', 502);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIndex = buffer.indexOf('\n');
        while (newlineIndex !== -1) {
          const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf('\n');

          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith(':')) continue;
          if (!trimmed.startsWith('data:')) continue;

          const dataStr = trimmed.slice(5).trim();
          if (!dataStr) continue;
          if (dataStr === '[DONE]') {
            return;
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(dataStr);
          } catch {
            continue;
          }

          for (const chunk of extractDeltaChunks(parsed)) {
            yield chunk;
          }
        }
      }

      const trailing = (buffer + decoder.decode()).trim();
      if (trailing.startsWith('data:')) {
        const dataStr = trailing.slice(5).trim();
        if (dataStr && dataStr !== '[DONE]') {
          try {
            for (const chunk of extractDeltaChunks(JSON.parse(dataStr))) {
              yield chunk;
            }
          } catch {
            // Ignore malformed trailing chunk
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

function extractDeltaChunks(payload: unknown): StreamChunk[] {
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;
  const chunks: StreamChunk[] = [];

  const usage = record.usage as Record<string, unknown> | undefined;
  if (usage && typeof usage === 'object') {
    const promptTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
    const cachedTokens = Number(
      (usage.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens ?? 0
    );
    if (promptTokens > 0 || completionTokens > 0) {
      chunks.push({ type: 'usage', promptTokens, completionTokens, cachedTokens });
    }
  }

  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return chunks;
  const first = choices[0] as Record<string, unknown> | undefined;
  if (!first || typeof first !== 'object') return chunks;

  const delta = first.delta as Record<string, unknown> | undefined;
  if (delta && typeof delta === 'object') {
    if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
      chunks.push({ type: 'thinking', text: delta.reasoning_content });
    }
    if (typeof delta.content === 'string' && delta.content) {
      chunks.push({ type: 'content', text: delta.content });
    }
    return chunks;
  }

  const message = first.message as Record<string, unknown> | undefined;
  if (message && typeof message === 'object' && typeof message.content === 'string' && message.content) {
    chunks.push({ type: 'content', text: message.content });
  }

  return chunks;
}
