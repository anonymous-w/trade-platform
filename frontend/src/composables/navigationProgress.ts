import { ref } from 'vue';
import type { Router } from 'vue-router';

export const navigationPending = ref(false);
export const navigationVisible = ref(false);

// Show a quiet activity indicator only when navigation actually takes time.
export function installNavigationProgress(router: Router) {
  let target = '',
    showTimer: ReturnType<typeof setTimeout> | undefined,
    hideTimer: ReturnType<typeof setTimeout> | undefined,
    shownAt = 0;
  function finish() {
    clearTimeout(showTimer);
    navigationPending.value = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(
      () => {
        navigationVisible.value = false;
      },
      Math.max(0, 180 - (performance.now() - shownAt))
    );
  }
  router.beforeEach(to => {
    target = to.fullPath;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    navigationPending.value = true;
    showTimer = setTimeout(() => {
      shownAt = performance.now();
      navigationVisible.value = true;
    }, 160);
  });
  router.afterEach(to => {
    if (to.fullPath === target) finish();
  });
  router.onError(finish);
}
