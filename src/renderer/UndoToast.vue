<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { Check, X } from 'lucide-vue-next';
defineProps<{ title:string }>();
const emit = defineEmits<{undo:[]; close:[]}>();
let remaining = 8000, started = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const hovered = ref(false), focused = ref(false);
function update() {
  if (hovered.value || focused.value) {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
      remaining -= performance.now()-started;
    }
  } else if (!timer) {
    started = performance.now();
    timer = setTimeout(()=>emit('close'),remaining);
  }
}
onMounted(update);
onUnmounted(()=>clearTimeout(timer));
</script>

<template>
  <div class="undo-row" role="status" @mouseenter="hovered=true; update()" @mouseleave="hovered=false; update()"
    @focusin="focused=true; update()" @focusout="focused=false; update()">
    <Check :size="16" /><span>已完成待办「{{ title }}」</span>
    <button class="button small quiet" :aria-label="'撤销 '+title" @click="emit('undo')">撤销</button>
    <button class="icon-button" aria-label="关闭完成提示" @click="emit('close')"><X :size="14"/></button>
  </div>
</template>
<style scoped>
.undo-row { display:flex; align-items:center; gap:8px; background:var(--surface); border:1px solid var(--border);
  border-left:3px solid var(--accent); padding:6px 8px 6px 16px; color:var(--accent); box-shadow:0 3px 14px #0002; animation:page-in 120ms var(--ease); }
span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; }
</style>
