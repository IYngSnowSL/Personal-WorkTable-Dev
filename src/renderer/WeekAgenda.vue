<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, ChevronUp, Clock3, GraduationCap, Plus } from 'lucide-vue-next';
import type { AgendaDay, AgendaItem } from '../shared/agenda';
import { timeInput } from '../shared/dates';
import { weekdays } from '../shared/timetable';
import { agendaKey, agendaLabel, dayLabel } from './presentation';

const props = defineProps<{ week: AgendaDay[]; today: string }>();
const emit = defineEmits<{ open: [item: AgendaItem, day: string]; calendar: [day: string]; create: [day: string] }>();
const expanded = ref(true);
const empty = computed(() => props.week.every(date => !date.items.length));
const previewLimit = 2;

function timeRange(item: AgendaItem, day: string) {
  if (!('allDay' in item)) return item.start + '–' + item.end;
  if (item.allDay) return '全天';
  const start = timeInput(item.startsAt), end = timeInput(item.endsAt);
  const from = start.slice(0, 10) < day ? '00:00' : start.slice(11);
  const to = end.slice(0, 10) > day ? '24:00' : end.slice(11);
  return from + '–' + to;
}
</script>

<template>
  <section class="panel week-agenda" aria-labelledby="week-heading">
    <div class="panel-head">
      <h2 id="week-heading">本周日程</h2>
      <span class="study-hint">{{ dayLabel(week[0].day) }} – {{ dayLabel(week[6].day) }}</span>
      <span v-if="empty" class="tag">本周暂无日程</span>
      <button class="text-button" :aria-expanded="expanded" aria-controls="week-days" @click="expanded = !expanded">
        {{ expanded ? '收起' : '展开' }}<ChevronUp v-if="expanded" :size="15" /><ChevronDown v-else :size="15" />
      </button>
    </div>
    <div v-show="expanded" id="week-days" class="week-days">
      <div v-for="({ day, items }, index) in week" :key="day" class="week-day" :class="{ current: day === today }">
        <div class="day-head">
          <button class="day-link" :aria-current="day === today ? 'date' : undefined"
            :title="'在月历查看' + dayLabel(day, true)" @click="emit('calendar', day)">
            {{ day === today ? '今天' : weekdays[index] }}
            <time :datetime="day">{{ Number(day.slice(-2)) }}</time>
          </button>
          <button class="icon-button" :aria-label="'在 ' + day + ' 新建日程'" :title="'在' + dayLabel(day) + '新建日程'"
            @click="emit('create', day)"><Plus :size="15" /></button>
        </div>
        <button v-for="item in items.slice(0, previewLimit)" :key="agendaKey(item)"
          class="week-entry" :class="{ lesson: 'weekday' in item }"
          :aria-label="('allDay' in item ? '日程 ' : '课程 ') + item.title + ' ' + agendaLabel(item, day)"
          :title="item.title + ' · ' + agendaLabel(item, day)" @click="emit('open', item, day)">
          <strong>{{ item.title }}</strong>
          <small><Clock3 v-if="'allDay' in item" :size="12" /><GraduationCap v-else :size="13" />{{ timeRange(item, day) }}</small>
        </button>
        <button v-if="items.length > previewLimit" class="text-button more" :title="'在月历查看' + dayLabel(day) + '的全部安排'"
          @click="emit('calendar', day)">另有 {{ items.length - previewLimit }} 项</button>
        <span v-if="!items.length && !empty" class="free" aria-label="暂无安排">—</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.week-agenda { margin-bottom: 18px; }
.panel-head { min-height: 48px; padding-block: 8px; }
.panel-head:has([aria-expanded="false"]) { border-bottom: 0; }
.panel-head .text-button { margin-left: auto; }
.week-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.week-day { min-width: 0; padding: 6px 8px 9px; }
.week-day + .week-day { border-left: 1px solid var(--border); }
.week-day.current { background: color-mix(in srgb, var(--accent-tint) 45%, var(--surface)); box-shadow: inset 0 2px var(--line); }
.day-head, .day-link { display: flex; align-items: center; }
.day-head { justify-content: space-between; }
.day-link { gap: 6px; padding: 2px 5px; border: 0; background: transparent; color: var(--muted); font-size: 12px; }
.day-link:hover { color: var(--accent); text-decoration: underline; }
.day-link time { display: grid; place-items: center; width: 23px; height: 23px; font-size: 14px; color: var(--text); font-weight: 650; }
.current .day-link { color: var(--accent); font-weight: 650; }
.current time { background: var(--primary); color: var(--primary-ink); border-radius: 50%; }
.day-head .icon-button { width: 26px; min-height: 26px; }
.week-entry { display: block; width: 100%; margin-top: 5px; padding: 5px 7px; text-align: left; border: 0;
  border-radius: 3px; background: var(--event-tint); color: var(--event); }
.week-entry.lesson { background: var(--success-tint); color: var(--success); }
.week-entry:hover { box-shadow: inset 0 0 0 1px currentColor; }
.week-entry strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13px; line-height: 1.4; font-weight: 620; color: var(--text); }
.week-entry small { display: flex; align-items: center; gap: 4px; margin-top: 2px; white-space: nowrap;
  font-size: 11px; line-height: 1.3; font-variant-numeric: tabular-nums; }
.more { padding-bottom: 0; font-size: 12px; }
.free { display: block; margin: 13px 0 0 6px; color: var(--border); }
@media (max-width: 1200px) {
  .week-day { padding-inline: 5px; }
  .week-entry { padding-inline: 5px; }
}
@media (max-height: 760px) {
  .week-agenda { margin-bottom: 12px; }
  .panel-head { min-height: 40px; padding-block: 4px; }
  .week-day { padding-block: 4px 6px; }
  .week-entry { margin-top: 3px; padding-block: 3px; }
}
</style>
