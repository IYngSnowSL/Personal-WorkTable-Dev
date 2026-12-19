<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Bell, CalendarDays, Lightbulb, ListTodo, Trash2, X } from 'lucide-vue-next';
import type { EntityRef, Priority, Snapshot, TaskStatus } from '../shared/model';
import { formatTime, localDay, parseTimeInput, timeInput } from '../shared/dates';
import { priorityLabels, reminderLabels, statusLabels } from './presentation';
import type { Editor } from './editor';

const props = defineProps<{ editor: Editor; snapshot: Snapshot; session: string }>();
const session = props.session;
const emit = defineEmits<{ close: []; saved: [message: string, target?: {kind:'task'|'reminder';id:number}] }>();
const dialog = ref<HTMLDialogElement>();
const task = props.editor.kind === 'task' ? props.editor.value : null;
const event = props.editor.kind === 'event' ? props.editor.value : null;
const source = props.editor.kind==='task' ? props.editor.source : undefined;
const originalReminder = source?.kind==='reminder' ? source.value : undefined;
const idea = props.editor.kind==='idea' ? props.editor.value : props.editor.kind==='reminder' ? props.editor.idea :
  source?.kind==='idea' ? source.value : undefined;
const editingDay = props.editor.kind === 'event' ? props.editor.day : localDay();
const title = ref(task?.title ?? event?.title ?? idea?.title ?? originalReminder?.title ?? '');
const details = ref(task?.details ?? event?.details ?? idea?.details ?? originalReminder?.standaloneDetails ?? '');
const priority = ref<Priority>(task?.priority ?? 'normal');
const status = ref<TaskStatus>(task?.status ?? 'todo');
const inbox = ref(task?.inbox ?? (props.editor.kind === 'task' && props.editor.inbox));
const planDate = ref(task?.planDate ?? (props.editor.kind === 'task' ? props.editor.planDate ?? '' : ''));
const dueDate = ref(task?.dueDate ?? '');
const allDay = ref(event?.allDay ?? true);
const startsAt = ref(event?.allDay === false ? timeInput(event.startsAt) : (event?.startDate ?? editingDay) + 'T09:00');
const endsAt = ref(event?.allDay === false ? timeInput(event.endsAt) : (event?.endDate ?? editingDay) + 'T10:00');
function datePart(time: typeof startsAt, fallback: string) {
  return computed({
    get: () => time.value.split('T')[0],
    set: (day: string) => { time.value = day + 'T' + (time.value.split('T')[1] || fallback); },
  });
}
const startDate = datePart(startsAt, '09:00');
const endDate = datePart(endsAt, '10:00');
const taskId = ref<number | null>(event?.taskId ?? null);
const addReminder = ref(false);
const reminderAt = ref(timeInput(Date.now() + 10 * 60_000));
const error = ref('');
const busy = ref(false);
const confirmDelete = ref(false);
const reminderOptions = computed(() => props.editor.kind!=='reminder' || idea ? [] : [
  ...props.snapshot.tasks.filter((item) => item.status === 'todo' || item.status === 'doing')
    .map((item) => ({ key: 'task:' + item.id, label: '待办 · ' + item.title })),
  ...props.snapshot.events.map((item) => ({ key: 'event:' + item.id, label: '日程 · ' + item.title })),
]);
const initialEntity = props.editor.kind === 'reminder' ? props.editor.entity : undefined;
const target = ref(initialEntity ? initialEntity.kind + ':' + initialEntity.id :
  props.editor.kind === 'reminder' ? reminderOptions.value[0]?.key ?? 'standalone' : '');
const canRemind = computed(() => props.editor.kind==='event' ||
  (props.editor.kind==='task' && !originalReminder && (status.value==='todo' || status.value==='doing')));
const heading = computed(() => {
  if (props.editor.kind === 'idea') return idea ? '编辑灵感' : '新建灵感';
  if (props.editor.kind === 'reminder') return idea ? '灵感转为独立提醒' : '新建提醒';
  if (source) return originalReminder ? '独立提醒转为待办' : '灵感转为待办';
  if (props.editor.kind === 'event') return event ? '编辑日程' : '新建日程';
  return task ? '编辑待办' : '新建待办';
});

onMounted(() => dialog.value?.showModal());

function close() {
  if (!busy.value) emit('close');
}

function selectedEntity(): EntityRef {
  const [kind, rawId] = target.value.split(':');
  if (kind !== 'task' && kind !== 'event') throw new Error('请选择要关联的待办或日程。');
  return { kind, id: Number(rawId) };
}

async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const bridge = window.workspace;
    if (props.editor.kind==='idea') {
      const result=await bridge.request('saveIdea',{id:idea?.id??null,title:title.value,details:details.value},session);
      if (!result.ok) throw new Error(result.message);
    } else if (props.editor.kind === 'task') {
      const result = await bridge.request('saveTask', {
        id: task?.id ?? null,
        source: source && {kind:source.kind,id:source.value.id},
        task: {
          title: title.value, details: details.value, priority: priority.value, status: status.value,
          inbox: inbox.value, planDate: planDate.value || null, dueDate: dueDate.value || null,
        },
        reminderAt: addReminder.value && canRemind.value ? parseTimeInput(reminderAt.value) : null,
      }, session);
      if (!result.ok) throw new Error(result.message);
      if (source) return emit('saved','已转为待办',{kind:'task',id:result.value.id});
    } else if (props.editor.kind === 'event') {
      const eventTiming = allDay.value
        ? { allDay: true as const, startDate: startDate.value, endDate: endDate.value }
        : { allDay: false as const, startsAt: parseTimeInput(startsAt.value), endsAt: parseTimeInput(endsAt.value) };
      const result = await bridge.request('saveEvent', {
        id: event?.id ?? null,
        event: { title: title.value, details: details.value, taskId: taskId.value, ...eventTiming },
        reminderAt: addReminder.value ? parseTimeInput(reminderAt.value) : null,
      }, session);
      if (!result.ok) throw new Error(result.message);
    } else if (target.value==='standalone') {
      const result=await bridge.request('saveStandalone',{
        ideaId:idea?.id??null,title:title.value,details:details.value,fireAt:parseTimeInput(reminderAt.value),
      },session);
      if (!result.ok) throw new Error(result.message);
      return emit('saved',idea?'已转为独立提醒':'已创建独立提醒',{kind:'reminder',id:result.value.id});
    } else {
      const result = await bridge.request('saveReminder', {
        entity: selectedEntity(), fireAt: parseTimeInput(reminderAt.value),
      }, session);
      if (!result.ok) throw new Error(result.message);
    }
    emit('saved', '已保存');
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '保存失败，请重试。';
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if ((!task && !event && !(props.editor.kind==='idea' && idea)) || busy.value) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    const result = task
      ? await window.workspace.request('deleteTask', task.id, session)
      : event ? await window.workspace.request('deleteEvent', event.id, session)
      : await window.workspace.request('deleteIdea', idea!.id, session);
    if (!result.ok) throw new Error(result.message);
    emit('saved', '已删除');
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '删除失败，请重试。';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="editor" aria-labelledby="editor-heading" @cancel.prevent="close">
    <form class="editor-form" @submit.prevent="save">
      <header class="editor-head">
        <span class="feature-icon accent">
          <CalendarDays v-if="editor.kind === 'event'" :size="21" />
          <Bell v-else-if="editor.kind === 'reminder'" :size="21" />
          <Lightbulb v-else-if="editor.kind === 'idea'" :size="21" />
          <ListTodo v-else :size="21" />
        </span>
        <h2 id="editor-heading">{{ heading }}</h2>
        <button class="icon-button" type="button" aria-label="关闭编辑" :disabled="busy" @click="close"><X :size="20" /></button>
      </header>
      <div class="editor-body">
        <label v-if="editor.kind==='reminder' && !idea" class="field">关联事项<select v-model="target" aria-label="关联事项" required>
          <option value="standalone">独立提醒</option>
          <option v-for="option in reminderOptions" :key="option.key" :value="option.key">{{ option.label }}</option>
        </select></label>
        <p v-if="idea && editor.kind!=='idea'" class="study-hint">保存后，这条灵感会移出灵感栏。取消可保留原记录。</p>
        <p v-if="originalReminder" class="study-hint">
          {{ formatTime(originalReminder.fireAt) }} · {{ reminderLabels[originalReminder.status] }}。
          {{ originalReminder.status==='pending'?'原提醒将关联此待办，提醒时间不变。':'原提醒记录将关联此待办，保留历史，不再发送。' }}
        </p>
        <template v-if="editor.kind !== 'reminder' || target==='standalone'">
          <label class="field">标题<input v-model="title" required maxlength="200" placeholder="输入标题" autofocus></label>
          <label class="field">备注<textarea v-model="details" rows="2" maxlength="12000" placeholder="可选"></textarea></label>
        </template>
        <template v-if="editor.kind === 'task'">
          <div class="field-grid">
            <label class="field">计划日<input v-model="planDate" type="date"></label>
            <label class="field">截止日期<input v-model="dueDate" type="date"></label>
          </div>
          <div class="field-grid">
            <label class="field">状态<select v-model="status">
              <option v-for="(label, key) in statusLabels" :key="key" :value="key"
                :disabled="!!originalReminder && (key==='done' || key==='cancelled')">{{ label }}</option>
            </select></label>
            <label class="field">优先级<select v-model="priority">
              <option v-for="(label, key) in priorityLabels" :key="key" :value="key">{{ label }}</option>
            </select></label>
          </div>
          <label class="check-field"><input v-model="inbox" type="checkbox"> 留在收集箱</label>
        </template>
        <template v-if="editor.kind === 'event'">
          <label class="check-field"><input v-model="allDay" type="checkbox"> 全天日程</label>
          <div v-if="allDay" class="field-grid">
            <label class="field">开始日期<input v-model="startDate" type="date" required></label>
            <label class="field">结束日期<input v-model="endDate" type="date" required :min="startDate"></label>
          </div>
          <div v-else class="field-grid">
            <label class="field">开始时间<input v-model="startsAt" type="datetime-local" required></label>
            <label class="field">结束时间<input v-model="endsAt" type="datetime-local" required></label>
          </div>
          <label class="field">关联待办<select v-model="taskId">
            <option :value="null">无</option>
            <option v-for="item in snapshot.tasks" :key="item.id" :value="item.id">{{ item.title }}</option>
          </select></label>
        </template>
        <label v-if="canRemind" class="check-field reminder-toggle">
          <input v-model="addReminder" type="checkbox"> 添加一条提醒
        </label>
        <label v-if="editor.kind === 'reminder' || (addReminder && canRemind)" class="field">
          提醒时间<input v-model="reminderAt" type="datetime-local" required>
        </label>
        <p v-if="error" class="inline-error" role="alert">{{ error }}</p>
        <p v-if="confirmDelete" class="inline-error">{{ idea ? '再次点击删除这条灵感。' : '再次点击删除确认。相关待提醒会取消，历史记录保留。' }}</p>
      </div>
      <footer class="editor-footer">
        <button v-if="task || event || (editor.kind==='idea' && idea)" class="button quiet delete" type="button" :disabled="busy" @click="remove">
          <Trash2 :size="16" />{{ confirmDelete ? '确认删除' : '删除' }}
        </button>
        <span class="spacer"></span>
        <button class="button quiet" type="button" :disabled="busy" @click="close">取消</button>
        <button class="button primary" type="submit" :disabled="busy || (editor.kind === 'reminder' && !target)">
          {{ busy ? '正在处理…' : '保存' }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
