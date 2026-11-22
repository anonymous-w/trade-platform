import type { Router } from 'vue-router';

// After a deployment, a tab opened earlier still asks for the previous build's page files, which are gone.
// Load the target page again from the server instead; at most once a minute so a real outage cannot loop.
const STALE_CHUNK = /dynamically imported module|Importing a module script failed|Unable to preload CSS/i;
const KEY = 'trade.staleChunkReloadAt';

export function installStaleChunkReload(router: Router) {
  router.onError((error, to) => {
    if (!STALE_CHUNK.test(String((error as Error)?.message ?? error))) return;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(KEY)) || 0;
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      // Without storage there is no loop guard; still reload once for this navigation.
    }
    window.location.assign(to.fullPath);
  });
}
