<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { CalendarDays, ChevronLeft, ChevronRight, GraduationCap, Plus, X } from 'lucide-vue-next';
import { addDays, dayDate } from '../shared/dates';
import { cycles, meets, monday, overlaps, weekdays, weekNumber } from '../shared/timetable';
import type { Course, CourseDraft, Term, TermDraft, Timetable } from '../shared/timetable';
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
const courses = computed(() => all.value.filter(c => meets(c, week.value)));
const slots = computed(() => {
  const times = [...new Set(courses.value.map(c => c.start))].sort();
  return times.map(time => ({ time, cells: weekdays.map((_,i) =>
    courses.value.filter(c => c.weekday === i + 1 && c.start === time)) }));
});
const dialog = ref<HTMLDialogElement>();
const termForm = ref<TermDraft | null>(null);
const courseForm = ref<CourseDraft | null>(null);
const warning = computed(() => {
  const c = courseForm.value;
  if (!c || !Number.isInteger(c.firstWeek) || !Number.isInteger(c.lastWeek) ||
    c.firstWeek < 1 || c.lastWeek > 52 || !Number.isInteger(c.weekday)) return;
  return overlaps(table.value, c);
});
const pending = ref(false);
const remove = ref(false);
const error = ref('');
const listing = ref(false);
const editing = computed(() => courseForm.value ?? termForm.value);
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
  termForm.value = t ? { ...t } : { id:null, name:'', start:monday(props.today), weeks:20 };
  void show();
}
function editCourse(c?: Course) {
  if (!term.value) return;
  courseForm.value = c ? { ...c } : {
    id:null, termId:term.value.id, title:'', teacher:'', room:'', weekday:dayDate(props.today).getDay() || 7,
    start:'08:00', end:'09:40', cycle:'all', firstWeek:1, lastWeek:term.value.weeks,
  };
  void show();
}
function close() {
  if (pending.value) return;
  dialog.value?.close();
  courseForm.value = null;
  termForm.value = null;
}
async function submit(deleting = false) {
  if (pending.value || !editing.value) return;
  if (deleting && !remove.value) { remove.value = true; return; }
  const course = courseForm.value;
  const school = termForm.value;
  pending.value = true;
  error.value = '';
  try {
    const api = window.workspace;
    const result = deleting
      ? await api.request(course ? 'deleteCourse' : 'deleteTerm', editing.value.id!, session)
      : course ? await api.request('saveCourse', { ...course }, session)
        : await api.request('saveTerm', { ...school! }, session);
    if (!result.ok) throw new Error(result.message);
    const updated = await api.request('timetable', undefined, session);
    if (!updated.ok) throw new Error(updated.message);
    table.value = updated.value;
    if (school) {
      termId.value = result.value?.id ?? table.value.terms[0]?.id;
      week.value = weekFor(term.value, props.today);
    } else if (!deleting && course && !meets(course, week.value)) {
      week.value = meets(course, course.firstWeek) ? course.firstWeek : course.firstWeek + 1;
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '课表保存失败。';
  } finally {
    pending.value = false;
  }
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
      <button class="button secondary small" @click="listing = !listing">{{ listing ? '返回周课表' : '全部课程' }}</button>
      <button class="button primary" @click="editCourse()"><Plus :size="16" />新建课程</button>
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
      <div class="slots">
        <div class="week-title"><CalendarDays :size="16" /></div>
        <div v-for="day in days" :key="day.date" class="week-title" :class="{ current: day.date === today }">
          {{ day.label }} <b>{{ Number(day.date.slice(-2)) }}</b>
        </div>
        <template v-for="slot in slots" :key="slot.time">
          <time>{{ slot.time }}</time>
          <div v-for="(cell, i) in slot.cells" :key="i" class="period" :class="{ now: days[i].date === today }">
            <button v-for="c in cell" :key="c.id" class="course-card" :class="'color-' + (c.id % 3)" @click="editCourse(c)">
              <strong>{{ c.title }}</strong><small>{{ c.start }}–{{ c.end }}</small>
              <span v-if="c.room">{{ c.room }}</span><span v-if="c.teacher">{{ c.teacher }}</span>
              <small v-if="c.cycle !== 'all'">{{ cycles[c.cycle] }}</small>
            </button>
          </div>
        </template>
      </div>
      <div v-if="!slots.length" class="empty compact">
        <h3>本周没有课程</h3><p>可切换教学周或查看全部课程。</p>
      </div>
    </section>
    <section v-else class="panel">
      <div class="panel-head"><h2>全部课程 · {{ all.length }}</h2></div>
      <button v-for="c in all" :key="c.id" class="course-line" @click="editCourse(c)">
        <strong>{{ c.title }}</strong>
        <span>{{ weekdays[c.weekday-1] }} {{ c.start }}–{{ c.end }}</span>
        <span>第 {{ c.firstWeek }}–{{ c.lastWeek }} 周 · {{ cycles[c.cycle] }}</span>
        <span>{{ c.room }} {{ c.teacher }}</span>
      </button>
      <p v-if="!all.length" class="empty compact">该学期还没有课程。</p>
    </section>
  </template>
  <dialog v-if="editing" ref="dialog" class="editor" aria-labelledby="school-title" @cancel.prevent="close">
    <form class="editor-form" @submit.prevent="submit()">
      <header class="editor-head"><GraduationCap :size="20" /><h2 id="school-title">{{ editing.id ? '编辑' : '新建' }}{{ courseForm ? '课程' : '学期' }}</h2>
        <button class="icon-button" type="button" aria-label="关闭" @click="close"><X :size="18" /></button>
      </header>
      <div class="editor-body">
        <template v-if="termForm">
          <label class="field">学期名称<input required autofocus maxlength="80" placeholder="例如 2026 年秋季" v-model="termForm.name"></label>
          <div class="field-grid">
            <label class="field">第一周周一<input required type="date" v-model="termForm.start"></label>
            <label class="field">总周数<input required type="number" min="1" max="52" v-model.number="termForm.weeks"></label>
          </div>
          <p class="hint">更改第一周的日期后，整个学期的课程将随之移动。删除学期前请先移除其中的课程。</p>
        </template>
        <template v-else-if="courseForm && term">
          <label class="field">课程名称<input required autofocus maxlength="100" v-model="courseForm.title"></label>
          <div class="field-grid">
            <label class="field">教师<input maxlength="80" v-model="courseForm.teacher"></label>
            <label class="field">地点<input maxlength="100" v-model="courseForm.room"></label>
            <label class="field">星期<select aria-label="星期" v-model="courseForm.weekday"><option v-for="(day,i) in weekdays" :key="day" :value="i+1">{{ day }}</option></select></label>
            <label class="field">重复规则<select aria-label="重复规则" v-model="courseForm.cycle"><option v-for="(label,key) in cycles" :key="key" :value="key">{{ label }}</option></select></label>
            <label class="field">上课时间<input type="time" required v-model="courseForm.start"></label>
            <label class="field">下课时间<input type="time" required v-model="courseForm.end"></label>
            <label class="field">起始周<input type="number" required min="1" :max="term.weeks" v-model.number="courseForm.firstWeek"></label>
            <label class="field">结束周<input type="number" required :min="courseForm.firstWeek" :max="term.weeks" v-model.number="courseForm.lastWeek"></label>
          </div>
          <p v-if="warning" role="alert" class="inline-error">与「{{ warning.title }}」上课时间重叠。仍可保存。</p>
          <p v-else class="hint">同一门课有多个时段时，可分别添加。修改将应用到此安排的所有教学周。</p>
        </template>
        <p v-if="remove" class="inline-error">请再次确认删除{{ courseForm ? '此课程的整组上课安排' : '此学期' }}。</p>
        <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
      </div>
      <footer class="editor-footer">
        <button v-if="editing.id" class="button quiet delete" type="button" :disabled="pending" @click="submit(true)">{{ remove ? '确认删除' : '删除' }}</button>
        <span class="spacer"></span><button type="button" class="button quiet" @click="close">取消</button>
        <button type="submit" class="button primary" :disabled="pending">保存{{ courseForm ? '课程' : '学期' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.semester-empty { min-height: 340px; }
.hint, .week-block span { font-size: 12px; color: var(--muted); line-height: 1.65; }
.term-bar, .week-block { display:flex; align-items:center; gap:10px; }
.term-bar { margin-bottom:16px; flex-wrap:wrap; }
.term-bar select { max-width:220px; }
.week-block select { font-weight:650; background:var(--surface); }
.slots { display:grid; grid-template-columns:60px repeat(7,minmax(0,1fr)); }
.slots > * { border-right:1px solid var(--border); border-bottom:1px solid var(--border); }
.slots > :nth-child(8n) { border-right:0; }
.week-title, .slots time { display:flex; gap:6px; padding:14px 2px; align-items:center; justify-content:center; color:var(--muted); font-size:12px; }
.week-title b { font-size:15px; }
.week-title.current { background:var(--primary); color:var(--primary-ink); }
.slots time { font-weight:600; align-items:start; font-variant-numeric:tabular-nums; }
.period { padding:5px; min-height:96px; }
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
