<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue';
import { ChevronLeft, ChevronRight, NotebookPen } from 'lucide-vue-next';
import type { Journal, ReviewEntry, Snapshot } from '../shared/model';
import { addDays, localDay, onDay } from '../shared/dates';
import { lessonsOn, type Timetable } from '../shared/timetable';
import { bodyLimit } from '../shared/notes';
import { eventLabel } from './presentation';
import { useDraft } from './useDraft';

const MarkdownPreview = defineAsyncComponent(() => import('./MarkdownPreview.vue'));
const props = defineProps<{ session:string; today:string; data:Snapshot; schedule:Timetable }>();
const entry = ref<Journal>();
const day = computed(() => entry.value?.day ?? props.today);
const period = ref(7);
const start = computed(() => addDays(day.value,1-period.value));
const reviews = ref<ReviewEntry[]>([]);
const preview = ref(false), working = ref(false);
const confirm = ref<HTMLDialogElement>();
let sequence = 0;
const { status,error,dirty,edited,flush,failed,discard } = useDraft(props.session, async () => {
  const current = entry.value!;
  const response = await window.workspace.request('saveJournal',{ ...current },props.session);
  if (!response.ok) throw new Error(response.message);
  current.revision = response.value.revision;
}, refresh);

async function refresh() {
  const seq = ++sequence;
  const response = await window.workspace.request('review',{ from:start.value, to:day.value },props.session);
  if (seq !== sequence) return;
  if (!response.ok) throw new Error(response.message);
  reviews.value = response.value;
}

async function select(date: string) {
  if (working.value || !date) return;
  working.value = true;
  try {
    if (!await flush()) return;
    const response = await window.workspace.request('journal',date,props.session);
    if (!response.ok) throw new Error(response.message);
    entry.value = response.value;
    error.value = '';
    status.value = response.value.revision ? '已保存' : '自动保存到本地';
    reviews.value = [];
    await refresh();
  } catch (cause) { failed(cause); }
  finally { working.value = false; }
}

function setDay(e: Event) {
  const input = e.target as HTMLInputElement;
  const value = input.value;
  input.value = day.value;
  void select(value);
}
async function reload() {
  confirm.value?.close();
  if (await discard()) await select(day.value);
}

const tasks = computed(() => props.data.tasks.filter(task => task.status !== 'cancelled').map(task => ({
  id:task.id, name:task.title, plan:task.planDate, due:task.dueDate,
  done:task.completedAt === null ? null : localDay(new Date(task.completedAt)),
})));
const items = computed(() => {
  const d = day.value;
  return [
    ...lessonsOn(props.schedule,d).map(c=>({ label:c.start, name:c.title })),
    ...props.data.events.filter(e=>onDay(e,d)).map(e=>({ label:eventLabel(e,d), name:e.title })),
    ...tasks.value.filter(t=>[t.plan,t.done,t.due].includes(d)).map(t=>({
      label:[t.plan===d && '计划',t.due===d && '截止',t.done===d && '完成'].filter(Boolean).join(' · '), name:t.name,
    })),
  ];
});
function count(key: 'plan' | 'due' | 'done') {
  return tasks.value.filter(t=>t[key] && t[key]! >= start.value && t[key]! <= day.value).length;
}

onMounted(()=>void select(props.today));
defineExpose({ flush, canLeave:()=>!working.value && !confirm.value?.open });
</script>

<template>
  <section class="journal">
    <div v-if="error" class="alert" role="alert">
      {{ error }}
      <button class="button small quiet" @click="dirty ? flush() : select(day)">重试保存</button>
      <button v-if="dirty" class="button small quiet" @click="confirm?.showModal()">放弃修改</button>
    </div>
    <div class="panel writing">
      <div class="panel-head study-row">
        <div class="study-row">
          <button class="icon-button" aria-label="前一天" :disabled="working" @click="select(addDays(day,-1))"><ChevronLeft :size="16"/></button>
          <input type="date" :value="day" aria-label="心得日期" :disabled="working" @change="setDay">
          <button class="icon-button" aria-label="后一天" :disabled="working" @click="select(addDays(day,1))"><ChevronRight :size="16"/></button>
        </div>
        <button class="button quiet small" @click="select(today)" :disabled="working">回到今天</button>
      </div>
      <template v-if="entry">
        <MarkdownPreview v-if="preview" :source="entry.body" />
        <textarea v-else aria-label="心得正文" v-model="entry.body" :maxlength="bodyLimit" :readonly="working" spellcheck="false"
          placeholder="今天做了什么？有哪些想法值得记下来？" @input="edited"></textarea>
        <footer class="study-row">
          <NotebookPen :size="16"/><span>{{ status }}</span>
          <button class="button small quiet" @click="preview=!preview">{{ preview?'编辑':'预览' }}</button>
          <button class="button small secondary" title="保存心得 Ctrl+S" @click="flush">保存</button>
        </footer>
      </template>
    </div>
    <aside>
      <section class="panel">
        <div class="panel-head"><h2>当日事项</h2><span class="tag">{{ items.length }}</span></div>
        <div class="entries">
          <p v-for="(item,i) in items" :key="i"><small>{{ item.label }}</small>{{ item.name }}</p>
          <p v-if="!items.length" class="study-hint">这一天没有记录事项。</p>
        </div>
      </section>
      <section class="panel review">
        <div class="panel-head"><h2>周期回顾</h2>
          <select aria-label="回顾周期" v-model.number="period" @change="refresh().catch(failed)">
            <option v-for="n in [7,30,90]" :key="n" :value="n">近 {{ n }} 天</option>
          </select>
        </div>
        <p class="study-hint">{{ start }} 至 {{ day }}<br>计划 {{ count('plan') }} · 截止 {{ count('due') }} · 完成 {{ count('done') }}<br>按现有记录计算，不含已取消的待办。</p>
        <div class="entries">
          <button v-for="r in reviews" :key="r.day" @click="select(r.day)" :disabled="working">
            <small>{{ r.day }}</small><span>{{ r.excerpt }}</span>
          </button>
          <p v-if="!reviews.length" class="study-hint">这段时间还没有心得。</p>
        </div>
      </section>
    </aside>
    <dialog ref="confirm" class="editor">
      <div class="editor-body">放弃未保存的心得并重新读取这一天的内容？</div>
      <div class="editor-footer"><button class="button quiet" @click="confirm?.close()">取消</button>
        <button class="button danger-text" @click="reload">确认放弃</button></div>
    </dialog>
  </section>
</template>

<style scoped>
.journal { display:grid; grid-template-columns:minmax(0,1fr) clamp(268px,26vw,372px); gap:16px; }
.alert { grid-column:1/-1; }
.writing, aside { height:max(410px,calc(100vh - 212px)); display:flex; flex-direction:column; min-width:0; }
aside { gap:14px; }
aside .panel { display:flex; flex-direction:column; min-height:0; }
aside .panel:first-child { max-height:40%; }
.panel-head { flex:none; gap:4px; padding:12px 15px; }
.writing textarea,.writing :deep(article) { flex:1; min-height:0; padding:20px 24px; resize:none; background:transparent; border:none; font-size:15px; line-height:1.95; }
textarea:focus { outline-offset:-2px; }
footer { padding:12px 18px; border-top:1px solid var(--border); color:var(--muted); font-size:12px; }
footer span { margin-right:auto; }
.entries { overflow:auto; }
.entries p,.entries button,.review > p { display:block; margin:0; padding:10px 16px; width:100%; border:0; background:none; text-align:left; overflow-wrap:anywhere; }
.entries button { border-top:1px solid var(--border); }
.entries button:hover { background:var(--hover); }
.entries small { color:var(--accent); font-variant-numeric:tabular-nums; margin-right:10px; }
.entries span { display:block; margin-top:6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
</style>
