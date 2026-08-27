<script lang="ts">
  import { game } from '../lib/client.svelte';
  import Chat from './Chat.svelte';
  import PartyPanel from './PartyPanel.svelte';
  import SheetPanel from './SheetPanel.svelte';
  import DicePanel from './DicePanel.svelte';
  import InitiativePanel from './InitiativePanel.svelte';
  import MapPanel from './MapPanel.svelte';
  import GmPanel from './GmPanel.svelte';

  type Tab = 'party' | 'sheet' | 'dice' | 'initiative' | 'map';
  let tab = $state<Tab>('party');
  let sidebarOpen = $state(false);
  let gmOpen = $state(false);

  const tabs: Array<[Tab, string]> = [
    ['party', '👥 队伍'],
    ['sheet', '📋 角色卡'],
    ['dice', '🎲 骰子'],
    ['initiative', '⚔️ 先攻'],
    ['map', '🗺️ 地图'],
  ];

  let phaseBadge = $derived(
    game.room?.phase === 'lobby'
      ? { text: '筹备中', cls: 'bg-sky-900/60 text-sky-300' }
      : game.room?.phase === 'playing'
        ? { text: '进行中', cls: 'bg-emerald-900/60 text-emerald-300' }
        : { text: '休眠', cls: 'bg-slate-800 text-slate-400' },
  );

  function copyInvite(): void {
    const url = `${location.origin}/#/room/${game.room?.code}`;
    navigator.clipboard
      .writeText(`来 Fateweaver 跑团！房间码 ${game.room?.code}，链接：${url}`)
      .then(() => game.showToast('info', '邀请链接已复制'))
      .catch(() => game.showToast('error', '复制失败，请手动复制房间码'));
  }
</script>

{#if game.room}
  <div class="flex h-full flex-col">
    <!-- Header -->
    <header class="flex items-center gap-2 border-b border-ink-700 bg-ink-900 px-3 py-2">
      <span class="hidden bg-gradient-to-r from-arcane-400 to-ember-400 bg-clip-text font-bold text-transparent sm:inline">Fateweaver</span>
      <button class="rounded bg-ink-800 px-2 py-1 font-mono text-sm tracking-widest text-slate-200 hover:bg-ink-700" title="复制邀请链接" onclick={copyInvite}>
        {game.room.code} 📋
      </button>
      <span class="rounded px-1.5 py-0.5 text-[10px] {phaseBadge.cls}">{phaseBadge.text}</span>
      <span class="rounded bg-ink-800 px-1.5 py-0.5 text-[10px] text-slate-400">
        {game.room.ruleset === 'coc7e' ? 'CoC 7e' : 'DnD 5e'}
      </span>
      {#if game.room.solo}
        <span class="rounded bg-ink-800 px-1.5 py-0.5 text-[10px] text-slate-400">单人</span>
      {/if}
      <span
        class="ml-1 inline-block h-2 w-2 rounded-full {game.status === 'connected' ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'}"
        title={game.status === 'connected' ? '已连接' : '重连中…'}
      ></span>
      {#if game.status !== 'connected'}
        <span class="text-[10px] text-amber-400">重连中…</span>
      {/if}

      <div class="ml-auto flex items-center gap-1.5">
        {#if game.isHost && game.room.phase === 'lobby'}
          <button class="btn btn-primary !px-2.5 !py-1 !text-xs" onclick={() => game.send({ t: 'phase_set', phase: 'playing' })}>▶ 开始游戏</button>
        {/if}
        {#if game.isHost}
          <button class="btn btn-ghost !px-2.5 !py-1 !text-xs" onclick={() => (gmOpen = true)}>🎩 GM 面板</button>
        {/if}
        <button class="btn btn-ghost !px-2.5 !py-1 !text-xs lg:hidden" onclick={() => (sidebarOpen = !sidebarOpen)}>
          {sidebarOpen ? '✕ 收起' : '☰ 面板'}
        </button>
        <button class="btn btn-ghost !px-2.5 !py-1 !text-xs" onclick={() => game.leaveRoom()}>离开</button>
      </div>
    </header>

    <!-- Main -->
    <div class="relative flex min-h-0 flex-1">
      <Chat />

      <!-- 侧栏（桌面常驻 / 手机浮层） -->
      <aside
        class="absolute inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col border-l border-ink-700 bg-ink-900
          lg:static lg:z-auto lg:w-[400px] {sidebarOpen ? 'flex' : 'hidden lg:flex'}"
      >
        <nav class="flex shrink-0 border-b border-ink-700">
          {#each tabs as [key, label] (key)}
            <button
              class="flex-1 px-1 py-2 text-xs {tab === key ? 'border-b-2 border-arcane-500 text-slate-100' : 'text-slate-500 hover:text-slate-300'}"
              onclick={() => (tab = key)}>{label}</button
            >
          {/each}
        </nav>
        <div class="min-h-0 flex-1 overflow-y-auto">
          {#if tab === 'party'}
            <PartyPanel />
          {:else if tab === 'sheet'}
            <SheetPanel />
          {:else if tab === 'dice'}
            <DicePanel />
          {:else if tab === 'initiative'}
            <InitiativePanel />
          {:else if tab === 'map'}
            <MapPanel />
          {/if}
        </div>
      </aside>
    </div>
  </div>

  {#if gmOpen}
    <GmPanel onclose={() => (gmOpen = false)} />
  {/if}
{/if}
