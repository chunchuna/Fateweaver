import type { BridgeFetchPayload, ClientMessage } from '@fateweaver/shared';

const active = new Map<string, AbortController>();

/**
 * 面杀桥接：房主浏览器代替服务端 fetch 本地端点（localhost / 局域网反代），
 * 并把响应体流式回传给服务端。
 */
export async function handleBridgeFetch(
  payload: BridgeFetchPayload,
  send: (msg: ClientMessage) => void,
): Promise<void> {
  const { requestId, url, method, headers, body } = payload;
  const controller = new AbortController();
  active.set(requestId, controller);
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: method === 'GET' ? undefined : body,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      send({ t: 'bridge_error', requestId, error: `HTTP ${res.status}: ${text.slice(0, 300)}` });
      return;
    }
    if (!res.body) {
      send({ t: 'bridge_chunk', requestId, data: await res.text() });
      send({ t: 'bridge_end', requestId, status: res.status });
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const data = decoder.decode(value, { stream: true });
      if (data) send({ t: 'bridge_chunk', requestId, data });
    }
    const tail = decoder.decode();
    if (tail) send({ t: 'bridge_chunk', requestId, data: tail });
    send({ t: 'bridge_end', requestId, status: res.status });
  } catch (err) {
    if (controller.signal.aborted) {
      send({ t: 'bridge_error', requestId, error: '请求已中止' });
    } else if (err instanceof TypeError) {
      send({
        t: 'bridge_error',
        requestId,
        error: `浏览器请求失败：${err.message}。常见原因：本地端点未启动 / 地址错误 / 未开启 CORS 跨域（如 Ollama 需设置 OLLAMA_ORIGINS=*，LM Studio 需开启 CORS 选项）`,
      });
    } else {
      send({ t: 'bridge_error', requestId, error: String(err) });
    }
  } finally {
    active.delete(requestId);
  }
}

export function abortBridgeFetch(requestId: string): void {
  active.get(requestId)?.abort();
  active.delete(requestId);
}
