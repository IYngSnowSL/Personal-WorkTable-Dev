<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { addDays, localDay, statistics } from '../shared/dates';
import type { Task } from '../shared/model';
import { statusLabels } from './presentation';
import PagedRows from './PagedRows.vue';

const props = defineProps<{ tasks:Task[]; today:string }>();
const from = ref(addDays(props.today,-6)), to = ref(props.today), selected = ref(props.today);
const chart = ref<HTMLDivElement>();
const report = computed(()=>{
  try { return statistics(props.tasks,from.value,to.value); }
  catch { return null; }
});
const totals = computed(()=>report.value?.totals);
const scale = computed(()=>Math.max(1,...(report.value?.days.flatMap(d=>[d.due,d.completed])??[])));
const focus = computed(()=>report.value?.days.find(v=>v.day===selected.value));
const list = computed(()=>props.tasks.filter(t=>t.status!=='cancelled').map(t=>({
  id:t.id,title:t.title,status:t.status,due:t.dueDate===selected.value,actual:t.completedAt!==null && localDay(new Date(t.completedAt))===selected.value
})).filter(t=>t.due || t.actual));
function preset(days:number) {
  from.value = addDays(props.today,1-days);
  to.value = props.today;
  selected.value = props.today;
}
watch([from,to],async()=>{
  selected.value = to.value;
  await nextTick();
  if (chart.value) chart.value.scrollLeft=chart.value.scrollWidth;
});
</script>

<template>
  <section class="statistics">
    <div class="study-row dates">
      <input type="date" v-model="from" aria-label="统计开始日期"> 至
      <input type="date" v-model="to" aria-label="统计结束日期">
      <button v-for="n in [7,30,90]" :key="n" class="button small secondary"
        :aria-pressed="to===today && from===addDays(today,1-n)" @click="preset(n)">近 {{n}} 天</button>
    </div>
    <p v-if="!report || !totals" class="alert" role="alert">请选择有效的起止日期，最多 366 天。</p>
    <template v-else>
      <section class="panel metrics">
        <div><small>区间截止任务完成率</small><strong>{{totals.rate===null?'—':totals.rate+'%'}}</strong></div>
        <div><small>已完成 / 区间截止</small><strong>{{totals.done}} / {{totals.due}}</strong></div>
        <div><small>其中按时完成</small><strong>{{totals.onTime}}</strong></div>
        <div><small>区间实际完成</small><strong>{{totals.completed}}</strong></div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>每日趋势</h2>
          <div class="legend"><i class="due-bar"/>截止 <i class="done-bar"/>实际完成</div>
        </div>
        <div class="plot" ref="chart">
          <button v-for="r in report.days" :key="r.day" class="trend-day" :aria-pressed="selected===r.day"
            :title="r.day+'　截止 '+r.due+'　实际完成 '+r.completed" @click="selected=r.day">
            <span class="pair">
              <i class="due-bar" :style="{height:r.due/scale*100+'%'}"><b>{{r.due}}</b></i>
              <i class="done-bar" :style="{height:r.completed/scale*100+'%'}"><b>{{r.completed}}</b></i>
            </span>
            <small>{{r.day.slice(5)}}</small>
          </button>
        </div>
        <div v-if="focus" class="detail">
          <h3>{{selected}}　截止 {{focus.due}} 项　实际完成 {{focus.completed}} 项</h3>
          <PagedRows :rows="list" :key="selected" :size="10" v-slot="{items}">
            <p v-for="item in items" :key="item.id"><span class="tag">{{item.due?'截止':''}}{{item.due && item.actual?' · ':''}}{{item.actual?'实际完成':''}}</span>
              {{ item.title }} <small>{{ statusLabels[item.status] }}</small></p>
          </PagedRows>
        </div>
      </section>
      <p class="study-hint">按本地日期统计，包含起止两天。完成率按区间内截止的待办当前状态计算，排除其中已取消的 {{ totals.cancelled }} 项。没有符合条件的待办时显示「—」。<br>
        实际完成按完成日期计算，包含没有截止日的待办。重新打开后不再计入完成数。</p>
    </template>
  </section>
</template>

<style scoped>
.statistics { display:grid; gap:16px; grid-template-columns:minmax(0,1fr); }
.dates { color:var(--muted); }
.dates button[aria-pressed=true] { background:var(--accent-tint); color:var(--accent); }
.metrics { display:grid; grid-template-columns:repeat(4,1fr); padding:15px 0; }
.metrics div { padding:4px 20px; }
.metrics div + div { border-left:1px solid var(--border); }
small,.legend { color:var(--muted); font-size:12px; }
strong { display:block; margin-top:8px; font:600 28px/1.15 Consolas,monospace; font-variant-numeric:tabular-nums; }
.metrics div:first-child strong { color:var(--accent); }
.legend,.plot,.pair { display:flex; align-items:center; gap:6px; }
.legend i { width:10px; height:10px; margin-left:8px; }
.due-bar { background:var(--border); border:1px solid var(--muted); }
.done-bar { background:var(--line); }
.plot { overflow:auto; padding:12px 16px; gap:0; }
.trend-day { flex:1; min-width:76px; padding:25px 0 8px; background:none; border:none; }
.trend-day:hover,.trend-day[aria-pressed=true] { background:var(--accent-tint); }
.pair { height:clamp(90px,15vh,190px); align-items:end; justify-content:center; margin-bottom:7px;
  border-bottom:1px solid var(--border); background:repeating-linear-gradient(to top,transparent 0 24%,var(--grid) 24% 25%); }
.pair i { position:relative; width:19%; max-width:28px; min-height:2px; }
.pair b { position:absolute; top:-19px; left:50%; transform:translateX(-50%); color:var(--text); font:12px Consolas,monospace; }
.detail { padding:16px 20px; border-top:1px solid var(--border); }
.detail p { margin-top:10px; overflow-wrap:anywhere; }
</style>
