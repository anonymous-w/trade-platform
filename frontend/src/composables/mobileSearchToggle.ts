import { onBeforeUnmount, ref } from 'vue';

const MOBILE_QUERY = '(max-width:640px)';

/** On phones the search card starts folded so results are visible first; on wider screens it is always open. */
export function useMobileSearchToggle() {
  const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(MOBILE_QUERY) : null;
  const mobile = ref(!!media?.matches),
    open = ref(!media?.matches);
  const change = (event: MediaQueryListEvent) => {
    mobile.value = event.matches;
    open.value = !event.matches;
  };
  media?.addEventListener('change', change);
  onBeforeUnmount(() => media?.removeEventListener('change', change));
  return {
    mobile,
    open,
    toggle: () => {
      open.value = !open.value;
    },
    /** After a phone search, fold the conditions so the result list moves into view. */
    afterSearch: () => {
      if (mobile.value) open.value = false;
    }
  };
}
