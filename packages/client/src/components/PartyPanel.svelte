<script lang="ts">
  import type { Seat } from '@fateweaver/shared';
  import { game } from '../lib/client.svelte';

  let newStatus = $state('');
  let statusTarget = $state('');

  function canEdit(seat: Seat): boolean {
    return seat.id === game.seatId || game.isHost;
  }

  function bump(seat: Seat, stat: string, delta: number): void {
    const resources = seat.sheet.resources as Record<string, { cur: number; max: number }>;
    const bar = resources[stat];
    if (!bar) return;
    game.send({ t: 'stat_set', seatId: seat.id, stat, value: bar.cur + delta, reason: '', });
  }

  function addStatus(seat: Seat): void {
    const s = newStatus.trim();
    if (!s) return;
    const sheet = JSON.parse(JSON.stringify(seat.sheet));
    if (!sheet.status.includes(s)) sheet.status.push(s);
    game.send({ t: 'sheet_update', seatId: seat.id, sheet });
    newStatus = '';
    statusTarget = '';
  }

  function removeStatus(seat: Seat, s: string): void {
    if (!canEdit(seat)) return;
    const sheet = JSON.parse(JSON.stringify(seat.sheet));
    sheet.status = sheet.status.filter((x: string) => x !== s);
    game.send({ t: 'sheet_update', seatId: seat.id, sheet });
  }

  const barColor: Record<string, string> = {
    hp: 'bg-red-500',
    san: 'bg-sky-500',
    mp: 'bg-fuchsia-500',
  };
  const barLabel: Record<string, string> = { hp: 'HP', san: 'SAN', mp: 'MP' };
</script>

<div class="flex flex-col gap-3 p-3">
  {#each game.room?.seats ?? [] as seat (seat.id)}
    {@const editable = canEdit(seat)}
    <div class="card-dark p-3 {seat.id === game.seatId ? 'ring-1 ring-arcane-600/50' : ''}">
      <div class="mb-2 flex items-center gap-2">
        <span class="inline-block h-2 w-2 rounded-full {seat.connected ? 'bg-emerald-400' : 'bg-slate-600'}" title={seat.connected ? '在线' : '离线'}></span>
        <span class="truncate font-semibold text-slate-100">{seat.sheet.name || seat.nickname}</span>
        <span class="truncate text-xs text-slate-500">{seat.nickname}</span>
        {#if seat.id === game.room?.hostSeatId}
          <span class="ml-auto rounded bg-ember-500/20 px-1.5 py-0.5 text-[10px] text-ember-400">房主</span>
        {:else if seat.id === game.room?.actingHostSeatId}
          <span class="ml-auto rounded bg-ember-500/10 px-1.5 py-0.5 text-[10px] text-ember-400/70">代理房主</span>
        {/if}
      </div>

      <!-- 资源条 -->
      {#each Object.entries(seat.sheet.resources) as [key, value] (key)}
        {#if typeof value === 'object' && value !== null && 'cur' in value && 'max' in value}
          <div class="mb-1.5 flex items-center gap-2 text-xs">
            <span class="w-8 shrink-0 text-slate-400">{barLabel[key] ?? key.toUpperCase()}</span>
            <div class="relative h-4 flex-1 overflow-hidden rounded bg-ink-800">
              <div
                class="h-full {barColor[key] ?? 'bg-slate-500'} transition-all"
                style="width: {value.max > 0 ? Math.max(0, Math.min(100, (value.cur / value.max) * 100)) : 0}%"
              ></div>
              <span class="absolute inset-0 flex items-center justify-center text-[10px] font-medium text-white/90">
                {value.cur} / {value.max}
              </span>
            </div>
            {#if editable}
              <button class="rounded bg-ink-700 px-1.5 text-slate-300 hover:bg-ink-600" onclick={() => bump(seat, key, -1)}>−</button>
              <button class="rounded bg-ink-700 px-1.5 text-slate-300 hover:bg-ink-600" onclick={() => bump(seat, key, 1)}>＋</button>
            {/if}
          </div>
        {:else if typeof value === 'number'}
          <div class="mb-1.5 flex items-center gap-2 text-xs">
            <span class="w-8 shrink-0 text-slate-400">{key === 'ac' ? 'AC' : key === 'speed' ? '速度' : key.toUpperCase()}</span>
            <span class="text-slate-200">{value}</span>
          </div>
        {/if}
      {/each}

      <!-- 状态标记 -->
      <div class="mt-2 flex flex-wrap items-center gap-1">
        {#each seat.sheet.status as s (s)}
          <button
            class="rounded-full bg-amber-900/40 px-2 py-0.5 text-[10px] text-amber-300 {editable ? 'hover:bg-red-900/50 hover:line-through' : 'cursor-default'}"
            title={editable ? '点击移除' : ''}
            onclick={() => removeStatus(seat, s)}>{s}</button
          >
        {/each}
        {#if editable}
          {#if statusTarget === seat.id}
            <input
              class="input-dark !w-24 !px-1.5 !py-0.5 !text-[10px]"
              placeholder="状态名"
              bind:value={newStatus}
              onkeydown={(e) => e.key === 'Enter' && addStatus(seat)}
              onblur={() => { if (!newStatus.trim()) statusTarget = ''; }}
            />
          {:else}
            <button class="rounded-full bg-ink-700 px-2 py-0.5 text-[10px] text-slate-400 hover:bg-ink-600" onclick={() => (statusTarget = seat.id)}>+ 状态</button>
          {/if}
        {/if}
      </div>
    </div>
  {/each}
</div>
