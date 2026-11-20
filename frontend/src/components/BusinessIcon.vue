<script setup lang="ts">
defineProps<{ kind: string }>();
</script>
<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <g v-if="kind === '01'">
      <path d="M4 8.5 12 4l8 4.5v8L12 21l-8-4.5z" />
      <path d="m4 8.5 8 4.5 8-4.5M12 13v8M8 6.3l8 4.5" />
      <path d="M3 3h4M3 3v4M21 21h-4M21 21v-4" />
    </g>
    <g v-else-if="kind === '02'">
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M12 17v-6m-3 3 3-3 3 3M8 18.5h8" />
    </g>
    <g v-else-if="kind === '03'">
      <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7" />
      <path d="m10 14 1-4L18.5 2.5a2.1 2.1 0 0 1 3 3L14 13zM16.5 4.5l3 3M7 17h9" />
    </g>
    <g v-else-if="kind === 'users'">
      <circle cx="9" cy="8" r="3" />
      <path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-4-5" />
    </g>
    <g v-else-if="kind === 'recycle'">
      <path d="M4 6h16M9 3h6l1 3H8l1-3ZM6 6l1 15h10l1-15M10 10v7M14 10v7" />
    </g>
    <g v-else>
      <path d="m12 3 8 3v6c0 5-8 9-8 9S4 17 4 12V6z" />
      <path d="M12 7v5l3 2M8 12h.01" />
    </g>
  </svg>
</template>
