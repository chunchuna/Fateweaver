<script lang="ts">
  import type { DndSheet } from '@fateweaver/shared';
  import { abilityMod, DND_ABILITY_NAMES, DND_SKILLS } from '@fateweaver/shared';

  let { sheet, readonly }: { sheet: DndSheet; readonly: boolean } = $props();

  let newItemName = $state('');
  let newSlotLevel = $state(1);

  function toggleSave(key: string): void {
    if (readonly) return;
    sheet.saveProficiencies = sheet.saveProficiencies.includes(key)
      ? sheet.saveProficiencies.filter((k) => k !== key)
      : [...sheet.saveProficiencies, key];
  }

  function toggleSkill(name: string): void {
    if (readonly) return;
    sheet.skillProficiencies = sheet.skillProficiencies.includes(name)
      ? sheet.skillProficiencies.filter((k) => k !== name)
      : [...sheet.skillProficiencies, name];
  }

  function addItem(): void {
    const name = newItemName.trim();
    if (!name) return;
    sheet.inventory.push({ name, qty: 1 });
    newItemName = '';
  }

  function addSlot(): void {
    const key = `${newSlotLevel}环`;
    if (key in sheet.spellSlots) return;
    sheet.spellSlots[key] = { cur: 2, max: 2 };
  }

  function fmtMod(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }
</script>

<div class="flex flex-col gap-3 text-sm">
  <div class="grid grid-cols-2 gap-2">
    <div>
      <span class="label-dark">姓名</span>
      <input class="input-dark" bind:value={sheet.name} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">种族</span>
      <input class="input-dark" bind:value={sheet.race} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">职业</span>
      <input class="input-dark" bind:value={sheet.clazz} disabled={readonly} />
    </div>
    <div class="grid grid-cols-2 gap-2">
      <div>
        <span class="label-dark">等级</span>
        <input type="number" min="1" max="20" class="input-dark" bind:value={sheet.level} disabled={readonly} />
      </div>
      <div>
        <span class="label-dark">熟练加值</span>
        <input type="number" min="2" max="6" class="input-dark" bind:value={sheet.proficiencyBonus} disabled={readonly} />
      </div>
    </div>
  </div>

  <div>
    <span class="label-dark">属性值（括号内为调整值）</span>
    <div class="grid grid-cols-3 gap-1.5">
      {#each Object.keys(sheet.abilities) as key (key)}
        <label class="flex items-center gap-1 rounded bg-ink-850 px-1.5 py-1">
          <span class="w-16 text-[10px] text-slate-400">{DND_ABILITY_NAMES[key]} ({fmtMod(abilityMod(sheet.abilities[key] ?? 10))})</span>
          <input type="number" min="1" max="30" class="input-dark !px-1 !py-0.5 !text-xs" bind:value={sheet.abilities[key]} disabled={readonly} />
        </label>
      {/each}
    </div>
  </div>

  <div class="grid grid-cols-4 gap-2">
    <div>
      <span class="label-dark">HP 当前</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.hp.cur} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">HP 上限</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.hp.max} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">AC</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.ac} disabled={readonly} />
    </div>
    <div>
      <span class="label-dark">速度</span>
      <input type="number" class="input-dark" bind:value={sheet.resources.speed} disabled={readonly} />
    </div>
  </div>

  <div>
    <span class="label-dark">豁免熟练</span>
    <div class="flex flex-wrap gap-1">
      {#each Object.keys(sheet.abilities) as key (key)}
        <button
          class="rounded px-2 py-0.5 text-xs {sheet.saveProficiencies.includes(key) ? 'bg-ember-500/25 text-ember-400' : 'bg-ink-800 text-slate-500'}"
          onclick={() => toggleSave(key)}>{DND_ABILITY_NAMES[key]}</button
        >
      {/each}
    </div>
  </div>

  <div>
    <span class="label-dark">技能熟练</span>
    <div class="grid grid-cols-3 gap-1">
      {#each Object.keys(DND_SKILLS) as name (name)}
        <button
          class="rounded px-1.5 py-0.5 text-[11px] {sheet.skillProficiencies.includes(name) ? 'bg-ember-500/25 text-ember-400' : 'bg-ink-800 text-slate-500'}"
          onclick={() => toggleSkill(name)}>{name}</button
        >
      {/each}
    </div>
  </div>

  <div>
    <span class="label-dark">攻击手段</span>
    {#each sheet.attacks as attack, i (i)}
      <div class="mb-1 flex items-center gap-1">
        <input class="input-dark flex-1 !text-xs" placeholder="名称" bind:value={attack.name} disabled={readonly} />
        <input type="number" class="input-dark !w-14 !text-xs" title="命中加值" bind:value={attack.bonus} disabled={readonly} />
        <input class="input-dark !w-20 !text-xs" placeholder="伤害" bind:value={attack.damage} disabled={readonly} />
        {#if !readonly}
          <button class="btn btn-danger !px-2 !py-0.5 !text-xs" onclick={() => sheet.attacks.splice(i, 1)}>删</button>
        {/if}
      </div>
    {/each}
    {#if !readonly}
      <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={() => sheet.attacks.push({ name: '新攻击', bonus: 0, damage: '1d6' })}>+ 添加攻击</button>
    {/if}
  </div>

  <div>
    <span class="label-dark">法术位</span>
    {#each Object.keys(sheet.spellSlots) as key (key)}
      <div class="mb-1 flex items-center gap-2 text-xs">
        <span class="w-10 text-slate-400">{key}</span>
        <input type="number" min="0" class="input-dark !w-14 !text-xs" bind:value={sheet.spellSlots[key].cur} disabled={readonly} />
        <span class="text-slate-500">/</span>
        <input type="number" min="0" class="input-dark !w-14 !text-xs" bind:value={sheet.spellSlots[key].max} disabled={readonly} />
        {#if !readonly}
          <button class="btn btn-danger !px-2 !py-0.5 !text-xs" onclick={() => delete sheet.spellSlots[key]}>删</button>
        {/if}
      </div>
    {/each}
    {#if !readonly}
      <div class="flex items-center gap-1">
        <input type="number" min="1" max="9" class="input-dark !w-14 !text-xs" bind:value={newSlotLevel} />
        <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={addSlot}>+ 添加环位</button>
      </div>
    {/if}
  </div>

  <div>
    <span class="label-dark">物品栏</span>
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
