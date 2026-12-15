<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Clock3, Plus, X } from 'lucide-vue-next';
import { periodsAt, timingIssue, weekList, weekdays, weekNumber, type Term, type Course, type Timetable } from '../shared/timetable';

const props = defineProps<{term:Term; today:string; table:Timetable; session:string}>();
const emit = defineEmits<{close:[]; saved:[table:Timetable]; edit:[course:Course]}>();
const dialog = ref<HTMLDialogElement>();
const current = weekNumber(props.term,props.today);
const from = ref(props.term.schedules?.length && current >= 1 && current <= props.term.weeks ? current : 1);
const sample = ['08:00 08:45','08:55 09:40','10:00 10:45','10:55 11:40','14:00 14:45',
  '14:55 15:40','16:00 16:45','16:55 17:40','19:00 19:45','19:55 20:40']
  .map(s => { const [start,end] = s.split(' '); return {start,end}; });
function initial(week:number) {
  const times = periodsAt(props.term,week);
  return (times.length ? times : sample).map(p=>({...p}));
}
const periods = ref(initial(from.value));
const pending = ref(false);
const error = ref('');
const until = computed(() => (props.term.schedules?.find(s=>s.from>from.value)?.from ?? props.term.weeks+1)-1);
const affected = computed(() => props.table.courses.filter(c => c.termId === props.term.id && c.periodFrom != null &&
  weekList(c).some(w=>w>=from.value && w<=until.value)));
const proposed = computed(() => ({...props.term,schedules:[
  ...(props.term.schedules ?? []).filter(s=>s.from!==from.value), {from:from.value,periods:periods.value}
].sort((a,b)=>a.from-b.from)}));
const missing = computed(() => affected.value.filter(c=>timingIssue(c,proposed.value).includes('缺少')));
function close() {
  if (pending.value) return;
  dialog.value?.close();
  emit('close');
}
async function save() {
  if (pending.value) return;
  pending.value = true;
  error.value = '';
  try {
    const result = await window.workspace.request('saveSchedule',{termId:props.term.id,stamp:props.table.stamp,
      from:from.value,periods:periods.value.map(p=>({...p}))},props.session);
    if (!result.ok) error.value = result.message;
    else { dialog.value?.close(); emit('saved',result.value); }
  } catch { error.value='保存失败，请重试。'; }
  finally { pending.value=false; }
}
onMounted(()=>dialog.value?.showModal());
</script>
<template>
  <dialog ref="dialog" class="editor" aria-labelledby="schedule-title" @cancel.prevent="close">
    <form class="editor-form" @submit.prevent="save">
      <header class="editor-head"><Clock3 :size="19" /><h2 id="schedule-title">学期作息 · {{ term.name }}</h2>
        <button type="button" class="icon-button" aria-label="关闭" @click="close"><X :size="18" /></button>
      </header>
      <div class="editor-body">
        <div class="study-row">
          <label>生效周 <select v-model="from" aria-label="生效周">
            <option v-for="n in term.weeks" :key="n" :value="n">第 {{ n }} 周</option>
          </select></label>
          <span class="study-hint">至第 {{ until }} 周 · 影响 {{ affected.length }} 个时段，手动时间不变</span>
        </div>
        <p v-if="!term.schedules?.length" class="study-hint">下方为示例作息，请按学校时间调整。连续节次包含中间课间。</p>
        <div v-else class="study-row"><small>载入已有作息</small>
          <button v-for="s in term.schedules" :key="s.from" type="button" class="button small secondary"
            @click="from=s.from; periods=initial(from)">第 {{ s.from }} 周起</button>
        </div>
        <div v-for="(p,i) in periods" :key="i" class="bell">
          <strong>第 {{ i+1 }} 节</strong>
          <input type="time" required :aria-label="'第 '+(i+1)+' 节开始'" v-model="p.start">至
          <input type="time" required :aria-label="'第 '+(i+1)+' 节结束'" v-model="p.end">
        </div>
        <div class="study-row">
          <button type="button" class="button secondary small" :disabled="periods.length>=24" @click="periods.push({start:'',end:''})"><Plus :size="14"/>添加一节</button>
          <button type="button" class="button quiet small" :disabled="periods.length===1" @click="periods.pop()">移除末节</button>
        </div>
        <p v-for="c in missing" :key="c.id" class="inline-error">
          {{ c.title }} · {{ weekdays[c.weekday-1] }} 需要第 {{ c.periodTo }} 节
          <button type="button" class="button small secondary" @click="dialog?.close(); emit('edit',c)">放弃本次作息修改，去改时段</button>
        </p>
      </div>
      <footer class="editor-footer">
        <span v-if="error" class="inline-error" role="alert">{{ error }}</span><span class="spacer"></span>
        <button type="button" class="button quiet" @click="close">取消</button>
        <button class="button primary" :disabled="pending || !!missing.length">保存作息</button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
.bell { display:grid; grid-template-columns:70px 1fr auto 1fr; align-items:center; gap:14px; font-variant-numeric:tabular-nums; font-size:13px; }
.bell input { height:34px; }
</style>
