<script lang="ts">
  import type { Ruleset } from '@fateweaver/shared';
  import { game } from '../lib/client.svelte';

  let nickname = $state(game.identity.nickname);
  let ruleset = $state<Ruleset>('coc7e');
  let joinCode = $state('');
  let busy = $derived(game.status === 'connecting' || game.status === 'reconnecting');
  const onGithubPages = $derived(location.hostname === 'chunchuna.github.io');
  const wsConfigured = Boolean(import.meta.env.VITE_WS_URL);

  function commitNickname(): void {
    game.setNickname(nickname);
    nickname = game.identity.nickname;
  }

  function create(solo: boolean): void {
    commitNickname();
    game.createRoom(ruleset, solo);
  }

  function join(): void {
    if (!/^\d{6}$/.test(joinCode.trim())) {
      game.showToast('error', '请输入 6 位数字房间码');
      return;
    }
    commitNickname();
    game.joinRoom(joinCode.trim());
  }
</script>

<div class="flex min-h-full items-center justify-center overflow-y-auto px-4 py-10">
  <div class="w-full max-w-2xl">
    <header class="mb-10 text-center">
      <h1 class="bg-gradient-to-r from-arcane-400 via-fuchsia-300 to-ember-400 bg-clip-text text-5xl font-bold text-transparent">
        Fateweaver
      </h1>
      <p class="mt-3 text-sm text-slate-400">命运织机 · AI 主持的网页跑团 · CoC 7e / DnD 5e</p>
    </header>

    {#if onGithubPages && !wsConfigured}
      <div class="card-dark mb-6 border-amber-800/50 bg-amber-950/30 p-4 text-sm text-amber-200">
        <p class="font-medium">GitHub Pages 仅托管前端页面</p>
        <p class="mt-1 text-amber-200/80">
          联机需要 WebSocket 后端。请先在
          <a class="underline" href="https://dashboard.render.com" target="_blank" rel="noreferrer">Render</a>
          连接本仓库部署后端，然后在 GitHub 仓库 Settings → Secrets → Actions 添加
          <code class="rounded bg-black/30 px-1">FATEWEAVER_WS_URL</code>（例如
          <code class="rounded bg-black/30 px-1">wss://你的服务.onrender.com/ws</code>），重新运行 Deploy 工作流。
        </p>
        <p class="mt-2 text-amber-200/70">更简单：直接使用 Render 提供的全栈地址（前后端一体），无需 GitHub Pages。</p>
      </div>
    {/if}

    <div class="card-dark mb-6 p-5">
      <label class="label-dark" for="nickname">你的昵称（免注册，保存在本机）</label>
      <div class="flex gap-2">
        <input id="nickname" class="input-dark" maxlength="24" bind:value={nickname} onblur={commitNickname} />
      </div>
    </div>

    <div class="grid gap-6 sm:grid-cols-2">
      <div class="card-dark flex flex-col p-5">
        <h2 class="mb-1 text-lg font-semibold text-slate-100">创建房间</h2>
        <p class="mb-4 text-xs text-slate-500">你将成为房主（KP/DM），可配置 AI 主持人与剧本</p>

        <span class="label-dark">规则体系</span>
        <div class="mb-5 grid grid-cols-2 gap-2">
          <button
            class="rounded-lg border px-3 py-2.5 text-sm transition
              {ruleset === 'coc7e' ? 'border-arcane-500 bg-arcane-600/20 text-arcane-400' : 'border-ink-600 bg-ink-800 text-slate-400 hover:border-ink-600'}"
            onclick={() => (ruleset = 'coc7e')}
          >
            克苏鲁的呼唤<br /><span class="text-xs opacity-70">CoC 7e · d100</span>
          </button>
          <button
            class="rounded-lg border px-3 py-2.5 text-sm transition
              {ruleset === 'dnd5e' ? 'border-ember-500 bg-ember-500/15 text-ember-400' : 'border-ink-600 bg-ink-800 text-slate-400 hover:border-ink-600'}"
            onclick={() => (ruleset = 'dnd5e')}
          >
            龙与地下城<br /><span class="text-xs opacity-70">DnD 5e · d20</span>
          </button>
        </div>

        <div class="mt-auto flex flex-col gap-2">
          <button class="btn btn-primary w-full" disabled={busy} onclick={() => create(false)}>
            创建多人房间
          </button>
          <button class="btn btn-ghost w-full" disabled={busy} onclick={() => create(true)}>
            单人模式一键开团
          </button>
        </div>
      </div>

      <div class="card-dark flex flex-col p-5">
        <h2 class="mb-1 text-lg font-semibold text-slate-100">加入房间</h2>
        <p class="mb-4 text-xs text-slate-500">输入房主分享的 6 位房间码</p>
        <input
          class="input-dark mb-3 text-center text-2xl tracking-[0.5em]"
          maxlength="6"
          inputmode="numeric"
          placeholder="000000"
          bind:value={joinCode}
          onkeydown={(e) => e.key === 'Enter' && join()}
        />
        {#if game.joinError}
          <p class="mb-3 text-xs text-red-400">{game.joinError}</p>
        {/if}
        <button class="btn btn-primary mt-auto w-full" disabled={busy} onclick={join}>加入</button>
      </div>
    </div>

    <footer class="mt-10 text-center text-xs text-slate-600">
      <p>骰子服务端权威 · 断线自动重连 · 房间跨天续团（SQLite 持久化）</p>
      <p class="mt-1">AI 支持 DeepSeek 官方 API / 任意 OpenAI 兼容端点（含本地反代，面杀桥接模式）</p>
    </footer>
  </div>
</div>
