<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { CalendarDays, ChevronLeft, ChevronRight, Circle, GraduationCap, Plus } from 'lucide-vue-next';
import { lessonsOn, type Course, type Timetable } from '../shared/timetable';
import type { CalendarEvent, Task } from '../shared/model';
import { calendarGrid, dayDate, localDay } from '../shared/dates';
import { dayLabel, eventLabel, statusLabels } from './presentation';
import PagedRows from './PagedRows.vue';

const props = defineProps<{ today: string; tasks: Task[]; events: CalendarEvent[]; schedule: Timetable }>();
const emit = defineEmits<{ task: [task: Task]; event: [event: CalendarEvent]; create: [day: string]; course: [course: Course, day: string] }>();
const selected = defineModel<string>('selected', { required: true });
const month = computed(() => selected.value.slice(0, 7));
const direction = ref(1);
watch(month,(value,old)=>{ direction.value = value > old ? 1 : -1; });
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const monthLabel = computed(() => new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' })
  .format(dayDate(month.value + '-01')));

function calendarMonth(change: number) {
  const date = dayDate(month.value + '-01');
  date.setMonth(date.getMonth() + change);
  selected.value = localDay(date);
}

function pickDay(day: string) {
  selected.value = day;
}

const dates = computed(() => calendarGrid(month.value, props.tasks, props.events).map(cell => {
  const courses = lessonsOn(props.schedule, cell.day);
  const total = courses.length + cell.events.length + cell.tasks.length;
  return { ...cell, courses, total };
}));

const selectedEntries = computed(() => dates.value.find((date) => date.day === selected.value)!);

function periodLabel(task: Task, day: string) {
  const { planDate: start, dueDate: end } = task;
  if (start && end && start < end) {
    const label = day === start ? '计划开始' : day === end ? '任务截止' : '计划期间';
    return label + ' · ' + dayLabel(start) + ' – ' + dayLabel(end);
  }
  if (start && start === end) return '当天计划并截止';
  return day === start ? '计划日' : '任务截止';
}

// Keep each bar in one lane for the entire visible part of its week.
const weeks = computed(() => Array.from({length:6}, (_,i) => {
  const days = dates.value.slice(i*7,i*7+7);
  const bars: {task:Task; from:number; to:number; lane:number; left:boolean; right:boolean}[] = [];
  const occupied = [-1,-1];
  const shown = days.map(()=>0);
  for (const [from,cell] of days.entries()) {
    for (const task of cell.tasks) {
      const {planDate:start,dueDate:end} = task;
      const spans = start && end && start < end;
      if (spans && from && start < cell.day) continue;
      const lane = occupied.findIndex(last=>last<from);
      if (lane<0) break;
      let to = from;
      if (spans) while (to<6 && days[to+1].day<=end) to++;
      bars.push({task,from,to,lane,left:!!spans && start<cell.day,right:!!spans && end>days[to].day});
      occupied[lane]=to;
      for (let j=from;j<=to;j++) shown[j]++;
    }
  }
  const rows = occupied[1]>=0 ? 2 : bars.length ? 1 : 0;
  return {days,bars,rows,shown};
}));
</script>

<template>
  <div class="calendar-layout">
    <section class="panel calendar-panel" aria-label="月历">
      <div class="panel-head">
        <h2>{{ monthLabel }}</h2><span class="period-legend">待办周期</span>
        <div class="month-actions">
          <button class="icon-button" aria-label="上个月" @click="calendarMonth(-1)"><ChevronLeft :size="18" /></button>
          <button class="button quiet small" @click="pickDay(today)">今天</button>
          <button class="icon-button" aria-label="下个月" @click="calendarMonth(1)"><ChevronRight :size="18" /></button>
        </div>
      </div>
      <div class="day-grid" :key="month" :style="{ '--direction':direction }">
        <span v-for="day in weekdays" :key="day" class="weekday">{{ day }}</span>
        <div v-for="week in weeks" :key="week.days[0].day" class="calendar-week" :style="{'--rows':week.rows}">
        <button v-for="(date,index) in week.days" :key="date.day" class="day-cell" type="button"
          :aria-label="date.day" :aria-pressed="date.day === selected" :aria-description="date.tasks.length+' 项待办，'+date.events.length+' 项日程，'+date.courses.length+' 节课'"
          :class="{ outside: !date.day.startsWith(month), selected: date.day === selected }"
          @click="pickDay(date.day)">
          <span class="day-head">
            <span class="date-number" :class="{ 'is-today': date.day === today }">{{ Number(date.day.slice(-2)) }}</span>
            <span v-if="date.tasks.length>week.shown[index] || date.events.length+date.courses.length>2" class="calendar-more">
              +{{ date.tasks.length-week.shown[index]+Math.max(0,date.events.length+date.courses.length-2) }}
            </span>
          </span>
          <span v-for="event in date.events.slice(0, 2)" :key="'event' + event.id" class="calendar-chip">
            <span></span>{{ event.title }}
          </span>
          <span v-for="course in date.courses.slice(0, Math.max(0, 2 - date.events.length))"
            :key="'course' + course.id" class="calendar-chip lesson">课 · {{ course.title }}</span>
        </button>
        <span v-for="bar in week.bars" :key="bar.task.id+'-'+bar.from" aria-hidden="true"
          class="task-bar" :class="{left:bar.left,right:bar.right,done:bar.task.status==='done'}"
          :style="{gridColumn:(bar.from+1)+' / '+(bar.to+2),top:(29+bar.lane*20)+'px'}">
          <span v-if="bar.left">‹</span>
          <span v-if="bar.from===bar.to && !bar.left && !bar.right" class="bar-label">
            {{ bar.task.dueDate===week.days[bar.to].day ? '截止' : '计划' }}
          </span>
          <strong>{{ bar.task.title }}</strong>
          <span v-if="bar.right">›</span>
          <span v-else-if="bar.task.dueDate && (bar.from!==bar.to || bar.left)" class="bar-label">截止</span>
        </span>
        </div>
      </div>
    </section>
    <section class="panel calendar-detail" aria-label="所选日期">
      <div class="panel-head">
        <div>
          <p class="subheading">日期详情 · 星期{{ weekdays[(dayDate(selected).getDay()+6)%7] }}</p>
          <h2>{{ dayLabel(selected) }}</h2>
        </div>
        <button class="icon-button bordered" aria-label="在所选日期新建日程" @click="emit('create', selected)"><Plus :size="18" /></button>
      </div>
      <div v-if="selectedEntries.total" class="calendar-entries">
        <button v-for="course in selectedEntries.courses" :key="'course' + course.id" class="calendar-entry"
          @click="emit('course', course, selected)">
          <GraduationCap :size="16" /><span><strong>{{ course.title }}</strong>
          <small>{{ course.start }} – {{ course.end }} {{ course.room }} {{ course.teacher }}</small></span>
        </button>
        <button v-for="event in selectedEntries.events" :key="'event' + event.id" class="calendar-entry" @click="emit('event', event)">
          <CalendarDays :size="16" /><span><strong>{{ event.title }}</strong><small>{{ eventLabel(event, selected) }}</small></span>
        </button>
        <PagedRows :key="selected" :rows="selectedEntries.tasks" v-slot="{items}">
          <button v-for="task in items" :key="'task' + task.id" class="calendar-entry due"
            @click="emit('task', task)">
            <Circle :size="16" /><span><strong>{{ task.title }}</strong><small>{{ periodLabel(task,selected) }} · {{ statusLabels[task.status] }}</small></span>
          </button>
        </PagedRows>
      </div>
      <div v-else class="empty compact"><CalendarDays :size="24" /><p>这一天没有日程、课程或待办。</p></div>
    </section>
  </div>
</template>

<style scoped>
.calendar-entries :deep(.pager) { flex-wrap:wrap; gap:4px; justify-content:center; }
.calendar-entries :deep(.pager span:first-child) { flex-basis:100%; text-align:center; }
.calendar-entries :deep(.pager button) { padding:0 6px; }
.calendar-entry > span { min-width:0; }
.calendar-entry > svg { flex:none; }
.calendar-detail .panel-head { padding-inline:12px; gap:6px; }
.calendar-detail h2 { white-space:nowrap; gap:6px; font-size:clamp(14px,1.25vw,16px); }
.period-legend { margin-right:auto; font-size:11px; color:var(--warning); }
.period-legend::before { content:''; display:inline-block; width:18px; height:6px; margin:0 5px 1px 0; border-radius:2px; background:var(--warning); }
.calendar-week { position:relative; display:grid; grid-column:1/-1; grid-template-columns:repeat(7,minmax(0,1fr)); }
.day-head { display:flex; align-items:center; width:100%; justify-content:space-between; margin-bottom:calc(var(--rows) * 20px); }
.task-bar { position:absolute; left:3px; right:4px; pointer-events:none; height:18px; display:flex; gap:4px; align-items:center;
  color:var(--warning); background:var(--warning-tint); font-size:11px; padding:0 5px; border-radius:3px; border-left:3px solid currentColor; }
.task-bar strong { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-weight:600; }
.task-bar.left { left:0; border-left:none; border-radius:0 3px 3px 0; }
.task-bar.right { right:0; border-top-right-radius:0; border-bottom-right-radius:0; }
.task-bar.done { color:var(--muted); background:var(--hover); }
.task-bar.done strong { text-decoration:line-through; }
.bar-label { font-size:10px; white-space:nowrap; }
</style>
