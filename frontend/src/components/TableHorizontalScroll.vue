<script setup lang="ts">
import { nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue';
const root = ref<HTMLElement>(),
  position = ref(0),
  maximum = ref(0),
  hovered = ref(false);
let scroller: HTMLElement | null = null,
  resize: ResizeObserver | undefined,
  mutation: MutationObserver | undefined,
  frame = 0;
let motion = 0,
  direction = 0,
  started = 0,
  lastTick = 0,
  startLeft = 0,
  tapTarget: number | null = null,
  tapFrom = 0,
  tapStarted = 0;
function stop() {
  cancelAnimationFrame(motion);
  motion = 0;
  direction = 0;
  tapTarget = null;
}
function leave() {
  hovered.value = false;
  stop();
}
function tick(time: number) {
  if (!hovered.value || !root.value?.isConnected || !scroller) {
    stop();
    return;
  }
  if (direction) {
    const delta = Math.min(32, Math.max(0, time - lastTick));
    lastTick = time;
    scroller.scrollLeft += (direction * 500 * delta) / 1000;
  } else if (tapTarget !== null) {
    const progress = Math.min(1, (time - tapStarted) / 160);
    scroller.scrollLeft = tapFrom + (tapTarget - tapFrom) * (1 - Math.pow(1 - progress, 3));
    if (progress === 1) {
      stop();
      read();
      return;
    }
  } else return;
  read();
  motion = requestAnimationFrame(tick);
}
function release(event: KeyboardEvent) {
  if (!direction || event.key !== (direction > 0 ? 'ArrowRight' : 'ArrowLeft') || !scroller) return;
  const target = Math.max(0, Math.min(maximum.value, startLeft + direction * 80)),
    quick = performance.now() - started < 100;
  stop();
  if (quick && hovered.value) {
    tapFrom = scroller.scrollLeft;
    tapTarget = target;
    tapStarted = performance.now();
    motion = requestAnimationFrame(tick);
  }
}
function visibility() {
  if (document.hidden) stop();
}
function read() {
  if (scroller) {
    maximum.value = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    position.value = Math.min(maximum.value, Math.max(0, scroller.scrollLeft));
  }
}
function bind() {
  const next = root.value?.querySelector<HTMLElement>('.el-table__body-wrapper .el-scrollbar__wrap') || null;
  if (next !== scroller) {
    stop();
    scroller?.removeEventListener('scroll', read);
    resize?.disconnect();
    scroller = next;
    scroller?.addEventListener('scroll', read, { passive: true });
    if (root.value) resize?.observe(root.value);
    if (scroller) {
      resize?.observe(scroller);
      const body = scroller.querySelector('table');
      if (body) resize?.observe(body);
    }
  }
  read();
}
function schedule() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(bind);
}
function slide(event: Event) {
  stop();
  if (scroller) {
    scroller.scrollLeft = Number((event.target as HTMLInputElement).value);
    read();
  }
}
function keys(event: KeyboardEvent) {
  if (
    !hovered.value ||
    !root.value?.isConnected ||
    !scroller ||
    maximum.value < 1 ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !['ArrowLeft', 'ArrowRight'].includes(event.key)
  )
    return;
  const target = event.target as HTMLElement | null;
  if (
    target?.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="dialog"],.el-message-box,.el-select-dropdown'
    ) ||
    Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]')).some(el => el.getClientRects().length > 0)
  )
    return;
  event.preventDefault();
  if (window.matchMedia('(prefers-reduced-motion:reduce)').matches) {
    stop();
    scroller.scrollLeft += event.key === 'ArrowRight' ? 80 : -80;
    read();
    return;
  }
  if (event.repeat) return;
  stop();
  direction = event.key === 'ArrowRight' ? 1 : -1;
  started = lastTick = performance.now();
  startLeft = scroller.scrollLeft;
  motion = requestAnimationFrame(tick);
}
onMounted(() => {
  resize = new ResizeObserver(schedule);
  mutation = new MutationObserver(schedule);
  if (root.value) mutation.observe(root.value, { childList: true, subtree: true });
  bind();
  window.addEventListener('keydown', keys);
  window.addEventListener('keyup', release);
  window.addEventListener('blur', stop);
  window.addEventListener('focusin', stop);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('resize', schedule);
});
onActivated(() => {
  void nextTick(schedule);
});
onDeactivated(leave);
onBeforeUnmount(() => {
  stop();
  cancelAnimationFrame(frame);
  resize?.disconnect();
  mutation?.disconnect();
  scroller?.removeEventListener('scroll', read);
  window.removeEventListener('keydown', keys);
  window.removeEventListener('keyup', release);
  window.removeEventListener('blur', stop);
  window.removeEventListener('focusin', stop);
  document.removeEventListener('visibilitychange', visibility);
  window.removeEventListener('resize', schedule);
});
</script>
<template>
  <div
    ref="root"
    class="table-horizontal-scroll"
    @mouseenter="hovered = true"
    @mouseleave="leave"
    @pointerdown="stop"
    @wheel.passive="stop"
  >
    <slot />
    <div v-show="maximum > 1" class="table-scroll-rail">
      <input
        type="range"
        aria-label="表を左右に移動"
        min="0"
        :max="maximum"
        step="1"
        :value="position"
        @input="slide"
      />
    </div>
  </div>
</template>
<style scoped>
.table-horizontal-scroll {
  min-width: 0;
  max-width: 100%;
}
.table-scroll-rail {
  --rail-track: #e7e9ed;
  --rail-thumb: #8b9bb1;
  display: flex;
  align-items: center;
  height: 24px;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
}
.table-scroll-rail:has(input:hover),
.table-scroll-rail:focus-within {
  --rail-track: #dce2eb;
  --rail-thumb: #5d7698;
}
.table-scroll-rail:has(input:active) {
  --rail-track: #d4dce8;
  --rail-thumb: #3e5e88;
}
.table-scroll-rail input {
  appearance: none;
  -webkit-appearance: none;
  display: block;
  width: 100%;
  height: 24px;
  margin: 0;
  padding: 0;
  border: 0;
  cursor: ew-resize;
  background: transparent;
  touch-action: pan-y;
}
.table-scroll-rail input::-webkit-slider-runnable-track {
  height: 8px;
  border-radius: 4px;
  background: var(--rail-track);
}
/* Transparent borders retain a 24px grab area around the 8px visible thumb. */
.table-scroll-rail input::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  box-sizing: border-box;
  width: 48px;
  height: 24px;
  margin-top: -8px;
  border: 8px solid transparent;
  border-radius: 12px;
  background: var(--rail-thumb);
  background-clip: padding-box;
  box-shadow: none;
}
.table-scroll-rail input::-moz-range-track {
  height: 8px;
  border-radius: 4px;
  background: var(--rail-track);
}
.table-scroll-rail input::-moz-range-thumb {
  box-sizing: border-box;
  width: 48px;
  height: 24px;
  border: 8px solid transparent;
  border-radius: 12px;
  background: var(--rail-thumb);
  background-clip: padding-box;
  box-shadow: none;
}
.table-scroll-rail input:focus-visible {
  outline: 2px solid var(--app-focus);
  outline-offset: -2px;
  border-radius: 5px;
}
.table-horizontal-scroll :deep(.el-scrollbar__bar.is-horizontal) {
  display: none !important;
}
@media print {
  .table-scroll-rail {
    display: none;
  }
}
</style>
