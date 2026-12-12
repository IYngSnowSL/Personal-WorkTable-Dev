<script setup lang="ts">
import { computed } from 'vue';
import { CalendarDays, ChevronLeft, ChevronRight, Circle, Plus } from 'lucide-vue-next';
import type { CalendarEvent, Task } from '../shared/model';
import { addDays, dayDate, localDay, onDay } from '../shared/dates';
import { dayLabel, eventLabel, statusLabels } from './presentation';

const props = defineProps<{ today: string; tasks: Task[]; events: CalendarEvent[] }>();
const emit = defineEmits<{ task: [task: Task]; event: [event: CalendarEvent]; create: [day: string] }>();
const selected = defineModel<string>('selected', { required: true });
const month = computed(() => selected.value.slice(0, 7));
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

const dates = computed(() => {
  const first = month.value + '-01';
  const offset = (dayDate(first).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const day = addDays(first, index - offset);
    return {
      day,
      events: props.events.filter((event) => onDay(event, day)),
      tasks: props.tasks.filter((task) => task.dueDate === day && task.status !== 'cancelled'),
    };
  });
});

const selectedEntries = computed(() => dates.value.find((date) => date.day === selected.value)!);
</script>

<template>
  <div class="calendar-layout">
    <section class="panel calendar-panel" aria-label="月历">
      <div class="panel-head">
        <h2>{{ monthLabel }}</h2>
        <div class="month-actions">
          <button class="icon-button" aria-label="上个月" @click="calendarMonth(-1)"><ChevronLeft :size="18" /></button>
          <button class="button quiet small" @click="pickDay(today)">今天</button>
          <button class="icon-button" aria-label="下个月" @click="calendarMonth(1)"><ChevronRight :size="18" /></button>
        </div>
      </div>
      <div class="day-grid">
        <span v-for="day in weekdays" :key="day" class="weekday">{{ day }}</span>
        <button v-for="date in dates" :key="date.day" class="day-cell" type="button"
          :aria-label="date.day" :aria-pressed="date.day === selected"
          :class="{ outside: !date.day.startsWith(month), selected: date.day === selected }"
          @click="pickDay(date.day)">
          <span class="date-number" :class="{ 'is-today': date.day === today }">{{ Number(date.day.slice(-2)) }}</span>
          <span v-for="event in date.events.slice(0, 2)" :key="'event' + event.id" class="calendar-chip">
            <span></span>{{ event.title }}
          </span>
          <span v-for="task in date.tasks.slice(0, Math.max(0, 2 - date.events.length))"
            :key="'task' + task.id" class="calendar-chip due"><span></span>{{ task.title }}</span>
          <span v-if="date.events.length + date.tasks.length > 2" class="calendar-more">
            +{{ date.events.length + date.tasks.length - 2 }}
          </span>
        </button>
      </div>
    </section>
    <section class="panel calendar-detail" aria-label="所选日期">
      <div class="panel-head">
        <div><p class="subheading">日期详情</p><h2>{{ dayLabel(selected, true) }}</h2></div>
        <button class="icon-button bordered" aria-label="在所选日期新建日程" @click="emit('create', selected)"><Plus :size="18" /></button>
      </div>
      <div v-if="selectedEntries.events.length || selectedEntries.tasks.length" class="calendar-entries">
        <button v-for="event in selectedEntries.events" :key="'event' + event.id" class="calendar-entry" @click="emit('event', event)">
          <CalendarDays :size="16" /><span><strong>{{ event.title }}</strong><small>{{ eventLabel(event, selected) }}</small></span>
        </button>
        <button v-for="task in selectedEntries.tasks" :key="'task' + task.id" class="calendar-entry due"
          @click="emit('task', task)">
          <Circle :size="16" /><span><strong>{{ task.title }}</strong><small>任务截止 · {{ statusLabels[task.status] }}</small></span>
        </button>
      </div>
      <div v-else class="empty compact"><CalendarDays :size="24" /><p>这一天没有日程或任务截止。</p></div>
    </section>
  </div>
</template>
