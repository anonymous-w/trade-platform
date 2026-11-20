import { computed, onBeforeUnmount, ref } from 'vue';

export type ListView = 'card' | 'table';
const PHONE = '(max-width:640px)';

/**
 * Phones show business lists as cards by default; the viewer can switch to the table and the choice is
 * remembered on that device only. Wider screens always use the table.
 */
export function useListView(list: string) {
  const key = 'trade.listView.' + list;
  const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE) : null;
  const phone = ref(!!media?.matches);
  const change = (event: MediaQueryListEvent) => {
    phone.value = event.matches;
  };
  media?.addEventListener('change', change);
  onBeforeUnmount(() => media?.removeEventListener('change', change));
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(key);
  } catch {
    stored = null;
  }
  const preferred = ref<ListView>(stored === 'table' ? 'table' : 'card');
  const view = computed<ListView>(() => (phone.value ? preferred.value : 'table'));
  function setView(value: ListView) {
    preferred.value = value;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage may be unavailable (private mode); the choice then lasts for this page only.
    }
  }
  return { phone, view, preferred, setView };
}
