<script lang="ts">
  import { game } from './lib/client.svelte';
  import Home from './components/Home.svelte';
  import Room from './components/Room.svelte';

  let hashCode = $state('');

  function parseHash(): void {
    const m = /^#\/room\/(\d{6})/.exec(location.hash);
    hashCode = m ? m[1] : '';
  }
  parseHash();

  $effect(() => {
    const onHash = () => parseHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });

  // 直接访问 #/room/XXXXXX 链接时自动加入
  $effect(() => {
    if (hashCode && !game.room && game.status === 'idle' && !game.joinError) {
      game.joinRoom(hashCode);
    }
  });
</script>

<div class="h-full">
  {#if game.room}
    <Room />
  {:else}
    <Home />
  {/if}

  {#if game.toast}
    <div
      class="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-4 py-2.5 text-sm shadow-xl backdrop-blur
        {game.toast.kind === 'error'
        ? 'border-red-800 bg-red-950/90 text-red-200'
        : 'border-ink-600 bg-ink-800/90 text-slate-200'}"
    >
      {game.toast.text}
    </div>
  {/if}
</div>
