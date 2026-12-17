<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { Search, X } from 'lucide-vue-next';
import type { SearchHit } from '../shared/model';
const props = defineProps<{session:string; commands:string[]}>();
const emit = defineEmits<{close:[]; pick:[hit:SearchHit,term:string]; execute:[name:string]}>();
const labels = { task:'待办', note:'笔记', course:'课程', event:'日程' };
const dialog = ref<HTMLDialogElement>();
const input = ref<HTMLInputElement>();
const query = ref(''), error = ref(''), limit = ref(8), active = ref(0);
const pending = ref(false);
const hits = ref<SearchHit[]>([]);
const commandMode = computed(()=>!query.value.trim() || query.value.trim().startsWith('>'));
const options = computed(()=>props.commands.filter(name=>name.includes(query.value.trim().slice(1).trim())));
const visible = computed(()=>hits.value.filter((item,i,list)=>i-list.findIndex(h=>h.kind===item.kind)<limit.value));
let timer: ReturnType<typeof setTimeout>;
let sequence = 0;
function load(more=false) {
  const seq = ++sequence;
  clearTimeout(timer);
  if (!more) { active.value=0; limit.value=8; }
  const term = query.value.trim();
  pending.value = !commandMode.value;
  error.value = '';
  hits.value = [];
  if (commandMode.value) return;
  timer = setTimeout(async()=>{
    try {
      const result = await window.workspace.request('search',{query:term,limit:limit.value+1},props.session);
      if (seq!==sequence) return;
      if (!result.ok) throw new Error(result.message);
      hits.value = result.value;
    } catch(cause) {
      if (seq===sequence) error.value = (cause as Error).message;
    } finally { if (seq===sequence) pending.value=false; }
  },more?0:160);
}
watch(query,()=>load(),{flush:'sync'});
function pick(hit:SearchHit) {
  dialog.value?.close();
  emit('pick',hit,query.value.trim());
}
function execute(name:string) {
  dialog.value?.close();
  emit('execute',name);
}
function keyboard(event:KeyboardEvent) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
  const size = commandMode.value ? options.value.length : visible.value.length;
  if (!size) return;
  if (event.key==='Enter') {
    event.preventDefault();
    if (!event.repeat) {
      if (commandMode.value) execute(options.value[active.value]);
      else pick(visible.value[active.value]);
    }
  }
  if (event.key==='ArrowUp' || event.key==='ArrowDown') {
    event.preventDefault();
    active.value=(active.value+(event.key==='ArrowDown'?1:-1)+size)%size;
    void nextTick(()=>dialog.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}));
  }
}
function more() {
  limit.value+=8;
  load(true);
  input.value?.focus();
}
onMounted(()=>{dialog.value?.showModal(); input.value?.focus();});
onUnmounted(()=>{sequence++; clearTimeout(timer);});
</script>

<template>
  <dialog ref="dialog" class="editor finder" aria-label="搜索工作区" @close="emit('close')">
    <header class="editor-head">
      <Search :size="19"/>
      <input ref="input" autofocus aria-label="搜索关键词" v-model="query" maxlength="200" placeholder="搜索待办、笔记、课程或日程，输入 > 查找命令"
        @keydown="keyboard" :aria-activedescendant="(commandMode ? options : visible).length?'hit-'+active:undefined">
      <button class="icon-button" aria-label="关闭搜索" @click="dialog?.close()"><X :size="17"/></button>
    </header>
    <div class="results">
      <p v-if="error" class="inline-error">{{error}} <button class="text-button" @click="load()">重试</button></p>
      <p v-else-if="pending">正在查找…</p>
      <template v-else-if="commandMode">
        <h3>常用命令</h3>
        <button class="search-hit" v-for="(name,i) in options" :key="name" :id="'hit-'+i"
          :aria-selected="active===i" @click="execute(name)" @mousemove="active=i">{{name}}</button>
        <p v-if="!options.length">没有匹配的命令</p>
      </template>
      <p v-else-if="!visible.length">没有匹配的结果</p>
      <template v-for="(hit,i) in visible" :key="hit.kind+hit.id">
        <h3 v-if="visible[i-1]?.kind!==hit.kind">{{labels[hit.kind]}}</h3>
        <button class="search-hit" :id="'hit-'+i" :aria-selected="active===i" @click="pick(hit)" @mousemove="active=i">
          <strong>{{hit.title}}</strong><small>{{hit.detail}}</small>
        </button>
      </template>
      <button v-if="visible.length<hits.length" class="button small quiet" @click="more">显示更多</button>
    </div>
    <footer class="editor-footer study-hint">↑ ↓ 选择　 Enter 打开　 Esc 关闭</footer>
  </dialog>
</template>
<style scoped>
.finder[open] { width:min(670px,86vw); display:flex; flex-direction:column; animation:page-in 120ms var(--ease); }
.finder input { flex:1; border:none; background:none; font-size:16px; }
.results { overflow:auto; padding:10px 16px; }
.results p,h3,small { color:var(--muted); }
.results p,h3 { padding:10px; font-size:13px; }
.search-hit { display:grid; gap:3px; width:100%; background:transparent; text-align:left; border:0; padding:9px 10px; }
.search-hit[aria-selected=true] { background:var(--accent-tint); box-shadow:inset 3px 0 var(--line); }
.search-hit > * { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
</style>
