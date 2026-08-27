<script lang="ts">
  import type { Channel, RoomEvent } from '@fateweaver/shared';
  import { game } from '../lib/client.svelte';
  import { describeCheck, fmtTime, formatDice, outcomeColor } from '../lib/format';

  let channel = $state<Channel>('ic');
  let draft = $state('');
  let listEl: HTMLDivElement | undefined = $state();
  let filter = $state<'all' | 'ic' | 'ooc'>('all');

  const seatColors = ['text-sky-300', 'text-rose-300', 'text-emerald-300', 'text-amber-300', 'text-fuchsia-300', 'text-teal-300', 'text-orange-300', 'text-indigo-300'];

  function colorFor(seatId: string | null): string {
    if (!seatId || !game.room) return 'text-slate-300';
    const idx = game.room.seats.findIndex((s) => s.id === seatId);
    return seatColors[(idx + seatColors.length) % seatColors.length] ?? 'text-slate-300';
  }

  let events = $derived(
    (game.room?.events ?? []).filter((e) => {
      if (filter === 'all') return true;
      if (e.payload.type === 'chat') return e.payload.channel === filter;
      return filter === 'ic';
    }),
  );

  // 新消息自动滚动到底部
  $effect(() => {
    void events.length;
    void game.aiStream?.text;
    if (listEl) {
      const el = listEl;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 200;
      if (nearBottom) {
        requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight }));
      }
    }
  });

  function sendDraft(): void {
    const text = draft.trim();
    if (!text) return;
    // 斜杠命令：/r 公式 [原因]、/rh 公式（暗骰）
    const rollMatch = /^\/(r|rh)\s+(\S+)(?:\s+(.*))?$/.exec(text);
    if (rollMatch) {
      game.send({ t: 'roll', formula: rollMatch[2], secret: rollMatch[1] === 'rh', reason: rollMatch[3] ?? '' });
      draft = '';
      return;
    }
    game.send({ t: 'chat', channel, text });
    draft = '';
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendDraft();
    }
  }

  let icBlocked = $derived(channel === 'ic' && !game.canSpeakIC);
  let turnSeat = $derived(game.currentTurnSeat);
</script>

{#snippet centered(text: string, cls: string)}
  <div class="my-1 text-center text-xs {cls}">{text}</div>
{/snippet}

{#snippet eventView(e: RoomEvent)}
  {@const p = e.payload}
  {#if p.type === 'chat'}
    {#if p.channel === 'ic'}
      <div class="group px-1 py-0.5">
        <span class="mr-1 text-[10px] text-slate-600">{fmtTime(e.ts)}</span>
        <span class="font-semibold {colorFor(p.seatId)}">{p.nickname}</span>
        <span class="text-slate-200">：{p.text}</span>
      </div>
    {:else}
      <div class="px-1 py-0.5 text-sm opacity-70">
        <span class="mr-1 rounded bg-ink-700 px-1 text-[10px] text-slate-400">OOC</span>
        <span class="{colorFor(p.seatId)}">{p.nickname}</span>
        <span class="text-slate-400">：{p.text}</span>
      </div>
    {/if}
  {:else if p.type === 'system'}
    {@render centered(p.text, 'text-slate-500')}
  {:else if p.type === 'roll'}
    <div class="my-0.5 rounded-md bg-ink-850 px-2 py-1 text-sm">
      🎲 <span class="{colorFor(p.seatId)}">{p.nickname}</span>
      {#if p.hidden}
        <span class="text-slate-500">进行了一次暗骰……</span>
      {:else}
        <span class="text-slate-400">掷 {p.result.formula}{p.reason ? `（${p.reason}）` : ''}：</span>
        <span class="text-slate-300">{formatDice(p.result)}</span>
        {#if p.secret}<span class="ml-1 rounded bg-ink-700 px-1 text-[10px] text-amber-400">暗骰</span>{/if}
      {/if}
    </div>
  {:else if p.type === 'check'}
    <div class="my-0.5 rounded-md bg-ink-850 px-2 py-1 text-sm">
      ⚖️ <span class="{colorFor(p.seatId)}">{p.nickname}</span>
      <span class="text-slate-400">{describeCheck(p.result)}{p.reason ? `（${p.reason}）` : ''} → </span>
      <span class="{outcomeColor(p.result)}">
        {p.result.kind === 'san' ? (p.result.success ? '成功' : '失败') : p.result.outcomeText}
      </span>
    </div>
  {:else if p.type === 'turn'}
    {@const seat = game.room?.seats.find((s) => s.id === p.currentSeatId)}
    {@render centered(
      `▶ ${p.reason || (seat ? `轮到 ${seat.sheet.name || seat.nickname}` : '回合推进')}`,
      'text-arcane-400',
    )}
  {:else if p.type === 'phase'}
    {@render centered(
      p.phase === 'playing' ? '—— 游戏进行中 ——' : p.phase === 'lobby' ? '—— 筹备阶段 ——' : '—— 房间休眠 ——',
      'text-slate-500 font-medium',
    )}
  {:else if p.type === 'stat'}
    {@render centered(
      `${p.nickname} 的 ${p.stat.toUpperCase()} ${p.from} → ${p.to}${p.reason ? `（${p.reason}）` : ''}`,
      p.to < p.from ? 'text-red-400/80' : 'text-emerald-400/80',
    )}
  {:else if p.type === 'combat'}
    {@render centered(`⚔️ ${p.text}`, 'text-orange-400')}
  {:else if p.type === 'ai_message'}
    <div class="my-2 rounded-lg border-l-4 border-arcane-500 bg-ink-850 px-3 py-2">
      <div class="mb-1 text-[10px] font-semibold tracking-wider text-arcane-400">
        GM · 主持人 <span class="text-slate-600">{fmtTime(e.ts)}</span>
      </div>
      <div class="text-sm leading-relaxed whitespace-pre-wrap text-slate-200">{p.text}</div>
    </div>
  {:else if p.type === 'ai_tool'}
    <div class="my-0.5 px-2 text-xs text-slate-500">🔧 {p.summary}</div>
  {:else if p.type === 'adjudicate'}
    {@render centered(`⚡ 改判（${p.by}）：${p.text}`, 'text-amber-400')}
  {/if}
{/snippet}

<div class="flex h-full min-w-0 flex-1 flex-col">
  <!-- 频道过滤 -->
  <div class="flex items-center gap-1 border-b border-ink-700 px-3 py-1.5 text-xs">
    {#each [['all', '全部'], ['ic', '剧情 IC'], ['ooc', '场外 OOC']] as [key, label] (key)}
      <button
        class="rounded px-2 py-0.5 {filter === key ? 'bg-ink-700 text-slate-200' : 'text-slate-500 hover:text-slate-300'}"
        onclick={() => (filter = key as typeof filter)}>{label}</button
      >
    {/each}
    {#if game.room?.aiBusy}
      <span class="ml-auto flex items-center gap-1 text-arcane-400">
        <span class="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-arcane-400"></span> AI 叙事中…
        {#if game.isHost}
          <button class="ml-1 text-slate-500 underline hover:text-slate-300" onclick={() => game.send({ t: 'ai_stop' })}>停止</button>
        {/if}
      </span>
    {/if}
  </div>

  <!-- 消息流 -->
  <div bind:this={listEl} class="min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3">
    {#each events as e (e.seq)}
      {@render eventView(e)}
    {/each}
    {#if game.aiStream}
      <div class="my-2 rounded-lg border-l-4 border-arcane-500/60 bg-ink-850 px-3 py-2">
        <div class="mb-1 text-[10px] font-semibold tracking-wider text-arcane-400">GM · 主持人（输出中…）</div>
        <div class="text-sm leading-relaxed whitespace-pre-wrap text-slate-300">
          {game.aiStream.text}<span class="animate-pulse text-arcane-400">▍</span>
        </div>
      </div>
    {/if}
  </div>

  <!-- 回合提示 -->
  {#if game.room?.phase === 'playing' && game.room.turn.enabled}
    <div class="border-t border-ink-700 px-3 py-1 text-xs text-slate-500">
      {#if turnSeat}
        当前回合：<span class="{turnSeat.id === game.seatId ? 'font-semibold text-emerald-400' : colorFor(turnSeat.id)}">
          {turnSeat.sheet.name || turnSeat.nickname}{turnSeat.id === game.seatId ? '（你）' : ''}
        </span>
        · 第 {game.room.turn.round} 轮
      {:else}
        自由发言
      {/if}
    </div>
  {/if}

  <!-- 输入区 -->
  <div class="border-t border-ink-700 p-2 sm:p-3">
    <div class="flex items-end gap-2">
      <div class="flex flex-col gap-1">
        <button
          class="rounded px-2 py-1 text-xs font-medium {channel === 'ic' ? 'bg-arcane-600 text-white' : 'bg-ink-800 text-slate-400'}"
          onclick={() => (channel = 'ic')}>IC</button
        >
        <button
          class="rounded px-2 py-1 text-xs font-medium {channel === 'ooc' ? 'bg-ink-600 text-white' : 'bg-ink-800 text-slate-400'}"
          onclick={() => (channel = 'ooc')}>OOC</button
        >
      </div>
      <textarea
        class="input-dark max-h-32 min-h-[2.6rem] flex-1 resize-none"
        rows="1"
        placeholder={icBlocked
          ? `还没轮到你（现在是 ${turnSeat ? turnSeat.sheet.name || turnSeat.nickname : '…'} 的回合），可切到 OOC 发言`
          : channel === 'ic'
            ? '以角色身份发言…（/r 1d100 掷骰，/rh 暗骰，Enter 发送）'
            : '场外闲聊，不影响剧情…'}
        bind:value={draft}
        onkeydown={onKeydown}
        disabled={icBlocked}
      ></textarea>
      <button class="btn btn-primary" disabled={icBlocked || !draft.trim()} onclick={sendDraft}>发送</button>
    </div>
  </div>
</div>
