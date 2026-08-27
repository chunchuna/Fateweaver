import { nanoid } from 'nanoid';
import type { Room } from '../room.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmResult {
  content: string;
  toolCalls: LlmToolCall[];
  finishReason: string | null;
}

export interface LlmCallOptions {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  temperature: number;
  stream: boolean;
  messages: ChatMessage[];
  tools: ToolSpec[] | null;
  transport: 'server' | 'bridge';
  room: Room;
  signal: AbortSignal;
  onContentDelta: (delta: string) => void;
}

export class LlmError extends Error {}

/** 规范化 chat completions URL：兼容带/不带 /v1 的 base */
export function chatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(base)) return base;
  if (/\/v\d+$/.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

export function modelsUrl(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  if (/\/v\d+$/.test(base)) return `${base}/models`;
  return `${base}/v1/models`;
}

export async function callLlm(opts: LlmCallOptions): Promise<LlmResult> {
  const url = chatCompletionsUrl(opts.baseUrl);
  const body = JSON.stringify({
    model: opts.model,
    messages: opts.messages,
    temperature: opts.temperature,
    stream: opts.stream,
    ...(opts.tools && opts.tools.length ? { tools: opts.tools } : {}),
  });
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;

  const parser = new ResponseParser(opts.stream, opts.onContentDelta);

  if (opts.transport === 'server') {
    await serverFetchStream(url, headers, body, opts.signal, (chunk) => parser.feed(chunk));
  } else {
    await bridgeFetchStream(opts.room, url, headers, body, opts.signal, (chunk) => parser.feed(chunk));
  }
  return parser.finish();
}

/** 测试端点连通性（GET /models，失败则退回最小化 chat 请求） */
export async function testEndpoint(opts: {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  transport: 'server' | 'bridge';
  room: Room;
}): Promise<{ ok: boolean; message: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;
  const signal = AbortSignal.timeout(20000);
  try {
    let text = '';
    if (opts.transport === 'server') {
      await serverFetchStream(modelsUrl(opts.baseUrl), headers, null, signal, (c) => (text += c));
    } else {
      await bridgeFetchStream(opts.room, modelsUrl(opts.baseUrl), headers, null, signal, (c) => (text += c));
    }
    let modelNames = '';
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed?.data)) {
        modelNames = parsed.data
          .slice(0, 8)
          .map((m: { id?: string }) => m.id)
          .filter(Boolean)
          .join(', ');
      }
    } catch {
      // 非标准响应，但连接成功
    }
    return {
      ok: true,
      message: `连接成功（${opts.transport === 'bridge' ? '浏览器桥接' : '服务端直连'}）${modelNames ? `，可用模型：${modelNames}` : ''}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let hint = '';
    if (/CORS|cors|Failed to fetch|NetworkError/i.test(msg)) {
      hint = '。可能是本地端点未开启 CORS：请为本地服务开启跨域（如 Ollama 设置 OLLAMA_ORIGINS=*）';
    } else if (/401|403/.test(msg)) {
      hint = '。API Key 无效或缺失';
    } else if (/ECONNREFUSED|ENOTFOUND|timeout|Timeout/i.test(msg)) {
      hint = '。端点无法访问，请确认服务已启动、地址正确';
    }
    return { ok: false, message: `连接失败：${msg}${hint}` };
  }
}

async function serverFetchStream(
  url: string,
  headers: Record<string, string>,
  body: string | null,
  signal: AbortSignal,
  onChunk: (text: string) => void,
): Promise<void> {
  const res = await fetch(url, {
    method: body === null ? 'GET' : 'POST',
    headers,
    body,
    signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new LlmError(`HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }
  if (!res.body) {
    onChunk(await res.text());
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onChunk(decoder.decode(value, { stream: true }));
  }
  onChunk(decoder.decode());
}

const BRIDGE_TIMEOUT_MS = 120000;

/**
 * 面杀桥接：把请求下发给房主浏览器执行 fetch，
 * 房主浏览器把响应体流式回传（bridge_chunk / bridge_end / bridge_error）。
 */
function bridgeFetchStream(
  room: Room,
  url: string,
  headers: Record<string, string>,
  body: string | null,
  signal: AbortSignal,
  onChunk: (text: string) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const hostConns = room.conns.get(room.actingHostSeatId) ?? room.conns.get(room.hostSeatId);
    if (!hostConns || hostConns.size === 0) {
      reject(new LlmError('桥接模式需要房主浏览器在线'));
      return;
    }
    const requestId = nanoid(12);
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timer);
      room.bridgePending.delete(requestId);
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      room.sendToHost({ t: 'bridge_abort', requestId });
      reject(new LlmError('请求已中止'));
    };
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        cleanup();
        reject(new LlmError('桥接请求超时（房主浏览器无响应）'));
      }, BRIDGE_TIMEOUT_MS);
    };
    signal.addEventListener('abort', onAbort);
    room.bridgePending.set(requestId, {
      onChunk: (data) => {
        resetTimer();
        onChunk(data);
      },
      onEnd: () => {
        cleanup();
        resolve();
      },
      onError: (err) => {
        cleanup();
        reject(new LlmError(err));
      },
    });
    resetTimer();
    room.sendToHost({
      t: 'bridge_fetch',
      payload: { requestId, url, method: body === null ? 'GET' : 'POST', headers, body: body ?? '' },
    });
  });
}

/** 解析 OpenAI 兼容响应：流式 SSE 或整体 JSON */
class ResponseParser {
  private stream: boolean;
  private onDelta: (d: string) => void;
  private buffer = '';
  private whole = '';
  private content = '';
  private finishReason: string | null = null;
  private toolAcc = new Map<number, { id: string; name: string; arguments: string }>();

  constructor(stream: boolean, onDelta: (d: string) => void) {
    this.stream = stream;
    this.onDelta = onDelta;
  }

  feed(chunk: string): void {
    if (!this.stream) {
      this.whole += chunk;
      return;
    }
    this.buffer += chunk;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.replace(/\r$/, '');
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        this.processStreamObject(JSON.parse(data));
      } catch {
        // 忽略无法解析的行
      }
    }
  }

  private processStreamObject(obj: {
    error?: { message?: string };
    choices?: Array<{
      delta?: {
        content?: string | null;
        tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
      };
      message?: { content?: string | null };
      finish_reason?: string | null;
    }>;
  }): void {
    if (obj.error?.message) throw new LlmError(obj.error.message);
    const choice = obj.choices?.[0];
    if (!choice) return;
    const delta = choice.delta;
    if (delta?.content) {
      this.content += delta.content;
      this.onDelta(delta.content);
    }
    if (delta?.tool_calls) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index ?? 0;
        let acc = this.toolAcc.get(idx);
        if (!acc) {
          acc = { id: '', name: '', arguments: '' };
          this.toolAcc.set(idx, acc);
        }
        if (tc.id) acc.id = tc.id;
        if (tc.function?.name) acc.name += tc.function.name;
        if (tc.function?.arguments) acc.arguments += tc.function.arguments;
      }
    }
    if (choice.finish_reason) this.finishReason = choice.finish_reason;
  }

  finish(): LlmResult {
    if (!this.stream) {
      let obj: {
        error?: { message?: string };
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
          };
          finish_reason?: string | null;
        }>;
      };
      try {
        obj = JSON.parse(this.whole);
      } catch {
        throw new LlmError(`响应不是有效 JSON：${this.whole.slice(0, 300)}`);
      }
      if (obj.error?.message) throw new LlmError(obj.error.message);
      const choice = obj.choices?.[0];
      const msg = choice?.message;
      const content = msg?.content ?? '';
      if (content) this.onDelta(content);
      const toolCalls = (msg?.tool_calls ?? []).map((tc, i) => ({
        id: tc.id ?? `call_${i}`,
        name: tc.function?.name ?? '',
        arguments: tc.function?.arguments ?? '',
      }));
      return { content, toolCalls, finishReason: choice?.finish_reason ?? null };
    }
    const toolCalls = [...this.toolAcc.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([i, acc]) => ({ id: acc.id || `call_${i}`, name: acc.name, arguments: acc.arguments }));
    return { content: this.content, toolCalls, finishReason: this.finishReason };
  }
}
