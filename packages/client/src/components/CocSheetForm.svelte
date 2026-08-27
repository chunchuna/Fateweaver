<script lang="ts">
  import type { CocSheet } from '@fateweaver/shared';
  import { COC_ATTRIBUTE_NAMES } from '@fateweaver/shared';

  let { sheet, readonly }: { sheet: CocSheet; readonly: boolean } = $props();

  let newSkillName = $state('');
  let newSkillValue = $state(30);
  let newItemName = $state('');

  function addSkill(): void {
    const name = newSkillName.trim();
    if (!name || name in sheet.skills) return;
    sheet.skills[name] = Math.max(0, Math.min(99, Number(newSkillValue) || 0));
    newSkillName = '';
  }

  function addItem(): void {
    const name = newItemName.trim();
    if (!name) return;
    sheet.inventory.push({ name, qty: 1 });
    newItemName = '';
  }
</script>

<div class="flex flex-col gap-3 text-sm">
  <div class="grid grid-cols-2 gap-2">
    <div>
      <span class="label-dark">姓名</span>
      <input class="input-dark" bind:value={sheet.name} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">职业</span>
      <input class="input-dark" bind:value={sheet.occupation} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">年龄</span>
      <input type="number" class="input-dark" bind:value={sheet.age} disabled={readonly} />
    </div>
  </div>

  <div>
    <span class="label-dark">属性（HP/MP 上限自动派生）</span>
    <div class="grid grid-cols-3 gap-1.5">
      {#each Object.keys(sheet.attributes) as key (key)}
        <label class="flex items-center gap-1 rounded bg-ink-850 px-1.5 py-1">
          <span class="w-14 text-[10px] text-slate-400">{COC_ATTRIBUTE_NAMES[key] ?? key} {key}</span>
          <input type="number" min="0" max="99" class="input-dark !px-1 !py-0.5 !text-xs" bind:value={sheet.attributes[key]} disabled={readonly} />
        </label>
      {/each}
    </div>
  </div>

  <div class="grid grid-cols-3 gap-2">
    <div>
      <span class="label-dark">HP 当前</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.hp.cur} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">SAN 当前</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.san.cur} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">MP 当前</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.mp.cur} disabled={readonly} />
    </div>
  </div>

  <div>
    <span class="label-dark">技能（{Object.keys(sheet.skills).length} 项）</span>
    <div class="grid max-h-64 grid-cols-2 gap-1 overflow-y-auto pr-1">
      {#each Object.keys(sheet.skills) as name (name)}
        <label class="flex items-center gap-1 rounded bg-ink-850 px-1.5 py-0.5">
          <span class="flex-1 truncate text-[11px] text-slate-300" title={name}>{name}</span>
          <input type="number" min="0" max="99" class="input-dark !w-14 !px-1 !py-0.5 !text-xs" bind:value={sheet.skills[name]} disabled={readonly} />
        </label>
      {/each}
    </div>
    {#if !readonly}
      <div class="mt-1.5 flex gap-1">
        <input class="input-dark flex-1 !text-xs" placeholder="自定义技能名" bind:value={newSkillName} />
        <input type="number" class="input-dark !w-16 !text-xs" bind:value={newSkillValue} />
        <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={addSkill}>添加</button>
      </div>
    {/if}
  </div>

  <div>
    <span class="label-dark">随身物品</span>
    {#each sheet.inventory as item, i (i)}
      <div class="mb-1 flex items-center gap-1">
        <input class="input-dark flex-1 !text-xs" bind:value={item.name} disabled={readonly} />
        <input type="number" min="0" class="input-dark !w-14 !text-xs" bind:value={item.qty} disabled={readonly} />
        {#if !readonly}
          <button class="btn btn-danger !px-2 !py-0.5 !text-xs" onclick={() => sheet.inventory.splice(i, 1)}>删</button>
        {/if}
      </div>
    {/each}
    {#if !readonly}
      <div class="flex gap-1">
        <input class="input-dark flex-1 !text-xs" placeholder="物品名" bind:value={newItemName} onkeydown={(e) => e.key === 'Enter' && addItem()} />
        <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={addItem}>添加</button>
      </div>
    {/if}
  </div>

  <div>
    <span class="label-dark">背景故事（会提供给 AI 主持人）</span>
    <textarea class="input-dark min-h-20" bind:value={sheet.background} disabled={readonly}></textarea>
  </div>
</div>
