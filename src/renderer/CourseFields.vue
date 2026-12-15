<script setup lang="ts">
import { computed } from 'vue';
import { cycles, weekdays, timeAt, weekList, periodsAt, type CourseDraft, type Term } from '../shared/timetable';

const props = defineProps<{term:Term; week:number}>();
const row = defineModel<CourseDraft>({required:true});
const bound = computed(() => row.value.periodFrom != null);
const previewWeek = computed(() => {
  const active = weekList(row.value,props.term.weeks);
  return active.includes(props.week) ? props.week : active[0] ?? props.week;
});
const periods = computed(() => periodsAt(props.term,previewWeek.value));
const preview = computed(() => timeAt(row.value,props.term,previewWeek.value));

function manual() {
  const time = preview.value;
  Object.assign(row.value,time ?? {start:'',end:''},{periodFrom:null,periodTo:null});
}
function bind() {
  const i = periods.value.findIndex(p => p.start === row.value.start);
  const j = periods.value.findIndex(p => p.end === row.value.end);
  row.value.periodFrom = i < 0 ? 1 : i+1;
  row.value.periodTo = Math.max(row.value.periodFrom,j+1);
}
function adjustEnd() {
  row.value.periodTo = Math.max(row.value.periodFrom!,row.value.periodTo ?? 0);
}
</script>

<template>
  <div class="slot-fields">
    <label class="field">星期<select aria-label="星期" v-model="row.weekday" required>
      <option disabled :value="0">待选</option>
      <option v-for="(day,i) in weekdays" :key="day" :value="i+1">{{ day }}</option>
    </select></label>
    <label class="field">地点<input maxlength="100" v-model="row.room" placeholder="教室或线上"></label>
    <label class="field">重复规则<select aria-label="重复规则" v-model="row.cycle">
      <option v-for="(text,key) in cycles" :key="key" :value="key">{{ text }}</option>
    </select></label>
    <label class="field">教学周范围<input required maxlength="200" v-model="row.weekSpec" placeholder="如 1–8、10–16"></label>
  </div>
  <div class="study-row timing">
    <div class="choice">
      <button type="button" class="button small" :aria-pressed="bound" :disabled="!periods.length && !bound" @click="!bound && bind()">跟随作息</button>
      <button type="button" class="button small" :aria-pressed="!bound" @click="bound && manual()">手动时间</button>
    </div>
    <template v-if="bound">
      <select aria-label="开始节次" v-model="row.periodFrom" @change="adjustEnd">
        <option v-for="(_,i) in periods" :key="i" :value="i+1">第 {{ i+1 }} 节</option>
      </select>至
      <select aria-label="结束节次" v-model="row.periodTo">
        <option v-for="(_,i) in periods" :key="i" :value="i+1" :disabled="i+1 < (row.periodFrom ?? 1)">第 {{ i+1 }} 节</option>
      </select>
      <span v-if="preview" class="study-hint">第 {{ previewWeek }} 周 · {{ preview.start }}–{{ preview.end }}</span>
      <span v-else class="study-hint">请核对节次或手动填时间</span>
    </template>
    <template v-else>
      <input aria-label="上课时间" type="time" required v-model="row.start">至
      <input aria-label="下课时间" type="time" required v-model="row.end">
      <span v-if="!periods.length" class="study-hint">本周未设作息</span>
    </template>
  </div>
</template>

<style scoped>
.slot-fields { display:grid; grid-template-columns:1fr 1.7fr 1fr 1.5fr; gap:10px; }
.choice { display:flex; padding:2px; border:1px solid var(--border); background:var(--raised); }
.choice [aria-pressed="true"] { color:var(--primary-ink); background:var(--primary); }
.timing { font-size:13px; }
.timing input, .timing select { height:34px; }
@container (max-width:560px) { .slot-fields { grid-template-columns:1fr 1.6fr; } }
</style>
