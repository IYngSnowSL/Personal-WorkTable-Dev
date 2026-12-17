<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Repeat2, X } from 'lucide-vue-next';
import type { RepeatDraft, RepeatRule } from '../shared/model';
import { localDay } from '../shared/dates';

const props = defineProps<{session:string}>();
const emit = defineEmits<{close:[];changed:[]}>();
const dialog = ref<HTMLDialogElement>();
const rules = ref<RepeatRule[]>([]);
const periods = {daily:'每天',weekly:'每周',monthly:'每月'};
const blank = ():RepeatDraft=>({title:'',details:'',frequency:'weekly',start:localDay(),end:null,due:false});
const draft = ref(blank());
const error = ref(''),message = ref(''),busy = ref(false),stop = ref<number>();
async function refresh() {
  const response = await window.workspace.request('repeatRules',undefined,props.session);
  if (response.ok) rules.value=response.value;
  else error.value=response.message;
}
async function submit(id?:number) {
  if (busy.value) return;
  message.value=error.value='';
  busy.value=true;
  try {
    const result = id===undefined
      ? await window.workspace.request('addRepeat',{...draft.value,end:draft.value.end||null},props.session)
      : await window.workspace.request('stopRepeat',id,props.session);
    if (!result.ok) { error.value=result.message; return; }
    message.value = id===undefined?'已添加规则，生成 '+result.value+' 项待办。':'已移除规则，已生成的待办仍然保留。';
    if (id===undefined) draft.value=blank();
    stop.value=undefined;
    emit('changed');
    await refresh();
  } catch (cause) { error.value=(cause as Error).message; }
  finally { busy.value=false; }
}
onMounted(()=>{ dialog.value?.showModal(); void refresh(); });
</script>
<template>
  <dialog ref="dialog" class="editor repeats" aria-label="重复任务" @cancel.prevent="!busy && emit('close')">
    <div class="editor-form">
      <header class="editor-head"><Repeat2 :size="19"/><h2>重复任务</h2>
        <button class="icon-button" :disabled="busy" aria-label="关闭重复任务" @click="emit('close')"><X :size="16"/></button>
      </header>
      <div class="editor-body">
        <p v-if="error" role="alert" class="inline-error">{{error}}</p>
        <p v-if="message" class="study-hint">{{message}}</p>
        <p v-if="!rules.length" class="study-hint">还没有重复规则</p>
        <section class="rule" v-for="r in rules" :key="r.id">
          <div><strong>{{r.title}}</strong>
            <p class="study-hint">{{periods[r.frequency]}} · {{ r.next?'下次计划 '+r.next:'已结束' }}{{ r.end?' · 至 '+r.end:'' }}</p>
            <p v-if="stop===r.id" class="study-hint">仅移除规则，保留已生成的待办。</p>
          </div>
          <button v-if="stop!==r.id" type="button" class="button small quiet" :aria-label="'停止 '+r.title" @click="stop=r.id">{{r.next?'停止':'移除'}}</button>
          <div v-else class="study-row">
            <button class="button small quiet" @click="stop=undefined">取消</button>
            <button class="button small danger-text" :disabled="busy" @click="submit(r.id)">确认停止</button>
          </div>
        </section>
        <form @submit.prevent="submit()">
          <label class="field">重复任务标题<input autofocus v-model="draft.title" maxlength="200" required placeholder="例如，每周复习英语"></label>
          <label class="field">重复周期<select aria-label="重复周期" v-model="draft.frequency">
            <option v-for="(label,key) in periods" :key="key" :value="key">{{label}}</option>
          </select></label>
          <label class="field">首次计划日<input type="date" v-model="draft.start" required></label>
          <label class="field">结束日（可选）<input type="date" :min="draft.start" v-model="draft.end"></label>
          <label class="field wide">备注<textarea v-model="draft.details" maxlength="12000" rows="2"></textarea></label>
          <p class="study-hint wide">每到计划日生成一项待办。离线期间的任务在下次打开时补齐。{{draft.frequency==='monthly'?'遇到较短的月份，改在月末生成。':''}}</p>
          <label class="check-field"><input type="checkbox" v-model="draft.due">当日截止</label>
          <button class="button primary" :disabled="busy || !draft.title.trim()">添加规则</button>
        </form>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.repeats { width:min(600px,94vw); }
.rule { display:flex; align-items:center; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border); padding-bottom:12px; overflow-wrap:anywhere; }
form { display:grid; grid-template-columns:1.25fr 1fr; gap:12px; }
.wide { grid-column:1/-1; }
form button { justify-self:end; }
</style>
