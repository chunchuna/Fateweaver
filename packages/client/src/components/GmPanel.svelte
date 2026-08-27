<script lang="ts">
  import type { AiConfigInput } from '@fateweaver/shared';
  import { DEEPSEEK_BASE_URL, DEEPSEEK_DEFAULT_MODEL, isLocalEndpoint } from '@fateweaver/shared';
  import { game } from '../lib/client.svelte';
  import { extractPdfText } from '../lib/pdf';
  import { fmtTime } from '../lib/format';

  let { onclose }: { onclose: () => void } = $props();

  const cfg = game.room?.aiConfig;

  // ---- AI 配置表单 ----
  let provider = $state<'deepseek' | 'custom'>(cfg?.provider ?? 'deepseek');
  let baseUrl = $state(cfg?.baseUrl ?? DEEPSEEK_BASE_URL);
  let apiKeyInput = $state('');
  let model = $state(cfg?.model ?? DEEPSEEK_DEFAULT_MODEL);
  let stream = $state(cfg?.stream ?? true);
  let mode = $state<'narrative' | 'full'>(cfg?.mode ?? 'narrative');
  let autoTrigger = $state(cfg?.autoTrigger ?? true);
  let connection = $state<'auto' | 'server' | 'bridge'>(cfg?.connection ?? 'auto');
  let disclaimer = $state(cfg?.disclaimerAccepted ?? false);
  let temperature = $state(cfg?.temperature ?? 1.1);

  // ---- 剧本 ----
  let scriptFileInput: HTMLInputElement | undefined = $state();
  let scriptPaste = $state('');
  let scriptImporting = $state('');

  // ---- AI 控制 ----
  let instruction = $state('');
  let gmSayText = $state('');

  function selectProvider(p: 'deepseek' | 'custom'): void {
    provider = p;
    if (p === 'deepseek') {
      baseUrl = DEEPSEEK_BASE_URL;
      if (!model || model === 'local-model') model = DEEPSEEK_DEFAULT_MODEL;
    } else if (baseUrl === DEEPSEEK_BASE_URL) {
      baseUrl = 'http://localhost:8000/v1';
    }
  }

  let bridgeWillBeUsed = $derived(connection === 'bridge' || (connection === 'auto' && isLocalEndpoint(baseUrl)));

  function saveConfig(): void {
    if (provider === 'custom' && !disclaimer) {
      game.showToast('error', '使用自定义端点前请勾选免责声明');
      return;
    }
    const config: AiConfigInput = {
      provider,
      baseUrl: baseUrl.trim(),
      apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : null,
      model: model.trim(),
      stream,
      mode,
      autoTrigger,
      connection,
      disclaimerAccepted: disclaimer,
      temperature: Number(temperature) || 1.0,
    };
    game.send({ t: 'ai_config_set', config });
    apiKeyInput = '';
    game.showToast('info', 'AI 配置已保存（API Key 服务端加密存储）');
  }

  function testConnection(): void {
    game.aiTestResult = null;
    game.aiTesting = true;
    game.send({ t: 'ai_test' });
  }

  async function importScriptFile(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      let content: string;
      if (file.name.toLowerCase().endsWith('.pdf')) {
        scriptImporting = 'PDF 解析中…';
        content = await extractPdfText(file, (p, total) => (scriptImporting = `PDF 解析中… ${p}/${total} 页`));
      } else {
        content = await file.text();
      }
      if (!content.trim()) {
        game.showToast('error', '未能从文件中提取到文本');
        return;
      }
      game.send({ t: 'script_set', name: file.name.replace(/\.(txt|md|pdf)$/i, ''), content });
    } catch (err) {
      game.showToast('error', `剧本导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      scriptImporting = '';
    }
  }

  function importScriptPaste(): void {
    if (!scriptPaste.trim()) return;
    game.send({ t: 'script_set', name: '粘贴的剧本', content: scriptPaste });
    scriptPaste = '';
  }

  function triggerAi(): void {
    game.send({ t: 'ai_trigger', instruction: instruction.trim() });
    instruction = '';
  }

  function gmSay(): void {
    if (!gmSayText.trim()) return;
    game.send({ t: 'gm_say', text: gmSayText.trim() });
    gmSayText = '';
  }
</script>

<div class="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/60 p-2 backdrop-blur-sm sm:p-6" role="dialog" aria-label="GM 面板">
  <div class="card-dark w-full max-w-2xl">
    <div class="flex items-center justify-between border-b border-ink-700 px-4 py-3">
      <h2 class="text-lg font-semibold text-slate-100">🎩 GM 面板（房主）</h2>
      <button class="btn btn-ghost !px-2 !py-1" onclick={onclose}>关闭 ✕</button>
    </div>

    <div class="flex flex-col gap-4 p-4">
      <!-- ============ AI 配置 ============ -->
      <details open class="rounded-lg border border-ink-700">
        <summary class="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-200">🤖 AI 主持人配置</summary>
        <div class="flex flex-col gap-3 border-t border-ink-700 p-3">
          <div class="grid grid-cols-2 gap-2">
            <button
              class="rounded-lg border p-2.5 text-left text-xs {provider === 'deepseek' ? 'border-arcane-500 bg-arcane-600/15' : 'border-ink-600 bg-ink-850'}"
              onclick={() => selectProvider('deepseek')}
            >
              <div class="font-semibold text-slate-200">DeepSeek 官方 API</div>
              <div class="mt-0.5 text-slate-500">BYOK：填入你自己的 API Key</div>
            </button>
            <button
              class="rounded-lg border p-2.5 text-left text-xs {provider === 'custom' ? 'border-arcane-500 bg-arcane-600/15' : 'border-ink-600 bg-ink-850'}"
              onclick={() => selectProvider('custom')}
            >
              <div class="font-semibold text-slate-200">自定义 OpenAI 兼容端点</div>
              <div class="mt-0.5 text-slate-500">本地反代 / Ollama / LM Studio（面杀）</div>
            </button>
          </div>

          <div>
            <span class="label-dark">Base URL</span>
            <input class="input-dark" bind:value={baseUrl} disabled={provider === 'deepseek'} placeholder="http://localhost:8000/v1" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <span class="label-dark">API Key {cfg?.hasApiKey ? `（已保存 ${cfg.apiKeyMasked}，留空则不变）` : ''}</span>
              <input class="input-dark" type="password" bind:value={apiKeyInput} placeholder={cfg?.hasApiKey ? '••••••••' : 'sk-…（本地端点可留空）'} />
            </div>
            <div>
              <span class="label-dark">模型</span>
              <input class="input-dark" bind:value={model} placeholder="deepseek-chat" />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2 text-xs">
            <label class="flex items-center gap-2 text-slate-300">
              <input type="checkbox" bind:checked={stream} class="accent-arcane-500" /> 流式输出（打字机效果）
            </label>
            <label class="flex items-center gap-2 text-slate-300">
              <input type="checkbox" bind:checked={autoTrigger} class="accent-arcane-500" /> 玩家发言后自动叙事
            </label>
            <label class="flex items-center gap-2 text-slate-300">
              判定模式
              <select class="input-dark !w-auto !py-1" bind:value={mode}>
                <option value="narrative">叙事模式（系统硬算判定）</option>
                <option value="full">全权模式（AI 可改判改数值）</option>
              </select>
            </label>
            <label class="flex items-center gap-2 text-slate-300">
              温度
              <input type="number" step="0.1" min="0" max="2" class="input-dark !w-16 !py-1" bind:value={temperature} />
            </label>
          </div>

          <div>
            <span class="label-dark">连接方式</span>
            <select class="input-dark" bind:value={connection}>
              <option value="auto">自动（localhost/局域网端点走浏览器桥接，公网走服务端）</option>
              <option value="server">强制服务端直连</option>
              <option value="bridge">强制浏览器桥接（面杀模式）</option>
            </select>
            {#if bridgeWillBeUsed}
              <p class="mt-1 rounded bg-sky-950/60 px-2 py-1.5 text-[11px] leading-relaxed text-sky-300">
                🔗 将使用<b>浏览器桥接</b>：AI 请求由你的浏览器直接访问该端点并流式回传，适合本地反代（如
                deepseek-free-api）/ Ollama / LM Studio 面杀场景。要求：你保持在线、该端点允许 CORS 跨域。
              </p>
            {/if}
          </div>

          {#if provider === 'custom'}
            <label class="flex items-start gap-2 rounded bg-amber-950/40 px-2 py-1.5 text-[11px] leading-relaxed text-amber-300">
              <input type="checkbox" bind:checked={disclaimer} class="mt-0.5 accent-amber-500" />
              我了解：自定义端点由我自行搭建/选择，其合规性与稳定性由我自行负责；本应用不内置任何逆向服务，仅按 OpenAI
              兼容协议调用我提供的端点。
            </label>
          {/if}

          <div class="flex items-center gap-2">
            <button class="btn btn-primary" onclick={saveConfig}>保存配置</button>
            <button class="btn btn-ghost" disabled={!cfg || game.aiTesting} onclick={testConnection}>
              {game.aiTesting ? '测试中…' : '测试连接'}
            </button>
          </div>
          {#if game.aiTestResult}
            <p class="rounded px-2 py-1.5 text-xs {game.aiTestResult.ok ? 'bg-emerald-950/60 text-emerald-300' : 'bg-red-950/60 text-red-300'}">
              {game.aiTestResult.message}
            </p>
          {/if}
          {#if cfg}
            <p class="text-[10px] text-slate-600">
              当前生效：{cfg.provider === 'deepseek' ? 'DeepSeek 官方' : '自定义端点'} · {cfg.model} ·
              {cfg.effectiveTransport === 'bridge' ? '浏览器桥接' : '服务端直连'} · {cfg.mode === 'full' ? '全权模式' : '叙事模式'}
            </p>
          {/if}
        </div>
      </details>

      <!-- ============ 剧本管理 ============ -->
      <details open class="rounded-lg border border-ink-700">
        <summary class="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-200">📖 剧本（只给 AI 与房主看，玩家不可见）</summary>
        <div class="flex flex-col gap-3 border-t border-ink-700 p-3">
          {#if game.room?.script}
            <div class="flex items-center gap-2 text-sm">
              <span class="text-slate-300">《{game.room.script.name}》</span>
              <span class="text-xs text-slate-500">{Math.round(game.room.script.size / 1000)}k 字符</span>
              <button class="btn btn-danger !px-2 !py-0.5 !text-xs" onclick={() => game.send({ t: 'script_clear' })}>移除</button>
            </div>
            {#if game.room.scriptContent}
              <details class="text-xs">
                <summary class="cursor-pointer text-slate-500">预览剧本内容</summary>
                <pre class="mt-1 max-h-64 overflow-y-auto rounded bg-ink-950 p-2 whitespace-pre-wrap text-slate-400">{game.room.scriptContent.slice(0, 20000)}</pre>
              </details>
            {/if}
          {:else}
            <p class="text-xs text-slate-500">当前无剧本 —— AI 将即兴发挥。可导入 .txt / .md / .pdf（浏览器内抽取文本，不上传原文件）。</p>
          {/if}
          <div class="flex items-center gap-2">
            <button class="btn btn-ghost !text-xs" onclick={() => scriptFileInput?.click()} disabled={!!scriptImporting}>
              {scriptImporting || '导入文件（txt/md/pdf）'}
            </button>
            <input type="file" accept=".txt,.md,.markdown,.pdf" class="hidden" bind:this={scriptFileInput} onchange={importScriptFile} />
          </div>
          <div class="flex flex-col gap-1">
            <textarea class="input-dark min-h-16 !text-xs" placeholder="或直接粘贴剧本文本…" bind:value={scriptPaste}></textarea>
            <button class="btn btn-ghost self-start !text-xs" disabled={!scriptPaste.trim()} onclick={importScriptPaste}>使用粘贴内容</button>
          </div>
        </div>
      </details>

      <!-- ============ AI 控制 / 接管 ============ -->
      <details open class="rounded-lg border border-ink-700">
        <summary class="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-200">🎬 主持控制</summary>
        <div class="flex flex-col gap-3 border-t border-ink-700 p-3">
          <div class="flex gap-2">
            <input class="input-dark flex-1 !text-xs" placeholder="给 AI 的指令（可选），如：让队伍在旅店遇到神秘商人" bind:value={instruction} />
            <button class="btn btn-primary !text-xs" disabled={game.room?.aiBusy} onclick={triggerAi}>
              {game.room?.aiBusy ? 'AI 叙事中…' : '触发 AI 叙事'}
            </button>
          </div>
          {#if game.room?.aiBusy}
            <button class="btn btn-danger self-start !text-xs" onclick={() => game.send({ t: 'ai_stop' })}>⏹ 停止本次叙事</button>
          {/if}
          <div class="flex gap-2">
            <textarea class="input-dark min-h-12 flex-1 !text-xs" placeholder="以 GM 身份直接发言（AI 拒答/出错时接管叙事）" bind:value={gmSayText}></textarea>
            <button class="btn btn-ghost !text-xs" disabled={!gmSayText.trim()} onclick={gmSay}>发送</button>
          </div>
          <div class="flex flex-wrap gap-2 border-t border-ink-700 pt-2">
            {#if game.room?.phase === 'lobby'}
              <button class="btn btn-primary !text-xs" onclick={() => game.send({ t: 'phase_set', phase: 'playing' })}>▶ 开始游戏</button>
            {:else if game.room?.phase === 'playing'}
              <button class="btn btn-ghost !text-xs" onclick={() => game.send({ t: 'phase_set', phase: 'lobby' })}>⏸ 暂停回筹备</button>
            {/if}
          </div>
        </div>
      </details>

      <!-- ============ 工具日志 ============ -->
      <details class="rounded-lg border border-ink-700">
        <summary class="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-200">🔧 AI 工具调用日志（{game.room?.toolLog.length ?? 0}）</summary>
        <div class="max-h-64 overflow-y-auto border-t border-ink-700 p-3">
          {#each [...(game.room?.toolLog ?? [])].reverse() as entry, i (i)}
            <div class="mb-2 rounded bg-ink-850 p-2 text-xs">
              <div class="flex gap-2">
                <span class="font-mono text-arcane-400">{entry.tool}</span>
                <span class="text-slate-600">{fmtTime(entry.ts)}</span>
              </div>
              <div class="mt-0.5 font-mono text-[10px] break-all text-slate-500">{JSON.stringify(entry.args)}</div>
              <div class="mt-0.5 text-slate-300">{entry.summary}</div>
            </div>
          {:else}
            <p class="text-xs text-slate-600">暂无工具调用</p>
          {/each}
        </div>
      </details>
    </div>
  </div>
</div>
