<script lang="ts">
  import Konva from 'konva';
  import { onMount } from 'svelte';
  import { game } from '../lib/client.svelte';

  const CELL = 34;

  let containerEl: HTMLDivElement;
  let stage: Konva.Stage | null = null;
  let gridLayer: Konva.Layer | null = null;
  let tokenLayer: Konva.Layer | null = null;
  let dragging = false;

  let selectedTokenId = $state('');
  let newLabel = $state('');
  let newColor = $state('#e05555');
  let sceneName = $state('');

  let scene = $derived(game.room?.map.scenes.find((s) => s.id === game.room?.map.activeSceneId) ?? null);

  onMount(() => {
    stage = new Konva.Stage({ container: containerEl, width: 10, height: 10 });
    gridLayer = new Konva.Layer({ listening: false });
    tokenLayer = new Konva.Layer();
    stage.add(gridLayer);
    stage.add(tokenLayer);
    stage.on('click tap', (e) => {
      if (e.target === stage) selectedTokenId = '';
    });
    return () => {
      stage?.destroy();
      stage = null;
    };
  });

  // 场景/Token 变化时重建画布（拖拽中跳过，避免打断）
  $effect(() => {
    const s = scene;
    const sel = selectedTokenId;
    if (!s || !stage || !gridLayer || !tokenLayer || dragging) return;
    void s.tokens.map((t) => `${t.id}${t.x}${t.y}${t.label}${t.color}`).join();

    stage.width(s.cols * CELL + 1);
    stage.height(s.rows * CELL + 1);

    gridLayer.destroyChildren();
    gridLayer.add(new Konva.Rect({ x: 0, y: 0, width: s.cols * CELL, height: s.rows * CELL, fill: '#131020' }));
    for (let x = 0; x <= s.cols; x++) {
      gridLayer.add(new Konva.Line({ points: [x * CELL + 0.5, 0, x * CELL + 0.5, s.rows * CELL], stroke: '#2c2545', strokeWidth: 1 }));
    }
    for (let y = 0; y <= s.rows; y++) {
      gridLayer.add(new Konva.Line({ points: [0, y * CELL + 0.5, s.cols * CELL, y * CELL + 0.5], stroke: '#2c2545', strokeWidth: 1 }));
    }

    tokenLayer.destroyChildren();
    for (const token of s.tokens) {
      const group = new Konva.Group({
        x: token.x * CELL + CELL / 2,
        y: token.y * CELL + CELL / 2,
        draggable: true,
        id: token.id,
      });
      group.add(
        new Konva.Circle({
          radius: CELL / 2 - 3,
          fill: token.color,
          stroke: token.id === sel ? '#fbbf24' : '#0c0a12',
          strokeWidth: token.id === sel ? 3 : 1.5,
          shadowColor: 'black',
          shadowBlur: 4,
          shadowOpacity: 0.5,
        }),
      );
      group.add(
        new Konva.Text({
          text: token.label.slice(0, 2),
          fontSize: 12,
          fontStyle: 'bold',
          fill: '#ffffff',
          width: CELL,
          align: 'center',
          offsetX: CELL / 2,
          offsetY: 6,
          listening: false,
        }),
      );
      group.on('dragstart', () => {
        dragging = true;
        selectedTokenId = token.id;
      });
      group.on('dragend', () => {
        dragging = false;
        const gx = Math.max(0, Math.min(s.cols - 1, Math.round((group.x() - CELL / 2) / CELL)));
        const gy = Math.max(0, Math.min(s.rows - 1, Math.round((group.y() - CELL / 2) / CELL)));
        group.position({ x: gx * CELL + CELL / 2, y: gy * CELL + CELL / 2 });
        game.send({ t: 'map_token_move', sceneId: s.id, tokenId: token.id, x: gx, y: gy });
      });
      group.on('click tap', () => {
        selectedTokenId = token.id;
      });
      tokenLayer.add(group);
    }
  });

  function addToken(): void {
    if (!scene) return;
    const label = newLabel.trim() || '?';
    game.send({
      t: 'map_token_add',
      sceneId: scene.id,
      label,
      color: newColor,
      x: Math.floor(Math.random() * Math.min(6, scene.cols)),
      y: Math.floor(Math.random() * Math.min(6, scene.rows)),
    });
    newLabel = '';
  }

  function addScene(): void {
    const name = sceneName.trim() || `场景 ${(game.room?.map.scenes.length ?? 0) + 1}`;
    game.send({ t: 'map_scene_add', name, cols: 24, rows: 16 });
    sceneName = '';
  }

  function removeSelected(): void {
    if (!scene || !selectedTokenId) return;
    game.send({ t: 'map_token_remove', sceneId: scene.id, tokenId: selectedTokenId });
    selectedTokenId = '';
  }
</script>

<div class="flex h-full flex-col gap-2 p-3">
  <!-- 场景切换 -->
  <div class="flex flex-wrap items-center gap-1">
    {#each game.room?.map.scenes ?? [] as s (s.id)}
      <button
        class="rounded px-2 py-1 text-xs {s.id === game.room?.map.activeSceneId ? 'bg-arcane-600 text-white' : 'bg-ink-800 text-slate-400'} {game.isHost ? '' : 'pointer-events-none'}"
        onclick={() => game.isHost && game.send({ t: 'map_scene_switch', sceneId: s.id })}
      >
        {s.name}
      </button>
    {/each}
    {#if game.isHost && (game.room?.map.scenes.length ?? 0) > 1 && scene}
      <button class="rounded bg-red-900/40 px-2 py-1 text-xs text-red-300" onclick={() => scene && game.send({ t: 'map_scene_remove', sceneId: scene.id })}>删除当前</button>
    {/if}
  </div>

  {#if game.isHost}
    <div class="flex flex-wrap items-center gap-1">
      <input class="input-dark !w-28 !text-xs" placeholder="新场景名" bind:value={sceneName} />
      <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={addScene}>+ 场景</button>
      <span class="mx-1 text-ink-600">|</span>
      <input class="input-dark !w-20 !text-xs" placeholder="Token 名" bind:value={newLabel} />
      <input type="color" class="h-7 w-8 cursor-pointer rounded border border-ink-600 bg-ink-800" bind:value={newColor} />
      <button class="btn btn-ghost !px-2 !py-1 !text-xs" onclick={addToken}>+ Token</button>
      {#if selectedTokenId}
        <button class="btn btn-danger !px-2 !py-1 !text-xs" onclick={removeSelected}>移除选中</button>
      {/if}
    </div>
  {/if}

  <p class="text-[10px] text-slate-600">拖拽 Token 移动（自动吸附网格，所有人实时同步）{game.isHost ? '' : ' · 场景与 Token 由房主管理'}</p>

  <div class="min-h-0 flex-1 overflow-auto rounded-lg border border-ink-700">
    <div bind:this={containerEl}></div>
  </div>
</div>
