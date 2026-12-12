<script setup lang="ts">
// A ruled surface in local coordinates, drawn entirely offline.
const lines = Array.from({ length: 36 }, (_, i) => {
  const t = i / 35;
  return [
    'M -20', 93 - 46 * t,
    'C 126', 102 - 88 * t, '162', 8 + 123 * t, '282', 65 + 33 * t,
    'S 418', -56 + 192 * t, '527', 48 + 41 * t,
    'S 697', 119 - 118 * t, '790', 38 - 34 * t,
  ].join(' ');
});
</script>

<template>
  <svg class="contour" aria-hidden="true" viewBox="0 0 760 130" preserveAspectRatio="none" fill="none" stroke="currentColor">
    <g opacity=".25" stroke-dasharray="2 5">
      <path d="M168 0V130 M458 0V130 M636 0V130 M0 28H760 M0 93H760" />
    </g>
    <path v-for="(d, i) in lines" :key="i" :d="d" :opacity="i % 7 ? .34 : .74"
      vector-effect="non-scaling-stroke" :stroke-width="i % 7 ? .65 : 1.05" />
    <path d="M163 28h10m-5 -5v10 M631 93h10m-5 -5v10 M453 28h10m-5 -5v10" stroke-width="1.3" />
  </svg>
</template>
