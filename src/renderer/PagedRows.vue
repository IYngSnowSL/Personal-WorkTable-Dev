<script setup lang="ts" generic="T">
import { computed, watch } from 'vue';
import { pageSlice } from '../shared/pages';

const props = defineProps<{ rows: T[]; size?: number }>();
const page = defineModel<number>('page', {default:1});
const chunk = computed(() => pageSlice(props.rows, page.value, props.size));
watch(() => chunk.value.page, (current) => { page.value = current; });
</script>

<template>
  <div v-if="chunk.pages > 1" class="pager">
    <span>共 {{ rows.length }} 项</span>
    <button class="button quiet small" :disabled="chunk.page === 1" @click="page = chunk.page - 1">上一页</button>
    <span>{{ chunk.page }} / {{ chunk.pages }}</span>
    <button class="button quiet small" :disabled="chunk.page === chunk.pages" @click="page = chunk.page + 1">下一页</button>
  </div>
  <slot :items="chunk.items" />
</template>

<style scoped>
.pager { display:flex; align-items:center; justify-content:flex-end; gap:10px; padding:5px 0; color:var(--muted); font-size:12px; }
.pager span:first-child { margin-right:auto; }
</style>
