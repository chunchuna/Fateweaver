<script lang="ts">
  import { COC_ATTRIBUTE_NAMES, DND_ABILITY_NAMES, DND_SKILLS } from '@fateweaver/shared';
  import { game } from '../lib/client.svelte';
  import { describeCheck, fmtTime, formatDice, outcomeColor } from '../lib/format';

  let formula = $state('1d100');
  let reason = $state('');
  let secret = $state(false);

  // 检定
  let checkSkill = $state('');
  let bonusDice = $state(0);
  let penaltyDice = $state(0);
  let advantage = $state<'none' | 'adv' | 'dis'>('none');
  let dc = $state<number | null>(null);
  // SAN
  let sanLoss = $state('1/1d6');

  let isCoc = $derived(game.room?.ruleset === 'coc7e');
  let quick = $derived(
    isCoc ? ['1d100', '1d10', '1d8', '1d6', '1d4', '3d6', '1d3'] : ['1d20', '2d20kh1', '2d20kl1', '1d12', '1d10', '1d8', '1d6', '1d4'],
  );

  let mySheet = $derived(game.mySeat?.sheet ?? null);

  let checkOptions = $derived.by((): string[] => {
    if (!mySheet) return [];
    if (mySheet.ruleset === 'coc7e') {
      return [...Object.keys(mySheet.skills), ...Object.keys(mySheet.attributes).map((k) => COC_ATTRIBUTE_NAMES[k] ?? k), '理智'];
    }
    return [
      ...Object.keys(DND_SKILLS),
      ...Object.keys(mySheet.abilities).map((k) => DND_ABILITY_NAMES[k] ?? k),
      ...Object.keys(mySheet.abilities).map((k) => `${DND_ABILITY_NAMES[k] ?? k}豁免`),
      ...mySheet.attacks.map((a) => a.name),
    ];
  });

  function roll(): void {
    if (!formula.trim()) return;
    game.send({ t: 'roll', formula: formula.trim(), secret, reason: reason.trim() });
    reason = '';
  }

  function doCheck(): void {
    if (!checkSkill) return;
    game.send({
      t: 'check',
      skill: checkSkill,
      bonusDice: isCoc ? bonusDice : undefined,
      penaltyDice: isCoc ? penaltyDice : undefined,
      advantage: isCoc ? undefined : advantage,
      dc: isCoc ? undefined : dc,
    });
  }

  let history = $derived(
    (game.room?.events ?? []).filter((e) => e.payload.type === 'roll' || e.payload.type === 'check').slice(-40).reverse(),
  );
</script>

<div class="flex flex-col gap-4 p-3">
  <!-- 自由掷骰 -->
  <section class="card-dark p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-200">🎲 掷骰（服务端判定）</h3>
    <div class="mb-2 flex flex-wrap gap-1">
      {#each quick as q (q)}
        <button
          class="rounded bg-ink-800 px-2 py-0.5 text-xs text-slate-300 hover:bg-ink-700 {formula === q ? 'ring-1 ring-arcane-500' : ''}"
          onclick={() => (formula = q)}>{q}</button
        >
      {/each}
    </div>
    <div class="flex gap-2">
      <input class="input-dark flex-1" placeholder="如 3d6+2、2d20kh1、1d6!" bind:value={formula} onkeydown={(e) => e.key === 'Enter' && roll()} />
      <button class="btn btn-primary" onclick={roll}>掷！</button>
    </div>
    <div class="mt-2 flex items-center gap-3">
      <input class="input-dark flex-1" placeholder="原因（可选）" bind:value={reason} />
      <label class="flex shrink-0 items-center gap-1 text-xs text-slate-400">
        <input type="checkbox" bind:checked={secret} class="accent-arcane-500" /> 暗骰
      </label>
    </div>
    <p class="mt-1.5 text-[10px] text-slate-600">支持 XdY±Z、khN/klN 取高低、! 爆炸骰；暗骰仅自己与房主可见</p>
  </section>

  <!-- 技能检定 -->
  <section class="card-dark p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-200">⚖️ 技能检定（读取我的角色卡）</h3>
    <div class="flex flex-col gap-2">
      <select class="input-dark" bind:value={checkSkill}>
        <option value="" disabled>选择技能 / 属性…</option>
        {#each checkOptions as opt (opt)}
          <option value={opt}>{opt}</option>
        {/each}
      </select>
      {#if isCoc}
        <div class="flex items-center gap-2 text-xs text-slate-400">
          <span>奖励骰</span>
          <input type="number" min="0" max="2" class="input-dark !w-14" bind:value={bonusDice} />
          <span>惩罚骰</span>
          <input type="number" min="0" max="2" class="input-dark !w-14" bind:value={penaltyDice} />
        </div>
      {:else}
        <div class="flex items-center gap-2 text-xs text-slate-400">
          <select class="input-dark !w-24" bind:value={advantage}>
            <option value="none">普通</option>
            <option value="adv">优势</option>
            <option value="dis">劣势</option>
          </select>
          <span>DC</span>
          <input type="number" class="input-dark !w-20" placeholder="可选" bind:value={dc} />
        </div>
      {/if}
      <button class="btn btn-ghost" disabled={!checkSkill} onclick={doCheck}>发起检定</button>
    </div>
  </section>

  {#if isCoc}
    <section class="card-dark p-3">
      <h3 class="mb-2 text-sm font-semibold text-slate-200">🧠 SAN 检定</h3>
      <div class="flex gap-2">
        <input class="input-dark flex-1" placeholder="损失公式，如 1/1d6" bind:value={sanLoss} />
        <button class="btn btn-ghost" onclick={() => game.send({ t: 'san_check', lossFormula: sanLoss })}>检定</button>
      </div>
      <p class="mt-1.5 text-[10px] text-slate-600">格式「成功损失/失败损失」，自动扣除 SAN</p>
    </section>
  {/if}

  <!-- 掷骰历史 -->
  <section class="card-dark p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-200">📜 掷骰历史</h3>
    <div class="flex max-h-72 flex-col gap-1 overflow-y-auto text-xs">
      {#each history as e (e.seq)}
        {@const p = e.payload}
        {#if p.type === 'roll'}
          <div class="rounded bg-ink-850 px-2 py-1">
            <span class="text-slate-600">{fmtTime(e.ts)}</span>
            <span class="text-slate-300"> {p.nickname}</span>
            {#if p.hidden}
              <span class="text-slate-500"> 暗骰 ???</span>
            {:else}
              <span class="text-slate-400"> {formatDice(p.result)}</span>
              {#if p.secret}<span class="text-amber-400"> [暗]</span>{/if}
            {/if}
          </div>
        {:else if p.type === 'check'}
          <div class="rounded bg-ink-850 px-2 py-1">
            <span class="text-slate-600">{fmtTime(e.ts)}</span>
            <span class="text-slate-300"> {p.nickname}</span>
            <span class="text-slate-400"> {describeCheck(p.result)}</span>
            <span class="{outcomeColor(p.result)}"> {p.result.kind === 'san' ? (p.result.success ? '成功' : '失败') : p.result.outcomeText}</span>
          </div>
        {/if}
      {:else}
        <p class="text-slate-600">还没有掷骰记录</p>
      {/each}
    </div>
  </section>
</div>
