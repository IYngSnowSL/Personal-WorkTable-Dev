<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { GraduationCap, Plus, X } from 'lucide-vue-next';
import { formatWeeks, reviewCourses, timingIssue, weekdays, type CourseDraft, type Term, type Timetable, type Course } from '../shared/timetable';
import CourseFields from './CourseFields.vue';

const props = defineProps<{term:Term; table:Timetable; session:string; week:number; initial:CourseDraft}>();
const emit = defineEmits<{close:[]; saved:[table:Timetable,course?:Course]}>();
const dialog = ref<HTMLDialogElement>();
const title = ref(props.initial.title);
const teacher = ref(props.initial.teacher);
const slots = ref([{key:0, data:{...props.initial}}]);
const scope = ref<'single'|'group'>('single');
const pending = ref(false);
const deleting = ref(false);
const error = ref('');
const related = props.initial.groupId ? props.table.courses.filter(c=>c.groupId===props.initial.groupId) : [];
const changed = computed(()=>title.value.trim()!==props.initial.title || teacher.value.trim()!==props.initial.teacher);
const drafts = computed(()=>slots.value.map(s=>({...s.data,title:title.value,teacher:teacher.value})));
const review = computed(()=>reviewCourses(props.table,drafts.value));
let counter = 0;
async function add(source:CourseDraft) {
  const key = ++counter;
  slots.value.push({key,data:{...source,id:null,weekday:source.weekday%7+1}});
  await nextTick();
  dialog.value?.querySelector<HTMLSelectElement>('#slot-'+key+' select')?.focus();
}
function close() {
  if (pending.value) return;
  dialog.value?.close();
  emit('close');
}
async function submit(remove = false) {
  if (pending.value) return;
  if (remove && !deleting.value) { deleting.value=true; return; }
  error.value='';
  pending.value=true;
  try {
    const api = window.workspace;
    if (remove) {
      const result = await api.request('deleteCourse',props.initial.id!,props.session);
      if (!result.ok) throw Error(result.message);
      const updated = await api.request('timetable',undefined,props.session);
      if (!updated.ok) throw Error(updated.message);
      dialog.value?.close();
      emit('saved',updated.value);
    } else {
      const result = await api.request('saveCourses',{stamp:props.table.stamp,scope:scope.value,rows:drafts.value},props.session);
      if (!result.ok) throw Error(result.message);
      dialog.value?.close();
      emit('saved',result.value.table,result.value.saved[0]);
    }
  } catch (e) { error.value=e instanceof Error ? e.message : '保存失败，请重试。'; }
  finally { pending.value=false; }
}
onMounted(()=>dialog.value?.showModal());
</script>
<template>
  <dialog ref="dialog" class="editor course-editor" aria-labelledby="course-title" @cancel.prevent="close">
    <form class="editor-form" @submit.prevent="submit()">
      <header class="editor-head"><GraduationCap :size="20" /><h2 id="course-title">{{ initial.id ? '编辑' : '新建' }}课程</h2>
        <button type="button" class="icon-button" aria-label="关闭" @click="close"><X :size="18"/></button>
      </header>
      <div class="editor-body">
        <div class="field-grid">
          <label class="field">课程名称<input required autofocus maxlength="100" v-model="title" placeholder="例如 高等数学"></label>
          <label class="field">教师<input maxlength="80" v-model="teacher" placeholder="选填"></label>
        </div>
        <template v-if="related.length>1 && changed">
          <div class="study-row">课名和教师应用到
            <button type="button" class="button small" :class="scope==='single'?'primary':'secondary'" @click="scope='single'">仅此时段</button>
            <button type="button" class="button small" :class="scope==='group'?'primary':'secondary'" @click="scope='group'">整门课（{{ related.length }} 个时段）</button>
          </div>
          <p class="study-hint" v-if="scope==='single'">保存后，此时段和本次新增的时段将成为一门独立课程。</p>
          <p class="study-hint" v-else>一并更新 {{ related.map(c=>weekdays[c.weekday-1]+' '+c.start+' '+c.room).join('、') }} 的课名与教师。其他修改仅限当前时段。</p>
        </template>
        <section v-for="(slot,i) in slots" :key="slot.key" :id="'slot-'+slot.key" class="course-slot" :class="{'study-target':slot.key}">
          <div class="study-row">
            <strong>时段 {{ String(i+1).padStart(2,'0') }}</strong><span class="spacer"></span>
            <button type="button" class="button quiet small" @click="add(slot.data)">复制时段</button>
            <button v-if="i" type="button" class="button small quiet delete" @click="slots.splice(i,1)">移除</button>
          </div>
          <CourseFields v-model="slot.data" :term="term" :week="week" />
          <p v-if="timingIssue(slot.data,term)" class="inline-error">{{ timingIssue(slot.data,term) }}</p>
          <p v-if="review[i].duplicate" class="inline-error">此时段已存在，请核对后保存。</p>
          <p v-for="(hit,j) in review[i].conflicts" :key="j" role="alert" class="inline-error">
            与「{{ hit.course.title || '新增时段' }}」上课时间重叠（第 {{ formatWeeks(hit.weeks) }} 周）。仍可保存。
          </p>
        </section>
        <div class="study-row">
          <button type="button" class="button secondary small" @click="add(slots.at(-1)!.data)"><Plus :size="14"/>添加时段</button>
          <span class="study-hint">地点、时间和教学周按时段单独保存。</span>
        </div>
        <p v-if="deleting" class="inline-error">将删除此时段所有教学周的安排，同课其他时段保留。</p>
      </div>
      <footer class="editor-footer">
        <button v-if="initial.id" class="button quiet delete" type="button" :disabled="pending" @click="submit(true)">{{ deleting?'确认删除':'删除' }}</button>
        <span v-if="error" class="inline-error" role="alert">{{ error }}</span><span class="spacer"></span>
        <button type="button" class="button quiet" @click="close">取消</button>
        <button class="button primary" :disabled="pending">保存课程</button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
.course-editor { width:min(780px,94vw); }
.course-slot { display:grid; gap:10px; padding:9px 14px 15px; border:1px solid var(--border); container-type:inline-size; }
.course-slot strong { color:var(--accent); font-size:13px; font-variant-numeric:tabular-nums; }
.inline-error { font-size:12px; }
</style>
