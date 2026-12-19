<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, Bell, BookOpen, CalendarDays, Check, CircleAlert, Clock3, Folder, NotebookPen,
  FolderOpen, GraduationCap, HardDrive, Inbox, LayoutGrid, Lightbulb, ListTodo, Moon, Plus, Search, Settings as Gear, Sun, X, PanelLeftClose, PanelLeftOpen,
} from 'lucide-vue-next';
import type { CalendarEvent, OpenTarget, Reminder, Requests, Settings, WorkspaceData, Task, TaskStatus } from '../shared/model';
import { addDays, dayDate, formatTime, localDay, resetDateFormats, taskFlags } from '../shared/dates';
import { weekAgenda, type AgendaItem } from '../shared/agenda';
import { agendaKey, agendaLabel, dayLabel, reminderLabels, statusLabels } from './presentation';
import type { Editor, TaskSource } from './editor';
import InboxSwitch from './InboxSwitch.vue';
import ContourField from './ContourField.vue';
import TaskRow from './TaskRow.vue';
import UndoToast from './UndoToast.vue';
import PagedRows from './PagedRows.vue';
import MonthCalendar from './MonthCalendar.vue';
import WeekAgenda from './WeekAgenda.vue';
import WorkspaceEditor from './WorkspaceEditor.vue';
import TimetablePage from './TimetablePage.vue';
import NotesPage, { type ReadingPosition } from './NotesPage.vue';
import JournalPage from './JournalPage.vue';
import ProjectsPage from './ProjectsPage.vue';
import WorkspaceSearch from './WorkspaceSearch.vue';
import { FolderKanban, ChartColumn } from 'lucide-vue-next';
import StatisticsPage from './StatisticsPage.vue';
import RepeatDialog from './RepeatDialog.vue';
import UpdatePanel from './UpdatePanel.vue';
import { Repeat2 } from 'lucide-vue-next';
import type { Destination } from '../shared/model';
import { lessonsOn, type Course, type Timetable } from '../shared/timetable';

const nav = [
  { key: 'home', label: '工作台', icon: LayoutGrid },
  { key: 'inbox', label: '收集箱', icon: Inbox },
  { key: 'tasks', label: '待办事项', icon: ListTodo },
  { key: 'calendar', label: '月历', icon: CalendarDays },
  { key: 'reminders', label: '提醒', icon: Bell },
  { key: 'timetable', label: '课表', icon: GraduationCap },
  { key: 'notes', label: '笔记', icon: BookOpen },
  { key: 'journal', label: '每日心得', icon: NotebookPen },
  { key: 'projects', label: '项目', icon: FolderKanban },
  { key: 'statistics', label: '统计', icon: ChartColumn },
] as const;
type Page = (typeof nav)[number]['key'] | 'settings';
const page = ref<Page>('home');
const headings: Record<Page, string> = {
  timetable: '课表',
  notes: '笔记',
  journal: '每日心得',
  projects: '项目',
  statistics: '统计',
  home: '今日工作台', inbox: '收集箱', tasks: '待办事项', calendar: '月历', reminders: '提醒中心', settings: '设置',
};
const settings = ref<Settings | null>(null);
const data = shallowRef<WorkspaceData>({ tasks: [], events: [], reminders: [], ideas: [] });
const today = ref(localDay());
const calendarDay = ref(today.value);
const schedule = shallowRef<Timetable>({ terms: [], courses: [], stamp:'' });
const timetablePage = ref<InstanceType<typeof TimetablePage>>();
const notesPage = ref<InstanceType<typeof NotesPage>>();
const reading = shallowRef<ReadingPosition | null>(null);
const collapsed = ref(localStorage.getItem('workspace-collapsed') === 'true');
async function foldSidebar() {
  const position = notesPage.value?.capture();
  collapsed.value = !collapsed.value;
  localStorage.setItem('workspace-collapsed',String(collapsed.value));
  await nextTick();
  if (position) notesPage.value?.reposition(position);
}
const journalPage = ref<InstanceType<typeof JournalPage>>();
const projectsPage = ref<InstanceType<typeof ProjectsPage>>();
const searching = ref(false);
const repeats = ref(false);
const captureDialog = ref<HTMLDialogElement>();
const captureTitle = ref('');
const captureKind = ref<'task'|'idea'>('task');
const inboxKind = ref<'task'|'idea'>('task');
const showingIdeas = computed(()=>page.value==='inbox' && inboxKind.value==='idea');
const commands = ['快速记录','新建待办','新建笔记','新建日程','重复任务','切换主题',
  ...nav.map(n=>'打开'+n.label),'打开设置'];
function capture() {
  if (!settings.value?.session || busy.value || document.querySelector('dialog[open]')) return;
  if (!captureTitle.value.trim()) captureKind.value='task';
  error.value = '';
  captureDialog.value?.showModal();
}
async function execute(name:string) {
  searching.value=false;
  await nextTick();
  if (name==='快速记录') capture();
  else if (name==='新建待办') newTask(false,true);
  else if (name==='新建日程') newEvent();
  else if (name==='重复任务') repeats.value=true;
  else if (name==='切换主题') theme.value=theme.value==='light'?'dark':'light';
  else if (name==='新建笔记') {
    if (!await navigate('notes')) return;
    await nextTick();
    await notesPage.value?.create();
  } else if (name==='打开设置') await navigate('settings');
  else {
    const entry=nav.find(n=>'打开'+n.label===name);
    if (entry) await navigate(entry.key);
  }
}
const taskPage = ref(1);
const locate = ref(0);
const studyKey = ref(0);
const focusCourse = ref<{course: Course; day: string} | null>(null);
let scheduleSession: string | null = null;
const error = ref('');
const notice = ref('');
const busy = ref(false);
const undoItems = ref<{key:string; title:string; id:number}[]>([]);
const planDialog = ref<HTMLDialogElement>();
const planning = ref<Task>();
const planDay = ref('');
const editor = ref<Editor | null>(null);
const nextEntity = ref<OpenTarget | null>(null);
const theme = ref(localStorage.getItem('workspace-theme') === 'dark' ? 'dark' : 'light');
const reduced = ref(localStorage.getItem('workspace-motion') === 'reduce');
watch(reduced, value => {
  document.documentElement.dataset.motion = value ? 'reduce' : 'system';
  localStorage.setItem('workspace-motion',document.documentElement.dataset.motion);
}, {immediate:true});
const quickTitle = ref('');
const query = ref('');
const filter = ref<'all' | 'active' | 'overdue' | TaskStatus>('all');
watch([query,filter],()=>{taskPage.value=1;});
const reminderFilter = ref<'all' | 'pending' | 'history'>('all');
const reminderPage = ref(1);
const reminderFocus = ref(0);
watch(reminderFilter,()=>{reminderPage.value=1; reminderFocus.value=0;});
watch(inboxKind,()=>{if(page.value==='inbox'){query.value='';filter.value='all';taskPage.value=1;}});
let timer: ReturnType<typeof setInterval>;
let noticeTimer: ReturnType<typeof setTimeout>;
let revision = 0;
const unsubscribers: (() => void)[] = [];

watch(theme, (value) => {
  document.documentElement.dataset.theme = value;
  localStorage.setItem('workspace-theme', value);
}, { immediate: true });

watch(editor, (value) => {
  if (value || !nextEntity.value) return;
  const entity = nextEntity.value;
  nextEntity.value = null;
  void openEntity(entity);
});

const inboxTasks = computed(() => data.value.tasks.filter((task) => task.inbox));
const inboxCount = computed(()=>inboxTasks.value.length+data.value.ideas.length);
const visibleIdeas = computed(()=>{
  const term=query.value.trim().toLowerCase();
  return term ? data.value.ideas.filter(idea=>(idea.title+'\n'+idea.details).toLowerCase().includes(term)) : data.value.ideas;
});
const unread = computed(() => data.value.reminders.filter((item) => item.readAt === null &&
  item.status !== 'pending' && item.status !== 'sending' && item.status !== 'cancelled').length);
const week = computed(() => weekAgenda(today.value, data.value.events, schedule.value));
const todayAgenda = computed(() => week.value.find(date => date.day === today.value)!.items);
const todayTasks = computed(() => data.value.tasks.filter((task) => {
  const flags = taskFlags(task, today.value);
  return flags.planned || flags.due;
}));
const completedToday = computed(() => data.value.tasks.filter((task) => task.completedAt !== null &&
  localDay(new Date(task.completedAt)) === today.value).length);
const overdue = computed(() => data.value.tasks.filter((task) => taskFlags(task, today.value).overdue));
const upcomingEnd = computed(() => addDays(today.value, 7));
const upcoming = computed(() => data.value.tasks.filter((task) => {
  return (task.status === 'todo' || task.status === 'doing') && task.dueDate &&
    task.dueDate > today.value && task.dueDate <= upcomingEnd.value;
}).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)));

const groups = computed(() => {
  const result = [
    { label: '逾期', tasks: [] as Task[] },
    { label: '待重新安排', tasks: [] as Task[] },
    { label: '今天计划与截止', tasks: [] as Task[] },
  ];
  for (const task of data.value.tasks) {
    const flags = taskFlags(task, today.value);
    if (flags.overdue) result[0].tasks.push(task);
    else if (flags.missed) result[1].tasks.push(task);
    else if (flags.planned || flags.due) result[2].tasks.push(task);
  }
  return result.filter((group) => group.tasks.length);
});

const visibleTasks = computed(() => {
  const base = page.value === 'inbox' ? inboxTasks.value : data.value.tasks;
  const term = query.value.trim().toLowerCase();
  return base.filter((task) => {
    if (term && !(task.title + '\n' + task.details).toLowerCase().includes(term)) return false;
    if (filter.value === 'active') return task.status === 'todo' || task.status === 'doing';
    if (filter.value === 'overdue') return taskFlags(task, today.value).overdue;
    return filter.value === 'all' || filter.value === task.status;
  });
});

const visibleReminders = computed(() => {
  const result = data.value.reminders.filter((item) => reminderFilter.value === 'all' ||
    (reminderFilter.value === 'pending' ? item.status === 'pending' : item.status !== 'pending'));
  return result.sort((a, b) => {
    if (a.status === 'pending' && b.status === 'pending') return a.fireAt - b.fireAt;
    if (a.status === 'pending') return -1;
    if (b.status === 'pending') return 1;
    return b.fireAt - a.fireAt;
  });
});

const longDate = computed(() => new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
}).format(dayDate(today.value)));

async function saveBeforeLeaving() {
  const writer = notesPage.value ?? journalPage.value;
  if (!writer) return true;
  if (!writer.canLeave() || !await writer.flush()) return false;
  if (notesPage.value) reading.value = notesPage.value.capture();
  return true;
}

function switchPage(target:Page, nextFilter:typeof filter.value = 'all') {
  focusCourse.value = null;
  locate.value = 0;
  taskPage.value = 1;
  if (target === 'calendar' && page.value !== target) calendarDay.value = today.value;
  page.value = target;
  filter.value = nextFilter;
  query.value = '';
}

async function navigate(target: Page, nextFilter: typeof filter.value = 'all') {
  if (busy.value) return false;
  if ((notesPage.value || journalPage.value) && target !== page.value) {
    busy.value = true;
    try { if (!await saveBeforeLeaving()) return false; }
    finally { busy.value = false; }
  }
  switchPage(target,nextFilter);
  if (target === 'settings') await refresh();
  return true;
}

async function jump(dest:Destination, term='') {
  searching.value = false;
  const session = settings.value?.session;
  if (!session || busy.value) return;
  const missing = '找不到此记录，请重新搜索。';
  const {kind,id} = dest;
  busy.value = true;
  error.value = '';
  try {
    if (!await saveBeforeLeaving() || session!==settings.value?.session) return;
    if (kind==='note') {
      const note = await window.workspace.request('note',id,session);
      if (session!==settings.value?.session) return;
      if (!note.ok) throw new Error(note.message);
      reading.value = { id, revision:note.value.revision, query:'', folderId:'all', mode:'编辑',
        page:1, listTop:0, top:0, previewTop:0,start:0,end:0,match:term };
      studyKey.value++;
      switchPage('notes');
    } else if (kind==='course') {
      const result = await window.workspace.request('timetable',undefined,session);
      if (session!==settings.value?.session) return;
      if (!result.ok) throw new Error(result.message);
      const course = result.value.courses.find(c=>c.id===id);
      if (!course || !dest.day || !lessonsOn(result.value,dest.day).some(c=>c.id===id)) throw new Error(missing);
      schedule.value = result.value;
      switchPage('timetable');
      focusCourse.value = {course,day:dest.day};
      studyKey.value++;
    } else {
      const result = await window.workspace.request('snapshot',undefined,session);
      if (session!==settings.value?.session) return;
      if (!result.ok) throw new Error(result.message);
      data.value = result.value;
      if (kind==='event') {
        const event = result.value.events.find(e=>e.id===id);
        if (!event) throw new Error(missing);
        switchPage('calendar');
        calendarDay.value = event.allDay ? event.startDate : localDay(new Date(event.startsAt));
        editEvent(event);
      } else {
        const index = result.value.tasks.findIndex(t=>t.id===id);
        if (index<0) throw new Error(missing);
        switchPage('tasks');
        await nextTick();
        taskPage.value = Math.floor(index/50)+1;
        locate.value = id;
        busy.value = false;
        await nextTick();
        const row = document.getElementById('task-'+id);
        row?.scrollIntoView({block:'center'});
        row?.querySelector<HTMLButtonElement>('button.task-content')?.focus({preventScroll:true});
      }
    }
  } catch(cause) {
    if (session===settings.value?.session) error.value=(cause as Error).message;
  } finally {
    busy.value = false;
  }
}

function showCourse(course: Course, day: string) {
  navigate('timetable');
  focusCourse.value = { course, day };
}

function openAgendaItem(item: AgendaItem, day: string) {
  if ('allDay' in item) editEvent(item);
  else showCourse(item, day);
}

function showCalendarDay(day: string) {
  switchPage('calendar');
  calendarDay.value = day;
}

function scrollToTasks() {
  document.getElementById('today-tasks')?.scrollIntoView({ block: 'nearest' });
}

function inform(message: string) {
  notice.value = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.value = ''; }, 5500);
}

async function refresh() {
  const current = ++revision;
  try {
    const state = await window.workspace.request('settings', undefined);
    if (!state.ok) throw new Error(state.message);
    if (current !== revision) return;
    if (state.value.session !== settings.value?.session) {
      schedule.value = { terms: [], courses: [], stamp:'' };
      scheduleSession = null;
      reading.value = null;
      searching.value = false;
      repeats.value = false;
      captureDialog.value?.close();
      captureTitle.value='';
      locate.value = 0;
      taskPage.value = 1;
      undoItems.value = [];
      planDialog.value?.close();
      planning.value = undefined;
      focusCourse.value = null;
      data.value = { tasks: [], events: [], reminders: [], ideas: [] };
      inboxKind.value=captureKind.value='task';
      reminderFocus.value=0;
      reminderPage.value=1;
      reminderFilter.value='all';
      quickTitle.value = query.value = '';
      nextEntity.value = null;
      editor.value = null;
      calendarDay.value = today.value;
    }
    settings.value = state.value;
    if (!state.value.directory) {
      data.value = { tasks: [], events: [], reminders: [], ideas: [] };
      return;
    }
    const [next, timetable] = await Promise.all([
      window.workspace.request('snapshot', undefined),
      state.value.session !== scheduleSession ? window.workspace.request('timetable', undefined) : null,
    ]);
    if (current !== revision) return;
    if (timetable?.ok) {
      schedule.value = timetable.value;
      scheduleSession = state.value.session;
    } else if (timetable) error.value = timetable.message;
    if (next.ok) data.value = next.value;
    else if (!busy.value) error.value = next.message;
  } catch (failure) {
    if (current === revision) error.value = failure instanceof Error ? failure.message : '无法加载工作区。';
  }
}

async function run<K extends keyof Requests>(
  key: K, input: Requests[K]['input'], success?: (value: Requests[K]['output']) => string | null | void,
) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const result = await window.workspace.request(key, input, settings.value?.session);
    if (!result.ok) {
      error.value = result.message;
      if (key === 'restore' || key === 'login' || key==='hotkey' || key==='autoBackup') await refresh();
      return;
    }
    const message = success?.(result.value);
    if (message) inform(message);
    await refresh();
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '操作失败，请重试。';
  } finally {
    busy.value = false;
  }
}

function newTask(inbox = false, planned = false) {
  editor.value = { kind: 'task', value: null, inbox, planDate: planned ? today.value : null };
}

function convertToTask(source:TaskSource) {
  editor.value={kind:'task',value:null,inbox:false,planDate:null,source};
}

async function showReminder(id:number) {
  const session=settings.value?.session;
  if (!session || !await navigate('reminders')) return;
  reminderFilter.value='all';
  await refresh();
  if (session!==settings.value?.session) return;
  const index=visibleReminders.value.findIndex(item=>item.id===id);
  if (index<0) return;
  reminderPage.value=Math.floor(index/50)+1;
  reminderFocus.value=id;
  await nextTick();
  document.getElementById('reminder-'+id)?.focus();
}

function editorSaved(message:string,target?:{kind:'task'|'reminder';id:number}) {
  editor.value=null;
  inform(message);
  if (target?.kind==='task') void jump({kind:'task',id:target.id});
  else if (target) void showReminder(target.id);
  else void refresh();
}

function editTask(task: Task) {
  editor.value = { kind: 'task', value: task, inbox: task.inbox, planDate: task.planDate };
}

function editEvent(event: CalendarEvent) {
  editor.value = { kind: 'event', value: event, day: today.value };
}

function newEvent(day = today.value) {
  editor.value = { kind: 'event', value: null, day };
}

async function openEntity(entity: OpenTarget) {
  if (busy.value || document.querySelector('.update-dialog[open]')) return;
  if (editor.value) {
    nextEntity.value = entity;
    return;
  }
  if (entity.kind==='reminder') return showReminder(entity.id);
  await refresh();
  const match = entity.kind === 'task'
    ? data.value.tasks.find((item) => item.id === entity.id)
    : data.value.events.find((item) => item.id === entity.id);
  if (!match) return;
  if ('status' in match) editTask(match);
  else editEvent(match);
}

function pickPlan(task:Task) {
  planning.value = task;
  planDay.value = task.planDate ?? today.value;
  error.value = '';
  planDialog.value?.showModal();
}
function setPlan(day:string|null) {
  if (!planning.value) return;
  const id = planning.value.id;
  void run('planTask',{id,day},()=>{
    undoItems.value = undoItems.value.filter(item=>item.id !== id);
    planDialog.value?.close();
    return day ? '计划日已改为 '+day : '已清空计划日';
  });
}
function dismiss(key:string) {
  undoItems.value = undoItems.value.filter(item=>item.key !== key);
}
function toggleTask(task: Task) {
  if (task.status === 'done') {
    void run('statusTask',{id:task.id,status:'todo'},()=>{
      undoItems.value = undoItems.value.filter(item=>item.id!==task.id);
      return '待办已重新打开';
    });
  } else {
    void run('completeTask',task.id,key=>{ undoItems.value.push({key,title:task.title,id:task.id}); });
  }
}

function quickAdd(popup=false) {
  const title = popup?captureTitle:quickTitle;
  if (!title.value.trim()) return;
  const kind=popup?captureKind.value:inboxKind.value;
  function saved() {
    title.value='';
    inboxKind.value=kind;
    if (popup) captureDialog.value?.close();
    else { query.value=''; filter.value='all'; taskPage.value=1; }
    return kind==='idea'?'已加入收集箱 · 灵感':'已加入收集箱';
  }
  if (kind==='idea') {
    void run('saveIdea',{id:null,title:title.value,details:''},saved);
    return;
  }
  void run('saveTask', {
    id: null, reminderAt: null,
    task: {
      title: title.value, details: '', priority: 'normal', status: 'todo',
      planDate: null, dueDate: null, inbox: true,
    },
  }, saved);
}

function readReminder(item: Reminder) {
  void run('readReminder', { id: item.id, read: item.readAt === null });
}

async function setPreference(key:'login'|'hotkey'|'autoBackup', event:Event) {
  const toggle = event.target as HTMLInputElement;
  await run(key,toggle.checked);
  if (settings.value) toggle.checked = settings.value[key];
}

function chooseWorkspace() {
  const previous = settings.value?.directory;
  void run('choose', undefined, (state) => {
    if (state.directory && state.directory !== previous) return '工作区已打开';
  });
}

function keyboard(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || event.repeat || event.metaKey || event.shiftKey || event.altKey ||
      !event.ctrlKey || !settings.value?.session || editor.value || busy.value || document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  if (key === 'k') {
    event.preventDefault();
    searching.value = true;
  }
  if (key === 's' && (notesPage.value || journalPage.value)) {
    event.preventDefault();
    void (notesPage.value ?? journalPage.value)?.flush();
  }
  if (key === 'n') {
    event.preventDefault();
    if (page.value === 'notes') notesPage.value?.create();
    else if (page.value === 'projects') projectsPage.value?.create();
    else if (page.value === 'timetable') timetablePage.value?.create();
    else if (page.value === 'calendar') newEvent(calendarDay.value);
    else if (page.value === 'reminders') editor.value = { kind: 'reminder' };
    else if (showingIdeas.value) editor.value={kind:'idea',value:null};
    else newTask(page.value === 'inbox', page.value === 'home');
  }
}

function refreshOnFocus() {
  resetDateFormats();
  today.value = localDay();
  if (page.value === 'settings' && !busy.value && !document.querySelector('dialog[open]')) void refresh();
}
onMounted(() => {
  if (!window.workspace) {
    error.value = '请从 Windows 桌面应用打开工作台。';
    return;
  }
  unsubscribers.push(window.workspace.onChanged(() => { void refresh(); }),
    window.workspace.onCapture(capture),
    window.workspace.onOpenEntity((item) => { void openEntity(item); }));
  timer = setInterval(() => { today.value = localDay(); }, 15_000);
  window.addEventListener('keydown', keyboard);
  window.addEventListener('focus', refreshOnFocus);
  void refresh().then(async()=>{
    await nextTick();
    await window.workspace.request('windowReady',undefined);
  });
});
onUnmounted(() => {
  clearInterval(timer);
  clearTimeout(noticeTimer);
  for (const unsubscribe of unsubscribers) unsubscribe();
  window.removeEventListener('keydown', keyboard);
  window.removeEventListener('focus', refreshOnFocus);
});
</script>

<template>
  <div class="app-shell" :class="{ onboarding: !settings?.directory, collapsed: collapsed && settings?.directory }" :inert="busy" :aria-busy="busy">
    <aside v-if="settings?.directory" class="sidebar" aria-label="工作台导航">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"></span>
        <div><strong>Personal Workspace</strong><small>个人工作台</small></div>
      </div>
      <nav>
        <button v-for="item in nav" :key="item.key" class="nav-item" :class="{ current: page === item.key }"
          :aria-current="page === item.key ? 'page' : undefined" :disabled="!settings?.directory"
          :aria-label="item.label" :aria-description="item.key==='inbox'?inboxCount+' 条记录':item.key==='reminders'?unread+' 条未读':undefined"
          :data-label="item.label" :title="item.label" @click="navigate(item.key)">
          <component :is="item.icon" :size="18" />
          <span>{{ item.label }}</span>
          <span v-if="item.key === 'inbox' && inboxCount" class="nav-count">{{ inboxCount }}</span>
          <span v-if="item.key === 'reminders' && unread" class="nav-count unread">{{ unread }}</span>
        </button>
      </nav>
      <div class="sidebar-bottom">
        <button class="nav-item" :class="{ current: page === 'settings' }" :disabled="!settings?.directory"
          data-label="设置" aria-label="设置" :aria-current="page === 'settings' ? 'page' : undefined" @click="navigate('settings')">
          <Gear :size="18" /><span>设置</span>
        </button>
        <div class="workspace-indicator"><span></span> 本地工作区</div>
      </div>
    </aside>

    <div class="main-shell">
      <div class="topbar">
        <div v-if="settings?.directory" class="breadcrumb">
          <button class="icon-button" :aria-expanded="!collapsed" :aria-label="collapsed?'展开侧栏':'收起侧栏'"
            :title="collapsed?'展开侧栏':'收起侧栏'" @click="foldSidebar">
            <PanelLeftOpen v-if="collapsed" :size="18"/><PanelLeftClose v-else :size="18"/>
          </button>
          <span>工作区</span><span class="slash">/</span><strong>{{ headings[page] }}</strong>
        </div>
        <div v-else class="brand"><span class="brand-mark" aria-hidden="true"></span><strong>Personal Workspace</strong></div>
        <div class="top-actions">
          <button v-if="settings?.session" class="button small quiet" :title="settings.hotkey?'快速记录 Ctrl+Shift+Space':'快速记录'"
            @click="capture"><Plus :size="16"/>快速记录</button>
          <button v-if="settings?.session" class="button small secondary open-search" aria-label="搜索工作区"
            title="搜索工作区 Ctrl+K" @click="searching=true"><Search :size="15"/>搜索工作区 <kbd>Ctrl K</kbd></button>
          <button v-if="settings?.directory" class="icon-button bell-button" aria-label="打开提醒中心" @click="navigate('reminders')">
            <Bell :size="19" /><span v-if="unread" class="notification-dot"></span>
          </button>
          <button class="icon-button" :aria-label="theme === 'dark' ? '切换浅色' : '切换深色'"
            @click="theme = theme === 'dark' ? 'light' : 'dark'">
            <Sun v-if="theme === 'dark'" :size="19" /><Moon v-else :size="19" />
          </button>
        </div>
      </div>
      <main class="content" :key="page">
        <div v-if="error" class="alert" role="alert">
          <CircleAlert :size="18" /><span>{{ error }}</span>
          <button class="icon-button" aria-label="关闭错误提示" @click="error = ''"><X :size="17" /></button>
        </div>
        <section v-if="!settings" class="setup panel">
          <span class="feature-icon accent"><HardDrive :size="27" /></span>
          <h1>正在打开工作台</h1>
        </section>
        <section v-else-if="!settings.directory" class="setup welcome panel">
          <div class="welcome-art" aria-hidden="true">
            <span class="brand-mark"></span>
            <strong>Personal<br>Workspace</strong>
            <ContourField />
            <span class="art-caption">个人工作台</span>
          </div>
          <div class="welcome-copy">
            <h1>选择你的工作区</h1>
            <p>将待办、日程和提醒保存到你指定的本地目录。可以选择空目录，也可以重新打开已有的工作区。</p>
            <p v-if="settings.issue" class="inline-error" role="alert">{{ settings.issue }}</p>
            <label class="check-field login-choice">
              <input type="checkbox" :checked="settings.login" :disabled="busy"
                @change="setPreference('login',$event)">
              登录 Windows 后从托盘启动
            </label>
            <div class="setup-actions">
              <button class="button primary" :disabled="busy" @click="chooseWorkspace"><FolderOpen :size="18" /> 选择工作区目录</button>
              <button class="button secondary" :disabled="busy"
                @click="run('restore', 'new', (value) => value && '工作区已恢复')">
                从备份恢复
              </button>
            </div>
          </div>
        </section>
        <template v-else>
          <div v-if="settings.issue" class="alert" role="alert">{{ settings.issue }}</div>
          <header class="page-head" :class="{ overview: page === 'home' }">
            <ContourField v-if="page === 'home'" />
            <div>
              <p v-if="page === 'home'" class="page-date"><CalendarDays :size="15" /> {{ longDate }}</p>
              <h1>{{ headings[page] }}</h1>
            </div>
            <button v-if="page === 'calendar'" class="button primary" @click="newEvent(calendarDay)"><Plus :size="18" />新建日程</button>
            <button v-else-if="page === 'reminders'" class="button primary" @click="editor = { kind: 'reminder' }">
              <Plus :size="18" />新建提醒
            </button>
            <button v-else-if="showingIdeas" class="button primary" title="新建灵感 Ctrl+N" @click="editor={kind:'idea',value:null}">
              <Plus :size="18"/>新建灵感
            </button>
            <div v-else-if="page === 'home' || page === 'tasks' || page === 'inbox'" class="study-row">
              <button v-if="page==='tasks'" class="button secondary" @click="repeats=true"><Repeat2 :size="16"/>重复任务</button>
              <button class="button primary" title="新建待办 Ctrl+N" @click="newTask(page === 'inbox', page === 'home')">
                <Plus :size="18" />新建待办
              </button>
            </div>
          </header>

          <template v-if="page === 'home'">
            <div class="stats">
              <button class="stat" @click="scrollToTasks">
                <span class="feature-icon accent"><ListTodo :size="19" /></span>
                <span class="stat-label">今日待办</span><strong>{{ todayTasks.length }}</strong>
              </button>
              <div class="stat">
                <span class="feature-icon success"><Check :size="19" /></span>
                <span class="stat-label">今日完成</span><strong>{{ completedToday }}</strong>
              </div>
              <button class="stat" @click="navigate('calendar')">
                <span class="feature-icon event"><CalendarDays :size="19" /></span>
                <span class="stat-label">今日日程</span><strong>{{ todayAgenda.length }}</strong>
              </button>
              <button class="stat" @click="navigate('tasks', 'overdue')">
                <span class="feature-icon danger"><Clock3 :size="19" /></span>
                <span class="stat-label">待处理逾期</span><strong>{{ overdue.length }}</strong>
              </button>
            </div>
            <WeekAgenda :week="week" :today="today" @open="openAgendaItem" @calendar="showCalendarDay" @create="newEvent" />
            <div class="dashboard">
              <section id="today-tasks" class="panel dashboard-tasks">
                <div class="panel-head">
                  <h2>任务概览</h2>
                  <button class="text-button" @click="navigate('tasks')">所有待办 <ArrowRight :size="15" /></button>
                </div>
                <div v-if="groups.length" class="sections">
                  <section v-for="group in groups" :key="group.label" class="task-section">
                    <h3>{{ group.label }} <span>{{ group.tasks.length }}</span></h3>
                    <PagedRows :rows="group.tasks" v-slot="{ items }">
                      <TaskRow v-for="task in items" :key="task.id" :task="task" :today="today" :disabled="busy"
                        @edit="editTask" @toggle="toggleTask" @plan="pickPlan" />
                    </PagedRows>
                  </section>
                </div>
                <div v-else class="empty dashboard-empty">
                  <span class="feature-icon accent"><ListTodo :size="25" /></span>
                  <h3>今天还没有待办</h3>
                  <p>创建一个待办，或者先把临时事项放进收集箱。</p>
                  <button class="button secondary small" @click="newTask(false, true)"><Plus :size="16" />安排待办</button>
                </div>
              </section>
              <div class="dashboard-side">
                <section class="panel">
                  <div class="panel-head">
                    <h2>今日日程</h2>
                    <button class="icon-button bordered" aria-label="新建今日日程" @click="newEvent()"><Plus :size="17" /></button>
                  </div>
                  <div v-if="todayAgenda.length" class="timeline">
                    <button v-for="item in todayAgenda" :key="agendaKey(item)"
                      class="timeline-row" @click="openAgendaItem(item, today)">
                      <span v-if="'allDay' in item" class="timeline-point"></span>
                      <GraduationCap v-else :size="16" />
                      <span><strong>{{ item.title }}</strong><small>{{ agendaLabel(item, today) }}</small></span>
                      <ArrowUpRight :size="15" />
                    </button>
                  </div>
                  <div v-else class="empty compact"><CalendarDays :size="23" /><p>今天没有日程</p></div>
                </section>
                <section class="panel">
                  <div class="panel-head"><h2>即将截止</h2><span class="tag">未来 7 天</span></div>
                  <div v-if="upcoming.length" class="upcoming">
                    <button v-for="task in upcoming" :key="task.id" @click="editTask(task)">
                      <strong>{{ task.title }}</strong><span>{{ dayLabel(task.dueDate!) }}</span>
                    </button>
                  </div>
                  <div v-else class="empty compact"><Clock3 :size="23" /><p>暂无即将截止的任务</p></div>
                </section>
              </div>
            </div>
          </template>

          <template v-else-if="page === 'tasks' || page === 'inbox'">
            <form v-if="page === 'inbox'" class="quick-add panel" @submit.prevent="quickAdd()">
              <InboxSwitch v-model="inboxKind" :tasks="inboxTasks.length" :ideas="data.ideas.length"/>
              <input v-model="quickTitle" maxlength="200" :aria-label="showingIdeas?'快速收集灵感':'快速收集待办'"
                :placeholder="showingIdeas?'随手记下一个想法':'记录一件稍后整理的事'">
              <button class="button primary" type="submit" :disabled="!quickTitle.trim() || busy"><Plus :size="17" />收集</button>
            </form>
            <section v-if="showingIdeas" class="panel">
              <div class="panel-head list-filter">
                <label class="search"><Search :size="17"/><input v-model="query" aria-label="搜索灵感" placeholder="搜索灵感和备注"></label>
                <span class="study-hint">需要行动时，再转为待办或提醒</span>
              </div>
              <div class="list-body">
                <PagedRows :rows="visibleIdeas" v-model:page="taskPage" v-slot="{ items }">
                  <div v-for="idea in items" :key="idea.id" class="idea-row">
                    <span class="feature-icon warning"><Lightbulb :size="17"/></span>
                    <button class="idea-content" :aria-label="idea.title" @click="editor={kind:'idea',value:idea}">
                      <strong>{{ idea.title }}</strong><span v-if="idea.details">{{ idea.details }}</span>
                    </button>
                    <button class="button small secondary" @click="convertToTask({kind:'idea',value:idea})"><ListTodo :size="15"/>转为待办</button>
                    <button class="button small quiet" @click="editor={kind:'reminder',idea}"><Bell :size="15"/>转为提醒</button>
                  </div>
                </PagedRows>
                <div v-if="!visibleIdeas.length" class="empty">
                  <span class="feature-icon warning"><Lightbulb :size="25"/></span>
                  <h3>{{ query?'没有匹配的灵感':'还没有灵感' }}</h3>
                  <p v-if="!query">在上方输入想法，或在快速记录中选择「灵感」。</p>
                </div>
              </div>
            </section>
            <section v-else class="panel">
              <div class="panel-head list-filter">
                <label class="search"><Search :size="17" /><input v-model="query" aria-label="搜索待办" placeholder="搜索待办"></label>
                <select v-model="filter" aria-label="按状态筛选">
                  <option value="all">所有状态</option><option value="active">未完成</option><option value="overdue">已逾期</option>
                  <option v-for="(label, key) in statusLabels" :key="key" :value="key">{{ label }}</option>
                </select>
              </div>
              <div class="list-body">
                <PagedRows :rows="visibleTasks" v-model:page="taskPage" v-slot="{ items }">
                  <TaskRow v-for="task in items" :key="task.id" :task="task" :today="today" :disabled="busy"
                    :id="'task-'+task.id" :class="{'study-target':locate===task.id}"
                    @edit="editTask" @toggle="toggleTask" @plan="pickPlan" />
                </PagedRows>
                <div v-if="!visibleTasks.length" class="empty">
                  <span class="feature-icon accent"><Inbox v-if="page === 'inbox'" :size="25" /><ListTodo v-else :size="25" /></span>
                  <h3>{{ query || filter !== 'all' ? '没有匹配的待办' : page === 'inbox' ? '收集箱是空的' : '还没有待办' }}</h3>
                </div>
              </div>
            </section>
          </template>

          <JournalPage v-else-if="page === 'journal' && settings.session" :key="settings.session" ref="journalPage"
            :session="settings.session" :today="today" :data="data" :schedule="schedule" />
          <StatisticsPage v-else-if="page === 'statistics'" :today="today" :tasks="data.tasks"/>
          <ProjectsPage v-else-if="page === 'projects' && settings.session" :key="settings.session" ref="projectsPage"
            :session="settings.session" :data="data" @open="jump" />
          <NotesPage v-else-if="page === 'notes' && settings.session" :key="settings.session+studyKey" ref="notesPage" :session="settings.session" :position="reading" />
          <TimetablePage v-else-if="page === 'timetable' && settings.session" :key="settings.session+studyKey" ref="timetablePage"
            v-model="schedule" :today="today" :session="settings.session" :focus="focusCourse" />
          <MonthCalendar v-model:selected="calendarDay" v-else-if="page === 'calendar'" :today="today" :tasks="data.tasks" :events="data.events"
            :schedule="schedule" @course="showCourse"
            @task="editTask" @event="editEvent" @create="newEvent" />

          <section v-else-if="page === 'reminders'" class="panel">
            <div class="panel-head reminder-head">
              <h2>通知记录</h2>
              <select v-model="reminderFilter" aria-label="筛选提醒">
                <option value="all">全部提醒</option><option value="pending">待提醒</option><option value="history">历史记录</option>
              </select>
            </div>
            <div v-if="visibleReminders.length" class="list-body">
              <PagedRows v-model:page="reminderPage" :rows="visibleReminders" v-slot="{ items }">
              <div v-for="item in items" :key="item.id" :id="'reminder-'+item.id" tabindex="-1"
                class="reminder-row" :class="{'study-target':item.id===reminderFocus}">
                <span class="feature-icon" :class="item.status === 'failed' ? 'danger' : item.status === 'missed' ? 'warning' : 'accent'">
                  <Bell :size="17" />
                </span>
                <div class="reminder-copy"><strong>{{ item.title }}</strong>
                  <span v-if="item.standaloneDetails" class="idea-details">{{ item.standaloneDetails }}</span>
                  <span>{{ item.standaloneDetails!==undefined?'独立提醒 · ':'' }}{{ formatTime(item.fireAt) }} · {{ reminderLabels[item.status] }}{{ item.recovered && item.status === 'sent' ? ' · 补发' : '' }}</span>
                </div>
                <button v-if="item.standaloneDetails!==undefined" class="button secondary small" :disabled="busy || item.status==='sending'"
                  @click="convertToTask({kind:'reminder',value:item})"><ListTodo :size="15"/>转为待办</button>
                <button v-if="item.entity" class="button quiet small" @click="openEntity(item.entity)">打开事项</button>
                <button v-if="item.status === 'pending'" class="button quiet small" :disabled="busy"
                  @click="run('cancelReminder', item.id, () => '提醒已取消')">取消提醒</button>
                <button v-else-if="item.status !== 'sending' && item.status !== 'cancelled'" class="button quiet small"
                  :disabled="busy" @click="readReminder(item)">{{ item.readAt ? '标记未读' : '标记已读' }}</button>
              </div>
              </PagedRows>
            </div>
            <div v-else class="empty"><span class="feature-icon accent"><Bell :size="25" /></span><h3>暂无提醒</h3></div>
          </section>

          <div v-else class="settings-grid">
            <section class="panel">
              <div class="panel-head"><h2>工作区</h2><HardDrive :size="19" /></div>
              <div class="settings-body">
                <div class="setting-item"><div><strong>当前目录</strong><p class="path" :title="settings.directory">{{ settings.directory }}</p></div>
                  <button class="button secondary small" :disabled="busy" @click="chooseWorkspace"><Folder :size="16" />选择目录</button>
                </div>
                <div class="setting-item"><div><strong>开机自启动</strong><p>{{ settings.login ? '登录 Windows 后自动在托盘运行，双击桌面图标打开窗口。' : '已关闭。需要时可从桌面或开始菜单打开。' }}</p></div>
                  <label class="switch"><input type="checkbox" aria-label="开机自启动" :disabled="busy" :checked="settings.login"
                    @change="setPreference('login',$event)"><span></span></label>
                </div>
                <div class="setting-item"><div><strong>全局快捷记录</strong><p>在其他应用中按 Ctrl+Shift+Space 打开收集框。工作台需在运行。</p></div>
                  <label class="switch"><input type="checkbox" aria-label="全局快捷记录" :checked="settings.hotkey"
                    @change="setPreference('hotkey',$event)"><span></span></label>
                </div>
                <div class="setting-item"><div><strong>减少动效</strong><p>关闭切页和控件动效。默认跟随系统。</p></div>
                  <label class="switch"><input type="checkbox" aria-label="减少动效" v-model="reduced"><span></span></label>
                </div>
              </div>
            </section>
            <UpdatePanel v-if="settings.session" :session="settings.session" :unsaved="!!(quickTitle.trim() || captureTitle.trim())" />
            <section class="panel">
              <div class="panel-head"><h2>备份与恢复</h2><ArrowDownToLine :size="18" /></div>
              <div class="settings-body">
                <div class="setting-item"><div><strong>每日自动备份</strong>
                  <p>本机打开此工作区时，每天在 automatic-backups 目录保留首次快照。请定期清理并另存到其他磁盘。</p>
                  <p class="path" v-if="settings.lastBackup" :title="settings.lastBackup">{{settings.lastBackup}}</p>
                </div>
                  <label class="switch"><input type="checkbox" aria-label="每日自动备份" :checked="settings.autoBackup"
                    @change="setPreference('autoBackup',$event)"><span></span></label>
                </div>
                <div class="setting-item"><div><strong>保存备份</strong><p>将当前工作区导出为 .pwsbackup 文件。</p></div>
                  <button class="button secondary small" :disabled="busy" @click="run('backup', undefined, (path) => path && '备份已保存：' + path)">保存备份</button>
                </div>
                <div class="setting-item"><div><strong>恢复到新目录</strong><p>恢复成功后打开新目录，原工作区仍可打开。</p></div>
                  <button class="button secondary small" :disabled="busy" @click="run('restore', 'new', (value) => value && '工作区已恢复')">恢复到新目录</button>
                </div>
                <div class="setting-item"><div><strong>替换当前工作区</strong><p>确认后先保存保护备份，再替换业务数据。</p></div>
                  <button class="button secondary small danger-text" :disabled="busy" @click="run('restore', 'replace', (value) => value && '工作区已替换，已保存保护备份')">替换当前工作区</button>
                </div>
              </div>
            </section>
          </div>
        </template>
      </main>
    </div>
  </div>
  <div v-if="notice" class="toast" role="status"><Check :size="17" /> {{ notice }}</div>
  <WorkspaceSearch v-if="searching && settings?.session" :commands="commands" :session="settings.session"
    @close="searching=false" @pick="jump" @execute="execute"/>
  <dialog ref="captureDialog" class="editor" aria-label="快速记录" :inert="busy">
    <form class="editor-form" @submit.prevent="quickAdd(true)">
      <header class="editor-head"><Inbox :size="18"/><h2>快速记录</h2>
        <button type="button" class="icon-button" aria-label="关闭记录" @click="captureDialog?.close()"><X :size="16"/></button>
      </header>
      <div class="editor-body">
        <InboxSwitch v-model="captureKind"/>
        <input v-model="captureTitle" maxlength="200" required autofocus aria-label="记录内容" :placeholder="captureKind==='idea'?'记下一个想法':'记下一件待办'">
        <span class="study-hint">{{ captureKind==='idea'?'保存至收集箱的灵感栏，不计入待办。':'保存至收集箱，之后可安排日期。' }}</span>
        <p v-if="error" class="inline-error" role="alert">{{error}}</p>
      </div>
      <footer class="editor-footer"><span class="spacer study-hint">Enter 保存　 Esc 收起</span>
        <button class="button primary" :disabled="!captureTitle.trim()">加入收集箱</button></footer>
    </form>
  </dialog>
  <RepeatDialog v-if="repeats && settings?.session" :session="settings.session" @close="repeats=false" @changed="refresh"/>
  <div class="undo-stack" :inert="busy">
    <UndoToast v-for="item in undoItems" :key="item.key" :title="item.title"
      @close="dismiss(item.key)" @undo="run('undoTask',item.key,()=>{dismiss(item.key); return '已撤销完成';})"/>
  </div>
  <dialog ref="planDialog" class="editor plan-dialog" aria-label="安排日期" :inert="busy" @close="planning=undefined">
    <form v-if="planning" class="editor-form" @submit.prevent="setPlan(planDay)">
      <header class="editor-head"><h2>{{ planning.title }}</h2>
        <button type="button" class="icon-button" aria-label="关闭改期" @click="planDialog?.close()"><X :size="16"/></button>
      </header>
      <div class="editor-body">
        <div class="study-row">
          <button type="button" class="button secondary" @click="setPlan(today)">今天</button>
          <button type="button" class="button secondary" @click="setPlan(addDays(today,1))">明天</button>
          <button type="button" class="button quiet" @click="setPlan(null)">清空计划</button>
        </div>
        <div class="study-row"><input type="date" aria-label="选择计划日" v-model="planDay" required>
          <button class="button primary">确定</button></div>
        <p class="study-hint">截止日 {{ planning.dueDate ?? '未设置' }}，改期后日程和提醒时间保持不变。</p>
        <p v-if="error" class="inline-error" role="alert">{{ error }}</p>
      </div>
    </form>
  </dialog>
  <WorkspaceEditor v-if="editor && settings?.session" :key="settings.session" :session="settings.session" :editor="editor" :snapshot="data" @close="editor = null"
    @saved="editorSaved" />
</template>
