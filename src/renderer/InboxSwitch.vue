<script setup lang="ts">
import { Lightbulb, ListTodo } from 'lucide-vue-next';

defineProps<{tasks?:number; ideas?:number}>();
const kind=defineModel<'task'|'idea'>({required:true});
</script>

<template>
  <div class="inbox-switch" role="group" aria-label="收集类型">
    <button type="button" aria-label="待办" :aria-pressed="kind==='task'" @click="kind='task'">
      <ListTodo :size="16"/>待办<small v-if="tasks!==undefined">{{tasks}}</small>
    </button>
    <button type="button" aria-label="灵感" :aria-pressed="kind==='idea'" @click="kind='idea'">
      <Lightbulb :size="16"/>灵感<small v-if="ideas!==undefined">{{ideas}}</small>
    </button>
  </div>
</template>

<style scoped>
.inbox-switch { display:flex; gap:2px; width:max-content; padding:3px; background:var(--raised); border-radius:6px; }
button { display:flex; align-items:center; gap:6px; height:31px; padding:0 12px; white-space:nowrap; font-size:13px;
  color:var(--muted); border:none; border-radius:4px; background:transparent; }
button:hover { background:var(--hover); }
button[aria-pressed="true"] { background:var(--primary); color:var(--primary-ink); font-weight:600; }
small { font-size:11px; font-variant-numeric:tabular-nums; }
</style>
