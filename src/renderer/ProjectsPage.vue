<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { FolderKanban, Link2Off, Plus, Pencil, Trash2 } from 'lucide-vue-next';
import type { Destination, Project, ProjectLink, Requests, Snapshot } from '../shared/model';
import type { NoteSummary } from '../shared/notes';
import { formatTime } from '../shared/dates';
import { statusLabels } from './presentation';
import PagedRows from './PagedRows.vue';

const props = defineProps<{session:string; data:Snapshot}>();
const emit = defineEmits<{open:[dest:Destination]}>();
const list = shallowRef<Project[]>([]);
const notes = shallowRef<NoteSummary[]>([]);
const selected = ref<number>();
const current = computed(()=>list.value.find(p=>p.id===selected.value) ?? list.value[0]);
const error = ref(''), busy = ref(false);
const modal = ref<HTMLDialogElement>();
const action = ref<'新建项目'|'编辑项目'|'删除项目'|'关联'>('新建项目');
const title = ref(''), details = ref(''), query = ref('');
type Kind = ProjectLink['kind'];
const kind = ref<Kind>('task');
const groups = [
  {kind:'task',label:'待办',key:'tasks'}, {kind:'note',label:'笔记',key:'notes'}, {kind:'event',label:'日程',key:'events'},
] as const;
const group = computed(()=>groups.find(g=>g.kind===kind.value)!);
const sources = computed(()=>({
  tasks:props.data.tasks.map(t=>({id:t.id,title:t.title,info:statusLabels[t.status]+' '+(t.dueDate??'')})),
  notes:notes.value.map(n=>({id:n.id,title:n.title,info:formatTime(n.updatedAt)})),
  events:props.data.events.map(e=>({id:e.id,title:e.title,info:e.allDay?e.startDate:formatTime(e.startsAt)})),
}));
const linked = computed(()=>groups.map(g=>{
  const ids = new Set(current.value?.[g.key]);
  return {...g,items:sources.value[g.key].filter(item=>ids.has(item.id))};
}));
const choices = computed(()=>{
  const key = group.value.key;
  const used = new Set(key==='tasks'?list.value.flatMap(p=>p.tasks):current.value?.[key]);
  return sources.value[key].filter(item=>!used.has(item.id) && item.title.toLowerCase().includes(query.value.trim().toLowerCase()));
});

async function request<K extends keyof Requests>(key:K,input:Requests[K]['input']) {
  const response = await window.workspace.request(key,input,props.session);
  if (!response.ok) throw new Error(response.message);
  return response.value;
}
async function refresh() {
  list.value = await request('projects',undefined);
  notes.value = (await request('notes',{folderId:'all',query:''})).items;
}
async function act(fn?:()=>Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (fn) await fn();
    await refresh();
    if (fn) modal.value?.close();
  } catch (cause) { error.value = (cause as Error).message; }
  finally { busy.value = false; }
}
function edit(label:typeof action.value,type:Kind='task') {
  error.value = query.value = '';
  action.value = label;
  kind.value = type;
  title.value = label==='新建项目'?'':current.value!.title;
  details.value = label==='新建项目'?'':current.value!.details;
  void nextTick(()=>modal.value?.showModal());
}
function save() {
  void act(async()=>{
    if (action.value==='删除项目') await request('removeProject',current.value!.id);
    else selected.value = await request('saveProject',{id:action.value==='新建项目'?null:current.value!.id,
      title:title.value,details:details.value});
  });
}
function link(type:Kind,id:number,attach:boolean) {
  void act(()=>request('projectLink',{project:current.value!.id,kind:type,id,attach}));
}
onMounted(()=>void act());
watch(()=>props.data,()=>{ if (!modal.value?.open) void act(); });
defineExpose({create:()=>edit('新建项目')});
</script>
<template>
  <div class="projects">
    <p v-if="error && !modal?.open" class="alert" role="alert">{{ error }}</p>
    <aside class="panel">
      <div class="panel-head"><h2>全部项目</h2><span class="tag">{{list.length}}</span></div>
      <button v-for="p in list" :key="p.id" class="project-row" :aria-pressed="p===current" @click="selected=p.id">
        <strong>{{ p.title }}</strong>
        <progress :value="p.progress.done" :max="p.progress.total||1" :aria-label="p.title+'进度'"/>
        <small>已完成 {{ p.progress.done }} 项，共 {{ p.progress.total }} 项</small>
      </button>
      <div class="add"><button class="button primary" title="新建项目 Ctrl+N" @click="edit('新建项目')"><Plus :size="16"/>新建项目</button></div>
    </aside>
    <section v-if="current" class="panel" :key="current.id">
      <div class="panel-head">
        <h2>{{current.title}}</h2>
        <div class="study-row">
          <button class="icon-button" aria-label="编辑项目" title="编辑项目" @click="edit('编辑项目')"><Pencil :size="16"/></button>
          <button class="icon-button" aria-label="删除项目" title="删除项目" @click="edit('删除项目')"><Trash2 :size="16"/></button>
        </div>
      </div>
      <div class="summary">
        <p v-if="current.details">{{ current.details }}</p>
        <div class="study-row"><strong>{{current.progress.done}} / {{current.progress.total}}</strong>
          <progress :value="current.progress.done" :max="current.progress.total||1" aria-label="待办完成进度"/>
          <span class="study-hint">已取消的待办不计入进度</span>
        </div>
      </div>
      <section v-for="g in linked" :key="g.key" class="related">
        <div class="study-row">
          <h3>{{ g.label }} <span class="tag">{{ g.items.length }}</span></h3>
          <button class="text-button" @click="edit('关联',g.kind)"><Plus :size="14"/>关联{{ g.label }}</button>
        </div>
        <PagedRows :rows="g.items" :size="8" v-slot="{items}">
          <div class="entry" v-for="item in items" :key="item.id">
            <button class="link" @click="emit('open',{kind:g.kind,id:item.id})">{{ item.title }}<small>{{ item.info }}</small></button>
            <button class="icon-button" title="解除关联" :disabled="busy" :aria-label="'解除关联 '+item.title" @click="link(g.kind,item.id,false)">
              <Link2Off :size="15"/>
            </button>
          </div>
        </PagedRows>
      </section>
    </section>
    <section v-else class="panel empty"><FolderKanban :size="32"/><h2>为一件事建个项目</h2><p>把相关待办、笔记和日程放在一起。</p></section>
    <dialog ref="modal" class="editor" :aria-label="action">
      <form class="editor-form" @submit.prevent="action!=='关联' && save()">
        <header class="editor-head"><h2>{{action}}{{action==='关联'?group.label:''}}</h2></header>
        <div class="editor-body">
          <p v-if="error" class="inline-error" role="alert">{{error}}</p>
          <template v-if="action==='关联'">
            <input aria-label="查找资料" autofocus placeholder="按标题查找" v-model="query">
            <p v-if="kind==='task'" class="study-hint">只列出尚未归属项目的待办。</p>
            <PagedRows :rows="choices" :key="query" :size="20" v-slot="{items}">
              <button v-for="item in items" :key="item.id" type="button" class="link" :disabled="busy"
                :aria-label="'添加 '+item.title" @click="link(kind,item.id,true)">{{ item.title }}<small>{{item.info}}</small></button>
            </PagedRows>
            <p v-if="!choices.length" class="study-hint">没有可关联的{{ group.label }}。</p>
          </template>
          <p v-else-if="action==='删除项目'">删除「{{title}}」？关联的待办、笔记和日程都会保留。</p>
          <template v-else>
            <label class="field">项目名称<input required autofocus maxlength="120" v-model="title"></label>
            <label class="field">项目说明<textarea rows="4" maxlength="4000" v-model="details"></textarea></label>
          </template>
        </div>
        <footer class="editor-footer">
          <button type="button" class="button quiet" :disabled="busy" @click="modal?.close()">取消</button>
          <button v-if="action!=='关联'" class="button primary" :disabled="busy">{{action==='删除项目'?'确认删除':'保存项目'}}</button>
        </footer>
      </form>
    </dialog>
  </div>
</template>
<style scoped>
.projects { display:grid; grid-template-columns:clamp(218px,22vw,306px) minmax(0,1fr); gap:18px; align-items:start; overflow-wrap:anywhere; }
.alert { grid-column:1/-1; }
.project-row,.link { display:flex; width:100%; padding:12px 16px; border:0; background:transparent; text-align:left; gap:10px; }
.project-row { flex-direction:column; }
.project-row[aria-pressed=true] { box-shadow:inset 3px 0 var(--line); background:var(--accent-tint); }
.link:hover,.project-row:hover { background:var(--hover); }
.add,.related,.summary { padding:15px 18px; }
.summary p { margin-bottom:16px; white-space:pre-wrap; line-height:1.7; }
.summary strong { color:var(--accent); font:600 20px Consolas,monospace; }
progress { width:100%; flex:1; min-height:7px; height:7px; accent-color:var(--line); }
.related { border-top:1px solid var(--border); }
.related .study-row,.link { justify-content:space-between; }
.entry { display:flex; align-items:center; margin-top:7px; }
.link { padding:9px 6px; min-width:0; align-items:center; }
small { color:var(--muted); font-size:12px; flex:none; }
</style>
