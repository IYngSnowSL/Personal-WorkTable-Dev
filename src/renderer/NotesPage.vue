<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { BookOpen, Download, FolderPlus, Pencil, Plus, Search, Trash2 } from 'lucide-vue-next';
import type { Note, NoteList, NoteQuery } from '../shared/notes';
import { bodyLimit } from '../shared/notes';
import type { Requests } from '../shared/model';
import { formatTime } from '../shared/dates';
import PagedRows from './PagedRows.vue';

const MarkdownPreview = defineAsyncComponent(() => import('./MarkdownPreview.vue'));
const props = defineProps<{ session: string }>();
const session = props.session;
const list = shallowRef<NoteList>({ folders:[], items:[] });
const folderId = ref<NoteQuery['folderId']>('all');
const query = ref('');
const active = ref<Note | null>(null);
const folder = computed(() => list.value.folders.find(f => f.id === folderId.value));
const status = ref('');
const error = ref('');
const working = ref(false);
const dirty = ref(false);
const titleInput = ref<HTMLInputElement>();
const modes = ['编辑','分屏','预览'] as const;
const mode = ref<typeof modes[number]>('编辑');
const modal = ref<HTMLDialogElement>();
const action = ref<'新建目录' | '重命名目录' | '删除目录' | '删除笔记' | '放弃修改'>('新建目录');
const folderName = ref('');
const editingFolder = computed(() => action.value === '新建目录' || action.value === '重命名目录');
let saveTimer: ReturnType<typeof setTimeout>;
let searchTimer: ReturnType<typeof setTimeout>;
let searchSequence = 0;
let generation = 0;
let saving: Promise<boolean> | null = null;
let detach: (() => void) | undefined;

async function request<K extends keyof Requests>(key: K, input: Requests[K]['input']): Promise<Requests[K]['output']> {
  const result = await window.workspace.request(key, input, session);
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

function failed(cause: unknown) {
  error.value = cause instanceof Error ? cause.message : '笔记操作失败，请重试。';
}

async function refresh() {
  const sequence = ++searchSequence;
  const result = await request('notes', { folderId:folderId.value, query:query.value });
  if (sequence === searchSequence) list.value = result;
}

function search() {
  clearTimeout(searchTimer);
  ++searchSequence;
  searchTimer = setTimeout(() => void refresh().catch(failed), 160);
}

function edited() {
  if (!dirty.value) void request('noteState', 'pending').catch(failed);
  dirty.value = true;
  generation++;
  status.value = '等待保存';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), 500);
}

async function writeChanges() {
  try {
    while (dirty.value && active.value) {
      const note = active.value;
      const version = generation;
      status.value = '保存中…';
      const updated = await request('saveNote', { ...note });
      note.revision = updated.revision;
      note.updatedAt = updated.updatedAt;
      // A response may arrive while the user is typing the next change.
      if (version !== generation) continue;
      dirty.value = false;
      status.value = '已自动保存';
      error.value = '';
      await request('noteState', 'saved');
      await refresh();
    }
    return true;
  } catch (cause) {
    failed(cause);
    if (dirty.value) {
      status.value = '尚未保存';
      await request('noteState', 'failed').catch(failed);
    }
    return false;
  }
}

function flush() {
  clearTimeout(saveTimer);
  if (!saving) saving = writeChanges().finally(() => { saving = null; });
  return saving;
}

async function act(operation: () => Promise<void>) {
  if (working.value) return;
  working.value = true;
  error.value = '';
  try {
    if (await flush()) await operation();
  } catch (cause) { failed(cause); }
  finally { working.value = false; }
}

function create() {
  void act(async () => {
    query.value = '';
    active.value = await request('saveNote', { id:null, revision:null, folderId:folderId.value === 'all' ? null : folderId.value,
      title:'未命名笔记', body:'' });
    mode.value = '编辑';
    status.value = '已保存';
    await refresh();
    await nextTick();
    titleInput.value?.select();
  });
}

function selectFolder(value: NoteQuery['folderId']) {
  void act(async () => {
    folderId.value = value;
    active.value = null;
    query.value = '';
    await refresh();
  });
}

function open(id: number) {
  void act(async () => {
    active.value = await request('note', id);
    status.value = '已保存';
  });
}

function exportNote() {
  void act(async () => {
    if (active.value && await request('exportNote', active.value.id)) status.value = '已导出 Markdown';
  });
}

function confirm(label: typeof action.value) {
  action.value = label;
  folderName.value = label === '重命名目录' ? folder.value?.name ?? '' : '';
  modal.value?.showModal();
}

async function resolveDialog() {
  modal.value?.close();
  if (action.value === '放弃修改') {
    if (!active.value || saving) return;
    clearTimeout(saveTimer);
    dirty.value = false;
    await request('noteState', 'saved').catch(failed);
    active.value = null;
    error.value = '';
    await refresh().catch(failed);
    return;
  }
  void act(async () => {
    if (editingFolder.value) {
      const saved = await request('saveFolder', { id:action.value === '新建目录' ? null : folder.value!.id, name:folderName.value });
      folderId.value = saved.id;
    } else if (action.value === '删除目录' && folder.value) {
      await request('deleteFolder', folder.value.id);
      folderId.value = null;
    } else if (active.value) {
      await request('deleteNote', { id:active.value.id, revision:active.value.revision });
    }
    query.value = '';
    active.value = null;
    await refresh();
  });
}

onMounted(() => {
  void refresh().catch(failed);
  detach = window.workspace.onFlush(() => { void flush(); });
});
onUnmounted(() => { clearTimeout(saveTimer); clearTimeout(searchTimer); detach?.(); });
defineExpose({ create, flush, canLeave: () => !working.value && !modal.value?.open });
</script>

<template>
  <div class="notebook" @keydown.ctrl.s.prevent="flush">
    <div v-if="error" class="alert notebook-alert" role="alert">
      <span>{{ error }}</span>
      <template v-if="dirty">
        <button class="button small quiet" @click="flush">重试保存</button>
        <button class="button small quiet" @click="confirm('放弃修改')">放弃修改</button>
      </template>
    </div>
    <section class="panel library">
      <div class="library-tools">
        <button class="button primary" :disabled="working" @click="create"><Plus :size="17" />新建笔记</button>
        <button class="icon-button bordered" aria-label="新建目录" title="新建目录" :disabled="working" @click="confirm('新建目录')"><FolderPlus :size="17" /></button>
      </div>
      <div class="library-tools">
        <select aria-label="筛选目录" :value="folderId === null ? 'loose' : folderId" :disabled="working"
          @change="(e) => { const v = (e.target as HTMLSelectElement).value; selectFolder(v === 'all' ? 'all' : v === 'loose' ? null : Number(v)); }">
          <option value="all">全部笔记</option><option value="loose">未分类</option>
          <option v-for="f in list.folders" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
        <template v-if="folder">
          <button class="icon-button" aria-label="重命名目录" title="重命名目录" @click="confirm('重命名目录')"><Pencil :size="14" /></button>
          <button class="icon-button" aria-label="删除目录" title="删除目录" @click="confirm('删除目录')"><Trash2 :size="14" /></button>
        </template>
      </div>
      <label class="library-tools search"><Search :size="15" /><input v-model="query" type="search" aria-label="搜索笔记" placeholder="搜索标题与正文" maxlength="200" @input="search"></label>
      <div class="note-index">
        <PagedRows :rows="list.items" :key="JSON.stringify([folderId,query])" :size="25" v-slot="{ items }">
          <button v-for="note in items" :key="note.id" class="note-item" :class="{ selected: active?.id === note.id }"
            @click="open(note.id)" :disabled="working">
            <strong>{{ note.title }}</strong><small>{{ formatTime(note.updatedAt) }}</small>
          </button>
        </PagedRows>
        <p class="empty compact" v-if="!list.items.length">{{ query ? '没有匹配的笔记' : '这里还没有笔记' }}</p>
      </div>
    </section>

    <section v-if="active" class="panel paper">
      <div class="paper-head">
        <input ref="titleInput" v-model="active.title" class="paper-title" placeholder="未命名笔记" aria-label="笔记标题" maxlength="200"
          :readonly="working" @input="edited">
        <button class="icon-button" aria-label="导出 Markdown" title="导出 Markdown" @click="exportNote"><Download :size="17" /></button>
        <button class="icon-button" aria-label="删除笔记" title="删除笔记" @click="confirm('删除笔记')"><Trash2 :size="16" /></button>
      </div>
      <div class="paper-tools">
        <select v-model="active.folderId" aria-label="笔记归属目录" :disabled="working" @change="edited">
          <option :value="null">未分类</option>
          <option v-for="f in list.folders" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
        <span class="spacer"></span>
        <button v-for="label in modes" :key="label" class="button small quiet" :aria-pressed="mode === label" @click="mode = label">{{ label }}</button>
      </div>
      <div class="draft" :class="{ split: mode === '分屏' }">
        <textarea v-if="mode !== '预览'" v-model="active.body" :readonly="working" :maxlength="bodyLimit" aria-label="Markdown 正文"
          placeholder="写下想法，支持 Markdown、代码块和公式…" spellcheck="false" @input="edited"></textarea>
        <MarkdownPreview v-if="mode !== '编辑'" :source="active.body" />
      </div>
      <footer><span>{{ status }}</span><span>{{ active.body.length }} 字符 · Ctrl+S 保存</span></footer>
    </section>
    <section v-else class="panel empty"><span class="feature-icon accent"><BookOpen :size="25" /></span>
      <h2>选择一篇笔记，或新建笔记</h2><p>内容自动保存在本地工作区。</p>
    </section>
    <dialog ref="modal" class="editor" aria-labelledby="note-dialog">
      <form class="editor-form" @submit.prevent="resolveDialog">
        <header class="editor-head"><h2 id="note-dialog">{{ action }}</h2></header>
        <div class="editor-body">
          <label v-if="editingFolder" class="field">目录名称<input autofocus required maxlength="80" v-model="folderName"></label>
          <p v-else-if="action === '删除目录'">删除「{{ folder?.name }}」后，目录里的笔记将移到未分类。</p>
          <p v-else-if="action === '放弃修改'">放弃当前未保存的修改并关闭这篇笔记？</p>
          <p v-else>确定删除「{{ active?.title }}」吗？此操作无法撤销。</p>
        </div>
        <footer class="editor-footer">
          <button type="button" class="button quiet" @click="modal?.close()">取消</button>
          <button type="submit" class="button" :class="editingFolder ? 'primary' : 'danger-text'">
            {{ editingFolder ? '保存目录' : action === '放弃修改' ? '确认放弃' : '确认删除' }}
          </button>
        </footer>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.notebook { display:grid; grid-template-columns:clamp(220px,20vw,286px) minmax(0,1fr); gap:16px; align-items:stretch; }
.notebook-alert { grid-column:1/-1; }
.library, .paper { display:flex; flex-direction:column; min-width:0; height:max(410px,calc(100vh - 200px)); }
.library { padding:14px; gap:10px; }
.library-tools, .paper-head, .paper-tools, .paper > footer { display:flex; gap:6px; align-items:center; }
.library-tools .primary, .library-tools select, .library-tools input { flex:1; width:100%; }
.library-tools.search { position:relative; }
.library-tools.search svg { position:absolute; left:10px; }
.library-tools.search input { padding-left:30px; }
.note-index { overflow:auto; }
.note-item { padding:13px 10px; width:100%; display:grid; grid-template-columns:minmax(0,1fr); gap:6px; text-align:left; background:none; border:0; border-bottom:1px solid var(--border); }
.note-item strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.note-item small, .paper > footer { color:var(--muted); font-size:12px; }
.note-item:hover { background:var(--hover); }
.note-item.selected { color:var(--accent); background:var(--accent-tint); box-shadow:inset 3px 0 var(--accent); }
.paper-head { padding:14px 14px 6px; }
.paper-title { flex:1; font-weight:680; font-size:22px; background:none; border:0; padding:0 5px; }
.paper-tools { flex-wrap:wrap; padding:3px 18px 12px; border-bottom:1px solid var(--border); }
.paper-tools select { max-width:40%; height:32px; font-size:12px; }
.paper-tools [aria-pressed=true] { color:var(--accent); background:var(--accent-tint); }
.draft { flex:1; display:grid; min-height:0; grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr); }
.draft.split { grid-template-columns:repeat(2,minmax(0,1fr)); }
.draft textarea { border:0; resize:none; border-radius:0; font:14px/1.85 Consolas,"Microsoft YaHei UI",monospace; padding:18px; background:transparent; tab-size:4; }
.draft textarea:focus { outline-offset:-2px; }
.split textarea { border-right:1px solid var(--border); background:var(--background); }
.paper > footer { justify-content:space-between; padding:12px 18px; border-top:1px solid var(--border); }
.paper > footer span:first-child { color:var(--accent); }
</style>
