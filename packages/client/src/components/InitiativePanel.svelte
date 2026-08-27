<script lang="ts">
  import { game } from '../lib/client.svelte';

  let npcName = $state('');
  let npcValue = $state(10);

  let combat = $derived(game.room?.combat ?? null);
  let turn = $derived(game.room?.turn);

  function addNpc(): void {
    if (!npcName.trim()) return;
    game.send({ t: 'initiative_add', name: npcName.trim(), value: Number(npcValue) || 0 });
    npcName = '';
  }
</script>

<div class="flex flex-col gap-4 p-3">
  <!-- 回合控制 -->
  <section class="card-dark p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-200">⏱️ 回合</h3>
    {#if turn?.enabled}
      <p class="mb-2 text-xs text-slate-400">
        严格轮流发言 · 第 {turn.round} 轮 · 当前：
        <span class="text-arcane-400">{game.currentTurnSeat?.sheet.name || game.currentTurnSeat?.nickname || '—'}</span>
      </p>
      <div class="mb-2 flex flex-col gap-1">
        {#each turn.order as seatId, i (seatId)}
          {@const seat = game.room?.seats.find((s) => s.id === seatId)}
          {#if seat}
            <div class="flex items-center gap-2 rounded px-2 py-1 text-sm {i === turn.index ? 'bg-arcane-600/20 text-arcane-400' : 'text-slate-400'}">
              <span class="w-4 text-xs">{i === turn.index ? '▶' : ''}</span>
              <span>{seat.sheet.name || seat.nickname}</span>
              {#if !seat.connected}<span class="text-[10px] text-slate-600">离线</span>{/if}
              {#if game.isHost && i !== turn.index}
                <button class="ml-auto text-[10px] text-slate-500 hover:text-arcane-400" onclick={() => game.send({ t: 'turn_set', seatId })}>点名</button>
              {/if}
            </div>
          {/if}
        {/each}
      </div>
    {:else}
      <p class="mb-2 text-xs text-slate-500">自由发言模式（未开启严格轮流）</p>
    {/if}
    {#if game.isHost}
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={() => game.send({ t: 'turn_toggle', enabled: !turn?.enabled })}>
          {turn?.enabled ? '关闭轮流发言' : '开启轮流发言'}
        </button>
        {#if turn?.enabled}
          <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={() => game.send({ t: 'turn_next' })}>下一位 →</button>
        {/if}
      </div>
    {/if}
  </section>

  <!-- 先攻面板 -->
  <section class="card-dark p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-200">⚔️ 先攻顺序</h3>
    {#if combat?.active}
      <p class="mb-2 text-xs text-orange-400">战斗中 · 第 {combat.round} 轮</p>
      <div class="mb-2 flex flex-col gap-1">
        {#each combat.initiative as entry, i (i)}
          <div class="flex items-center gap-2 rounded px-2 py-1 text-sm {i === combat.index ? 'bg-orange-600/20 text-orange-300' : 'text-slate-400'}">
            <span class="w-4 text-xs">{i === combat.index ? '▶' : ''}</span>
            <span class="flex-1">{entry.name}</span>
            {#if !entry.seatId}<span class="rounded bg-ink-700 px-1 text-[10px] text-slate-500">NPC</span>{/if}
            <span class="font-mono text-xs">{entry.value}</span>
          </div>
        {/each}
      </div>
      {#if game.isHost}
        <div class="mb-2 flex gap-2">
          <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={() => game.send({ t: 'turn_next' })}>下一位 →</button>
          <button class="btn btn-danger !px-2 !py-1 !text-xs" onclick={() => game.send({ t: 'combat_end' })}>结束战斗</button>
        </div>
      {/if}
    {:else}
      <p class="mb-2 text-xs text-slate-500">当前不在战斗中</p>
      {#if game.isHost}
        <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={() => game.send({ t: 'combat_start' })}>
          开始战斗（自动掷先攻）
        </button>
      {/if}
    {/if}

    {#if game.isHost}
      <div class="mt-3 border-t border-ink-700 pt-2">
        <p class="mb-1 text-[10px] text-slate-500">添加 NPC / 怪物先攻</p>
        <div class="flex gap-1">
          <input class="input-dark flex-1 !text-xs" placeholder="名称" bind:value={npcName} />
          <input type="number" class="input-dark !w-16 !text-xs" bind:value={npcValue} />
          <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={addNpc}>加入</button>
        </div>
      </div>
    {/if}
  </section>
</div>
