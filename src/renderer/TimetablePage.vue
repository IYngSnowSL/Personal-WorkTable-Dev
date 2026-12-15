<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { CalendarDays, ChevronLeft, ChevronRight, GraduationCap, Plus, Clock3, TriangleAlert, X } from 'lucide-vue-next';
import { addDays, dayDate } from '../shared/dates';
import { cycles, lessonsOn, meets, monday, periodsAt, weekdays, weekList, weekNumber } from '../shared/timetable';
import type { Course, CourseDraft, Term, TermDraft, Timetable } from '../shared/timetable';
import CourseEditor from './CourseEditor.vue';
import ScheduleEditor from './ScheduleEditor.vue';
import TimetableImport from './TimetableImport.vue';
import { dayLabel } from './presentation';

const props = defineProps<{ today: string; session: string; focus: { course: Course; day: string } | null }>();
const table = defineModel<Timetable>({ required: true });
const session = props.session;
const current = () => table.value.terms.find(t => {
  const n = weekNumber(t, props.today);
  return n >= 1 && n <= t.weeks;
});
const termId = ref(props.focus?.course.termId ?? current()?.id ?? table.value.terms[0]?.id);
const term = computed(() => table.value.terms.find(t => t.id === termId.value));
function weekFor(t: Term | undefined, date: string) {
  return t ? Math.min(t.weeks, Math.max(1, weekNumber(t, date))) : 1;
}
const week = ref(weekFor(term.value, props.focus?.day ?? props.today));
const startDay = computed(() => term.value ? addDays(term.value.start, (week.value - 1) * 7) : monday(props.today));
const days = computed(() => weekdays.map((label, i) => ({ label, date: addDays(startDay.value, i) })));
const all = computed(() => table.value.courses.filter(c => c.termId === termId.value));
const lessons = computed(() => days.value.flatMap(d=>lessonsOn(table.value,d.date)));
const courses = computed(() => lessons.value.filter(c=>c.termId===termId.value));
const periods = computed(() => term.value ? periodsAt(term.value,week.value) : []);
const conflicts = computed(() => new Set(courses.value.filter(c=>lessons.value.some(b =>
  b.id!==c.id && b.weekday===c.weekday && b.start<c.end && b.end>c.start)).map(c=>c.id)));
const slots = computed(() => {
  const times = new Map<string,{start:string;end:string;from:number;to:number}>();
  for (const c of courses.value) times.set(c.start,{start:c.start,end:c.end,from:0,to:0});
  periods.value.forEach((p,i)=>times.set(p.start,{...p,from:i+1,to:i+1}));
  const sorted = [...times.values()].sort((a,b)=>a.start.localeCompare(b.start));
  // Coalesce adjacent period labels only when all classes starting here span them.
  const result = [];
  for (let i=0;i<sorted.length;i++) {
    const slot = sorted[i];
    const rows = courses.value.filter(c=>c.start===slot.start);
    while (slot.from && rows.length && rows.every(c=>c.periodTo && c.periodTo>slot.to) &&
           sorted[i+1]?.from===slot.to+1 && !timesWithClass(sorted[i+1].start)) {
      const next = sorted[++i];
      slot.to = next.to;
      slot.end = next.end;
    }
    result.push({...slot,cells:weekdays.map((_,j)=>({
      rows:rows.filter(c=>c.weekday===j+1),
      occupied:courses.value.some(c=>c.weekday===j+1 && c.start<slot.start && c.end>slot.start)
    }))});
  }
  return result;
  function timesWithClass(time:string) { return courses.value.some(c=>c.start===time); }
});
const pad = (n:number)=>String(n).padStart(2,'0');
function color(c:Course) {
  return 'color-'+[...(c.groupId ?? String(c.id))].reduce((n,s)=>(n+s.charCodeAt(0))%3,0);
}
const forward = ref(true);
watch(week,(next,old)=>{forward.value=next>old;});
const showSchedule = ref(false);
const importing = ref(false);
const newButton = ref<HTMLButtonElement>();
const dialog = ref<HTMLDialogElement>();
const termForm = ref<TermDraft | null>(null);
const courseForm = ref<CourseDraft | null>(null);
const pending = ref(false);
const remove = ref(false);
const error = ref('');
const listing = ref(false);
function thisWeek() {
  if (current()) termId.value = current()!.id;
  week.value = weekFor(term.value, props.today);
}
async function show() {
  remove.value = false;
  error.value = '';
  await nextTick();
  dialog.value?.showModal();
}
function editTerm(t?: Term) {
  termForm.value = t ? { id:t.id, name:t.name, start:t.start, weeks:t.weeks }
    : { id:null, name:'', start:monday(props.today), weeks:20 };
  void show();
}
function editCourse(c?: Course, weekday?: number, slot?: {from:number;to:number;start:string;end:string}) {
  if (!term.value) return;
  const first = periods.value[0];
  const from = slot ? slot.from || null : first ? 1 : null;
  courseForm.value = c ? { ...c } : {
    id:null,termId:term.value.id,title:'',teacher:'',room:'',weekday:weekday ?? (dayDate(props.today).getDay() || 7),
    start:slot?.start ?? first?.start ?? '08:00',end:slot?.end ?? first?.end ?? '09:40',
    periodFrom:from,periodTo:slot ? slot.to || null : from,
    cycle:'all',firstWeek:1,lastWeek:term.value.weeks,weekSpec:'1–'+term.value.weeks,
  };
}
function close() {
  if (pending.value) return;
  dialog.value?.close();
  termForm.value = null;
  courseForm.value = null;
  showSchedule.value = false;
  importing.value = false;
  if (document.activeElement===document.body) newButton.value?.focus();
}
function saved(updated:Timetable, target?:Course) {
  table.value=updated;
  close();
  if (!target) return;
  if (!meets(target,week.value)) week.value=weekList(target)[0];
  listing.value=false;
  void nextTick(()=>document.getElementById('course-'+target.id)?.focus());
}
async function submit(deleting=false) {
  if (pending.value || !termForm.value) return;
  if (deleting && !remove.value) { remove.value=true; return; }
  pending.value=true;
  error.value='';
  try {
    const result = deleting ? await window.workspace.request('deleteTerm',termForm.value.id!,session)
      : await window.workspace.request('saveTerm',{...termForm.value},session);
    if (!result.ok) throw Error(result.message);
    const updated = await window.workspace.request('timetable',undefined,session);
    if (!updated.ok) throw Error(updated.message);
    table.value=updated.value;
    termId.value=result.value?.id ?? table.value.terms[0]?.id;
    week.value=weekFor(term.value,props.today);
  } catch (e) {
    error.value=e instanceof Error ? e.message : '学期保存失败。';
  } finally { pending.value=false; }
  if (!error.value) close();
}
onMounted(() => { if (props.focus) editCourse(props.focus.course); });
defineExpose({ create: () => term.value ? editCourse() : editTerm() });
</script>

<template>
  <section v-if="!term" class="panel empty semester-empty">
    <span class="feature-icon accent"><GraduationCap :size="26" /></span>
    <h2>设置第一教学周</h2>
    <p>选择第一周的周一，课表将按教学周显示课程，并同步到工作台和月历。</p>
    <button class="button primary" @click="editTerm()"><Plus :size="16" />新建学期</button>
  </section>
  <template v-else>
    <div class="term-bar">
      <select aria-label="切换学期" v-model="termId" @change="week = weekFor(term, today)">
        <option v-for="t in table.terms" :value="t.id" :key="t.id">{{ t.name }}</option>
      </select>
      <button class="button quiet small" @click="editTerm(term)">编辑学期</button>
      <button class="button quiet small" @click="editTerm()">新建学期</button>
      <span class="spacer"></span>
      <button class="button secondary small" @click="showSchedule=true"><Clock3 :size="15"/>学期作息</button>
      <button class="button secondary small" @click="importing=true">粘贴课表</button>
      <button class="button secondary small" @click="listing = !listing">{{ listing ? '返回周课表' : '全部课程' }}</button>
      <button ref="newButton" class="button primary" title="新建课程 Ctrl+N" @click="editCourse()"><Plus :size="16" />新建课程</button>
    </div>
    <section v-if="!listing" class="panel">
      <div class="panel-head">
        <div class="week-block">
          <select v-model="week" aria-label="教学周">
            <option v-for="n in term.weeks" :key="n" :value="n">第 {{ n }} 周</option>
          </select>
          <span>{{ dayLabel(startDay) }} – {{ dayLabel(days[6].date) }} · {{ courses.length }} 节课</span>
        </div>
        <div class="month-actions">
          <button class="icon-button" aria-label="上一周" :disabled="week <= 1" @click="week--"><ChevronLeft :size="18" /></button>
          <button class="button quiet small" @click="thisWeek">本周</button>
          <button class="icon-button" aria-label="下一周" :disabled="week >= term.weeks" @click="week++"><ChevronRight :size="18" /></button>
        </div>
      </div>
      <div class="slots" :key="startDay" :class="{back:!forward}">
        <div class="week-title"><CalendarDays :size="16" />节次</div>
        <div v-for="day in days" :key="day.date" class="week-title" :class="{ current:day.date===today }">
          {{ day.date===today?'今天':day.label }} <b>{{ Number(day.date.slice(-2)) }}</b>
        </div>
        <template v-for="slot in slots" :key="slot.start">
          <time>
            <b>{{ slot.from ? pad(slot.from)+(slot.to===slot.from?'':'–'+pad(slot.to)) : '自定' }}</b>
            <span>{{ slot.start }}{{slot.from?'–'+slot.end:''}}</span>
          </time>
          <div v-for="(cell,i) in slot.cells" :key="i" class="period" :class="{ now:days[i].date===today }">
            <button v-for="c in cell.rows" :id="'course-'+c.id" :key="c.id" class="course-card" :class="color(c)" @click="editCourse(c)">
              <strong>{{ c.title }}</strong>
              <span v-if="c.room">{{ c.room }}</span>
              <small>{{ c.start }}–{{ c.end }}</small>
              <small v-if="c.teacher">{{ c.teacher }}</small>
              <small>{{ c.weekSpec }} 周{{ c.cycle==='all'?'':' · '+cycles[c.cycle] }}</small>
              <small v-if="conflicts.has(c.id)" class="danger-text"><TriangleAlert :size="13"/> 时间冲突</small>
            </button>
            <button v-if="!cell.rows.length && !cell.occupied" class="empty-slot"
              :aria-label="weekdays[i]+' '+(slot.from?'第 '+slot.from+' 节':slot.start)+' 添加'" @click="editCourse(undefined,i+1,slot)">
              <span>＋ 添加</span>
            </button>
            <small v-if="!cell.rows.length && cell.occupied" class="study-hint">上课中</small>
          </div>
        </template>
      </div>
      <div v-if="!slots.length" class="empty compact">
        <h3>本周没有课程</h3><p>设置学期作息后，可以点击空白格录课。也可以直接新建课程并填写时间。</p>
        <button class="button secondary small" @click="showSchedule=true">设置作息</button>
      </div>
    </section>
    <section v-else class="panel">
      <div class="panel-head"><h2>全部课程 · {{ new Set(all.map(c=>c.groupId)).size }} 门 · {{ all.length }} 个时段</h2></div>
      <button v-for="c in all" :key="c.id" class="course-line" @click="editCourse(c)">
        <strong>{{ c.title }}</strong>
        <span>{{ weekdays[c.weekday-1] }} {{ c.periodFrom?'第 '+c.periodFrom+'–'+c.periodTo+' 节':c.start+'–'+c.end }}</span>
        <span>第 {{ c.weekSpec }} 周 · {{ cycles[c.cycle] }}</span>
        <span>{{ c.room }} {{ c.teacher }}</span>
      </button>
      <p v-if="!all.length" class="empty compact">该学期还没有课程。</p>
    </section>
    <CourseEditor v-if="courseForm" :term="term" :table="table" :session="session" :week="week"
      :initial="courseForm" @close="close" @saved="saved"/>
    <ScheduleEditor v-if="showSchedule" :term="term" :table="table" :session="session" :today="today"
      @close="close" @saved="saved" @edit="c=>{close();editCourse(c)}"/>
    <TimetableImport v-if="importing" :term="term" :table="table" :session="session" :week="week"
      @close="close" @saved="saved" @reload="table=$event"/>
  </template>
  <dialog v-if="termForm" ref="dialog" class="editor" aria-labelledby="school-title" @cancel.prevent="close">
    <form class="editor-form" @submit.prevent="submit()">
      <header class="editor-head"><GraduationCap :size="20" /><h2 id="school-title">{{ termForm.id?'编辑':'新建' }}学期</h2>
        <button type="button" class="icon-button" aria-label="关闭" @click="close"><X :size="18"/></button>
      </header>
      <div class="editor-body">
          <label class="field">学期名称<input required autofocus maxlength="80" placeholder="例如 2026 年秋季" v-model="termForm.name"></label>
          <div class="field-grid">
            <label class="field">第一周周一<input required type="date" v-model="termForm.start"></label>
            <label class="field">总周数<input required type="number" min="1" max="52" v-model.number="termForm.weeks"></label>
          </div>
          <p class="hint">更改第一周的日期后，整个学期的课程将随之移动。删除学期前请先移除其中的课程。</p>
        <p v-if="remove" class="inline-error">请再次确认删除此学期及其作息。</p>
        <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
      </div>
      <footer class="editor-footer">
        <button v-if="termForm.id" class="button quiet delete" type="button" :disabled="pending" @click="submit(true)">{{ remove ? '确认删除' : '删除' }}</button>
        <span class="spacer"></span><button type="button" class="button quiet" @click="close">取消</button>
        <button type="submit" class="button primary" :disabled="pending">保存学期</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.semester-empty { min-height: 340px; }
.hint, .week-block span { font-size: 12px; color: var(--muted); line-height: 1.65; }
.term-bar, .week-block { display:flex; align-items:center; gap:10px; }
.term-bar { margin-bottom:16px; flex-wrap:wrap; }
.term-bar select { max-width:165px; }
.week-block select { font-weight:650; background:var(--surface); }
.slots { display:grid; grid-template-columns:88px repeat(7,minmax(0,1fr)); }
.slots > * { border-right:1px solid var(--border); border-bottom:1px solid var(--border); }
.slots > :nth-child(8n) { border-right:0; }
.week-title, .slots time { display:flex; gap:6px; padding:14px 2px; align-items:center; justify-content:center; color:var(--muted); font-size:12px; }
.week-title b { font-size:15px; }
.week-title.current { background:var(--primary); color:var(--primary-ink); }
.slots { --direction:6px; animation:week-in var(--week-duration) var(--ease); }
.slots.back { --direction:-6px; }
@keyframes week-in { from { transform:translateX(var(--direction)); opacity:.45; } }
.slots time { flex-direction:column; font-variant-numeric:tabular-nums; font-size:11px; }
.slots time b { font-family:Consolas,monospace; font-size:15px; color:var(--text); }
.empty-slot { position:absolute; inset:2px; background:transparent; color:var(--accent); border:1px solid transparent; font-size:12px; }
.empty-slot span { opacity:0; }
.empty-slot:is(:hover,:focus-visible) { background:var(--accent-tint); border-color:var(--accent); outline-offset:-3px; }
.empty-slot:is(:hover,:focus-visible) span { opacity:1; }
.period { position:relative; padding:5px; min-height:60px; }
.period.now { background:var(--raised); }
.course-card { display:grid; gap:4px; width:100%; padding:10px 7px; margin:0 0 3px; border:0; border-left:3px solid currentColor; text-align:left; font-size:12px; line-height:1.4; background:var(--accent-tint); color:var(--accent); border-radius:3px; overflow-wrap:anywhere; }
.course-card strong { font-size:14px; }
.course-card small { font-size:11px; font-variant-numeric:tabular-nums; }
.course-card.color-2 { color:var(--warning); background:var(--warning-tint); }
.course-card.color-0 { color:var(--event); background:var(--event-tint); }
.course-card:hover { outline:1px solid currentColor; }
.course-line { display:grid; width:100%; grid-template-columns:1.3fr 1fr 1fr 1fr; padding:17px; gap:12px; font-size:13px; text-align:left; background:transparent; border:0; border-bottom:1px solid var(--border); overflow-wrap:anywhere; }
.course-line:hover { background:var(--hover); }
@media(max-width:1100px) { .period { padding:3px; } .course-card { padding:8px 4px; } }
</style>
