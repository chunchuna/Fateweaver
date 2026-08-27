<script lang="ts">
  import type { CharacterSheet } from '@fateweaver/shared';
  import { validateSheet } from '@fateweaver/shared';
  import { game } from '../lib/client.svelte';
  import CocSheetForm from './CocSheetForm.svelte';
  import DndSheetForm from './DndSheetForm.svelte';

  let selectedSeatId = $state('');
  let draft = $state<CharacterSheet | null>(null);
  let fileInput: HTMLInputElement | undefined = $state();

  let activeSeatId = $derived(selectedSeatId || game.seatId);
  let activeSeat = $derived(game.room?.seats.find((s) => s.id === activeSeatId) ?? null);
  let canEdit = $derived(activeSeatId === game.seatId || game.isHost);

  function startEdit(): void {
    if (!activeSeat) return;
    draft = JSON.parse(JSON.stringify(activeSeat.sheet)) as CharacterSheet;
  }

  function save(): void {
    if (!draft || !activeSeat) return;
    game.send({ t: 'sheet_update', seatId: activeSeat.id, sheet: JSON.parse(JSON.stringify(draft)) as CharacterSheet });
    draft = null;
    game.showToast('info', '角色卡已保存');
  }

  function exportJson(): void {
    if (!activeSeat) return;
    const blob = new Blob([JSON.stringify(activeSeat.sheet, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${activeSeat.sheet.name || 'character'}.fateweaver.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importJson(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !activeSeat || !game.room) return;
    try {
      const parsed = JSON.parse(await file.text()) as CharacterSheet;
      const err = validateSheet(parsed, game.room.ruleset);
      if (err) {
        game.showToast('error', err);
        return;
      }
      game.send({ t: 'sheet_update', seatId: activeSeat.id, sheet: parsed });
      draft = null;
      game.showToast('info', `已导入角色卡「${parsed.name}」`);
    } catch {
      game.showToast('error', 'JSON 解析失败');
    }
  }
</script>

<div class="flex flex-col gap-3 p-3">
  <!-- 座位选择 -->
  <div class="flex flex-wrap gap-1">
    {#each game.room?.seats ?? [] as seat (seat.id)}
      <button
        class="rounded-full px-2.5 py-1 text-xs {activeSeatId === seat.id ? 'bg-arcane-600 text-white' : 'bg-ink-800 text-slate-400 hover:bg-ink-700'}"
        onclick={() => {
          selectedSeatId = seat.id;
          draft = null;
        }}
      >
        {seat.sheet.name || seat.nickname}{seat.id === game.seatId ? '（我）' : ''}
      </button>
    {/each}
  </div>

  {#if activeSeat}
    <div class="flex flex-wrap items-center gap-2">
      {#if canEdit && !draft}
        <button class="btn btn-primary !px-3 !py-1 !text-xs" onclick={startEdit}>✏️ 编辑</button>
      {/if}
      {#if draft}
        <button class="btn btn-primary !px-3 !py-1 !text-xs" onclick={save}>💾 保存</button>
        <button class="btn btn-ghost !px-3 !py-1 !text-xs" onclick={() => (draft = null)}>取消</button>
      {/if}
      <button class="btn btn-ghost !px-3 !py-1 !text-xs" onclick={exportJson}>导出 JSON</button>
      {#if canEdit}
        <button class="btn btn-ghost !px-3 !py-1 !text-xs" onclick={() => fileInput?.click()}>导入 JSON</button>
        <input type="file" accept=".json,application/json" class="hidden" bind:this={fileInput} onchange={importJson} />
      {/if}
      {#if !canEdit}
        <span class="text-[10px] text-slate-600">（只读：只能编辑自己的卡，房主可编辑所有卡）</span>
      {/if}
    </div>

    {#if draft}
      {#if draft.ruleset === 'coc7e'}
        <CocSheetForm sheet={draft} readonly={false} />
      {:else}
        <DndSheetForm sheet={draft} readonly={false} />
      {/if}
    {:else if activeSeat.sheet.ruleset === 'coc7e'}
      <CocSheetForm sheet={activeSeat.sheet} readonly={true} />
    {:else}
      <DndSheetForm sheet={activeSeat.sheet} readonly={true} />
    {/if}
  {/if}
</div>
