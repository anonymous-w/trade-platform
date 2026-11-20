import { onBeforeUnmount, onMounted, ref } from 'vue';

/** Keep labels and values readable when a description table has little horizontal room. */
export function useDetailColumns() {
  const screen = window.matchMedia('(max-width:640px)');
  const columns = ref(screen.matches ? 1 : 2);
  const update = () => {
    columns.value = screen.matches ? 1 : 2;
  };
  onMounted(() => screen.addEventListener('change', update));
  onBeforeUnmount(() => screen.removeEventListener('change', update));
  return columns;
}
