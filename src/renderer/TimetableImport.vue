<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ClipboardPaste, X } from 'lucide-vue-next';
import { formatWeeks, reviewCourses, subjectKey, timingIssue, weekdays, type Course, type CourseDraft, type Term, type Timetable } from '../shared/timetable';
import { parseGrid, spanRange, tsv, type RawCell, type SourceCell } from '../shared/timetablePaste';
import { clipboardRows } from './pasteTable';
import CourseFields from './CourseFields.vue';

const props = defineProps<{table:Timetable; term:Term; session:string; week:number}>();
const emit = defineEmits<{close:[]; saved:[table:Timetable,course:Course]; reload:[table:Timetable]}>();
type Item = { key:number; row:CourseDraft; skip:boolean; allowEmpty:boolean };
type Cell = Omit<SourceCell,'entries'> & {key:number; items:Item[]};
const dialog = ref<HTMLDialogElement>();
const area = ref<HTMLTextAreaElement>();
const pending = ref(false);
const error = ref('');
const raw = ref('');
const days = ref<number[]>([]);
const labels = ref<string[]>([]);
const cells = ref<Cell[]>([]);
const selected = ref(0);
const onlyIssues = ref(false);
const link = ref(false);
const confirmed = ref(false);
const stale = ref(false);
let serial = 0;
function item(row:CourseDraft):Item {
  return {key:++serial,row,skip:false,allowEmpty:false};
}
function clear() {
  cells.value=[];
  raw.value='';
  error.value='';
  link.value=onlyIssues.value=confirmed.value=false;
  void nextTick(()=>area.value?.focus());
}
function parse(rows:RawCell[][]) {
  const grid = parseGrid(rows,props.term);
  clear();
  days.value=grid.days;
  labels.value=grid.labels;
  cells.value=grid.cells.map(({entries,...source})=>({...source,key:++serial,items:entries.map(item)}));
  selected.value=cells.value[0].key;
}
function paste(event:ClipboardEvent) {
  if (!event.clipboardData) return;
  event.preventDefault();
  try { parse(clipboardRows(event.clipboardData)); }
  catch (e) { error.value=(e as Error).message; }
}
function fromText() {
  try { parse(tsv(raw.value)); }
  catch (e) { error.value=(e as Error).message; }
}
function requestPaste() {
  area.value?.focus();
  error.value='如未自动读取，请在粘贴区按 Ctrl+V。';
  void window.workspace.request('pasteTable',undefined,props.session);
}
function setDay(col:number) {
  for (const cell of cells.value) if (cell.col===col) {
    for (const entry of cell.items) entry.row.weekday=days.value[col];
  }
}
function setRow(row:number) {
  for (const cell of cells.value) if (row>=cell.row && row<cell.row+cell.rowSpan) {
    const span = spanRange(labels.value,cell.row,cell.rowSpan);
    for (const entry of cell.items) Object.assign(entry.row,{periodFrom:span.from,periodTo:span.to});
  }
}
function issues(entry:Item) {
  const c = entry.row;
  return [
    !c.title.trim() && '缺少课名', !c.weekday && '请选择星期', !c.teacher.trim() && !entry.allowEmpty && '请核对教师',
    !c.weekSpec?.trim() ? '请填写周次' : timingIssue(c,props.term),
    (c.title.length>100 || c.teacher.length>80 || c.room.length>100) && '请缩短课名、教师或地点',
  ].filter(Boolean).join(' · ');
}
const all = computed(()=>cells.value.flatMap(c=>c.items));
const review = computed(()=>{
  const usable = all.value.filter(e=>!e.skip && !issues(e));
  const checked = reviewCourses(props.table,usable.map(e=>e.row));
  return new Map(usable.map((e,i)=>[e.key,checked[i]]));
});
const status = (entry:Item)=>review.value.get(entry.key);
function skipped(e:Item) { return e.skip || !!status(e)?.duplicate; }
function needsCheck(e:Item) {
  return !skipped(e) && (!!issues(e) || (!confirmed.value && !!status(e)?.conflicts.length));
}
const problems = computed(()=>cells.value.filter(c=>c.items.some(needsCheck)));
const unresolved = computed(()=>cells.value.filter(c=>c.items.some(e=>!e.skip && !!issues(e))));
const visible = computed(()=>cells.value.filter(c=>!onlyIssues.value || problems.value.includes(c)));
const active = computed(()=>cells.value.find(c=>c.key===selected.value));
const ready = computed(()=>all.value.filter(e=>!skipped(e) && !needsCheck(e)));
const conflicts = computed(()=>all.value.some(e=>status(e)?.conflicts.length));
const matching = computed(()=>{
  const keys = all.value.filter(e=>!skipped(e) && !issues(e) && e.row.teacher.trim()).map(e=>subjectKey(e.row));
  return new Set(keys).size!==keys.length;
});
watch(review,()=>{ confirmed.value=false; });
watch(onlyIssues,on=>{ if (on && problems.value.length) jump(); });
function jump() {
  const targets = problems.value;
  const index = targets.findIndex(c=>c.key===selected.value);
  const next = targets[(index+1)%targets.length];
  if (next) {
    selected.value=next.key;
    document.getElementById('source-'+next.key)?.focus();
  }
}
function split(entry:Item) {
  active.value?.items.push(item({...entry.row,title:'',teacher:'',room:'',weekSpec:''}));
}
function close() {
  if (pending.value) return;
  clear();
  dialog.value?.close();
  emit('close');
}
async function reload() {
  const result = await window.workspace.request('timetable',undefined,props.session);
  if (!result.ok || !result.value.terms.some(t=>t.id===props.term.id)) {
    error.value='学期已不可用，请退出并重新选择学期。';
    return;
  }
  emit('reload',result.value);
  confirmed.value=stale.value=false;
  error.value='';
}
async function save() {
  if (pending.value || stale.value || !ready.value.length || problems.value.length) return;
  pending.value=true;
  error.value='';
  try {
    const result = await window.workspace.request('saveCourses',{
      stamp:props.table.stamp,scope:'import',rows:ready.value.map(e=>({...e.row})),
      linkMatching:link.value && matching.value,acceptConflicts:confirmed.value
    },props.session);
    if (!result.ok) {
      error.value=result.message;
      stale.value=result.message.includes('重新预览');
      return;
    }
    dialog.value?.close();
    emit('saved',result.value.table,result.value.saved[0]);
  } catch { error.value='导入失败，草稿已保留，请重试。'; }
  finally { pending.value=false; }
}
onMounted(()=>{dialog.value?.showModal(); area.value?.focus();});
</script>

<template>
  <dialog ref="dialog" class="editor import-dialog" :class="{preview:cells.length}" aria-labelledby="paste-title" @cancel.prevent="close">
    <div class="editor-form">
      <header class="editor-head">
        <ClipboardPaste :size="18"/><h2 id="paste-title">粘贴课表 · {{ term.name }}</h2>
        <button v-if="cells.length" class="button quiet small" :disabled="pending" @click="clear">重新粘贴</button>
        <button class="icon-button" aria-label="关闭" :disabled="pending" @click="close"><X :size="18"/></button>
      </header>
      <div v-if="!cells.length" class="editor-body">
        <p>从 Excel 或网页复制周表，在下方按 Ctrl+V。可以只复制一部分。</p>
        <textarea ref="area" v-model="raw" aria-label="粘贴区" maxlength="500000" rows="6" @paste="paste"
          placeholder="节次　 周一　 周二 …&#10;1–2　高等数学 · 陈老师 · 东楼 301 · 1–8、10–16 周"></textarea>
        <p class="study-hint">建议包含星期列名和节次行号。只在本机解析，确认前不会写入。粘贴失败时可在此输入制表符分隔的文本。</p>
        <p v-if="!term.schedules?.length" class="study-hint">尚未设置学期作息。可先设置作息，或在预览中逐项改用手动时间。</p>
        <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
      </div>
      <div v-else class="preview-body">
        <div class="summary study-row">
          <strong>新增 {{ ready.length }} 个时段</strong>
          <span>跳过 {{ all.filter(skipped).length }} 个</span>
          <button class="button secondary small" :disabled="!problems.length" @click="jump">待核对 {{ problems.length }}</button>
          <span class="study-hint">未解析 {{ unresolved.length }} 格</span>
          <label class="check-field"><input type="checkbox" v-model="onlyIssues">只看待核对</label>
        </div>
        <div class="preview-columns">
          <section class="source-pane">
            <p class="study-hint">点格子查看原文。可在表头校正星期和节次，跨列的课请逐项确认。</p>
            <div class="import-grid" :style="{gridTemplateColumns:'78px repeat('+days.length+', minmax(98px,1fr))'}">
              <span>节次</span>
              <select v-for="(_,i) in days" :key="'day'+i" v-model="days[i]" :aria-label="'第 '+(i+1)+' 列星期'" @change="setDay(i)">
                <option :value="0">待选</option>
                <option v-for="(name,d) in weekdays" :key="name" :value="d+1">{{ name }}</option>
              </select>
              <input v-for="(_,r) in labels" :key="'period'+r" v-model="labels[r]" :aria-label="'第 '+(r+1)+' 行节次'"
                placeholder="如 1–2" :style="{gridRow:r+2,gridColumn:1}" @change="setRow(r)">
              <button v-for="cell in visible" :key="cell.key" class="source-cell" :id="'source-'+cell.key"
                :style="{gridRow:(cell.row+2)+' / span '+cell.rowSpan,gridColumn:(cell.col+2)+' / span '+cell.colSpan}"
                :class="{selected:cell.key===selected, issue:cell.items.some(needsCheck), skipped:cell.items.every(skipped)}"
                :title="cell.text" @click="selected=cell.key">
                <span>{{ cell.text }}</span>
                <small>{{ cell.items.some(needsCheck)?'待核对':cell.items.every(skipped)?'已跳过':cell.items.length+' 个时段' }}</small>
              </button>
            </div>
            <p class="study-hint" v-if="onlyIssues && !visible.length">全部核对完成。</p>
          </section>
          <section v-if="active" :key="active.key" class="details study-target">
            <p class="source-copy"><strong>原格 · 第 {{ active.row+1 }} 行，第 {{ active.col+1 }} 列</strong>{{ active.text }}</p>
            <section class="candidate" v-for="(e,i) in active.items" :key="e.key">
              <div class="study-row">
                <strong>时段 {{ i+1 }}</strong>
                <span v-if="status(e)?.duplicate" class="study-hint">精确重复，已跳过</span>
                <span class="spacer"></span>
                <button v-if="!e.skip" class="button small quiet" @click="split(e)">拆分</button>
                <button class="button small secondary" @click="e.skip=!e.skip">{{ e.skip?'撤销跳过':'跳过' }}</button>
              </div>
              <template v-if="!e.skip">
                <div class="field-grid">
                  <label class="field">课程名称<input v-model="e.row.title" maxlength="100"></label>
                  <label class="field">教师<input v-model="e.row.teacher" maxlength="80"></label>
                </div>
                <label v-if="!e.row.teacher.trim()" class="check-field"><input type="checkbox" v-model="e.allowEmpty">已核对，教师留空</label>
                <CourseFields v-model="e.row" :week="week" :term="term"/>
                <p v-if="issues(e)" class="inline-error">{{ issues(e) }}</p>
                <p v-for="(hit,j) in status(e)?.conflicts" :key="j" class="inline-error">
                  与「{{ hit.course.title }}」上课时间重叠 · 第 {{ formatWeeks(hit.weeks) }} 周
                </p>
              </template>
            </section>
          </section>
        </div>
      </div>
      <footer class="editor-footer">
        <div v-if="cells.length" class="checks">
          <label v-if="matching" class="check-field"><input type="checkbox" v-model="link">将本批同名同教师的时段归为同一门课</label>
          <label v-if="conflicts" class="check-field"><input type="checkbox" v-model="confirmed">已核对并保留冲突时段</label>
          <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
          <span v-else-if="problems.length" class="study-hint">请修正或跳过待核对项，再确认导入。</span>
        </div>
        <span class="spacer"></span>
        <button class="button quiet" :disabled="pending" @click="close">取消</button>
        <button v-if="stale" class="button primary" @click="reload">重新预览</button>
        <button v-else-if="cells.length" class="button primary" :disabled="pending || !ready.length || !!problems.length" @click="save">确认导入</button>
        <button v-else-if="raw" class="button primary" @click="fromText">预览</button>
        <button v-else class="button primary" @click="requestPaste">从剪贴板粘贴</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.preview, .preview .editor-form { max-height:92vh; }
.preview { width:min(1320px,96vw); }
.preview .editor-form { height:min(820px,91vh); }
.preview-body { display:grid; grid-template-rows:auto minmax(0,1fr); min-height:0; }
.summary { padding:10px 17px; gap:16px; border-bottom:1px solid var(--border); font-size:13px; }
.summary strong, .source-copy strong { color:var(--accent); }
.preview-columns { display:grid; grid-template-columns:1fr 1fr; min-height:0; }
.source-pane,.details { min-width:0; overflow:auto; padding:16px; scrollbar-color:var(--border) transparent; }
.source-pane { background:var(--raised); }
.import-grid { margin-top:12px; display:grid; gap:5px; align-items:stretch; font-size:13px; }
.import-grid > span { display:grid; place-items:center; }
.import-grid input { padding-inline:6px; align-self:center; text-align:center; }
.import-grid select { background:var(--surface); }
.source-cell { min-height:86px; padding:9px; background:var(--surface); color:var(--text); border:1px solid var(--border); text-align:left; }
.source-cell span { display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; line-height:1.65; white-space:pre-line; }
.source-cell small { display:block; margin-top:8px; font-weight:600; color:var(--accent); }
.source-cell.issue { background:var(--warning-tint); }
.source-cell.issue small { color:var(--warning); }
.source-cell.skipped { color:var(--muted); background:transparent; }
.source-cell.selected { box-shadow:inset 0 0 0 2px var(--accent); }
.source-cell:hover { border-color:var(--accent); }
.source-copy { white-space:pre-wrap; overflow-wrap:anywhere; font-size:13px; line-height:1.65; padding:12px; background:var(--raised); }
.source-copy strong { display:block; margin-bottom:4px; }
.candidate { padding:14px 0; display:grid; gap:10px; container-type:inline-size; }
.candidate + .candidate { border-top:1px solid var(--border); }
.checks { display:grid; gap:4px; }
.check-field, .inline-error { font-size:13px; }
@media (max-width:1100px) {
  .preview-columns { grid-template-columns:1fr; grid-template-rows:minmax(112px,36%) 1fr; }
  .source-pane,.details { padding:10px 14px; }
  .summary,.editor-footer,.editor-head { padding-block:7px; }
}
</style>
