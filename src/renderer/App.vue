<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, Bell, BookOpen, CalendarDays, Check, CircleAlert, Clock3, Folder,
  FolderOpen, GraduationCap, HardDrive, Inbox, LayoutGrid, ListTodo, Moon, Plus, Search, Settings as Gear, Sun, X,
} from 'lucide-vue-next';
import type { CalendarEvent, EntityRef, Reminder, Requests, Settings, Snapshot, Task, TaskStatus } from '../shared/model';
import { addDays, dayDate, formatTime, localDay, onDay, resetDateFormats, taskFlags } from '../shared/dates';
import { dayLabel, eventLabel, reminderLabels, statusLabels } from './presentation';
import type { Editor } from './editor';
import ContourField from './ContourField.vue';
import TaskRow from './TaskRow.vue';
import PagedRows from './PagedRows.vue';
import MonthCalendar from './MonthCalendar.vue';
import WorkspaceEditor from './WorkspaceEditor.vue';
import TimetablePage from './TimetablePage.vue';
import NotesPage from './NotesPage.vue';
import { lessonsOn, type Course, type Timetable } from '../shared/timetable';

const nav = [
  { key: 'home', label: '工作台', icon: LayoutGrid },
  { key: 'inbox', label: '收集箱', icon: Inbox },
  { key: 'tasks', label: '待办事项', icon: ListTodo },
  { key: 'calendar', label: '月历', icon: CalendarDays },
  { key: 'reminders', label: '提醒', icon: Bell },
  { key: 'timetable', label: '课表', icon: GraduationCap },
  { key: 'notes', label: '笔记', icon: BookOpen },
] as const;
type Page = (typeof nav)[number]['key'] | 'settings';
const page = ref<Page>('home');
const headings: Record<Page, string> = {
  timetable: '课表',
  notes: '笔记',
  home: '今日工作台', inbox: '收集箱', tasks: '待办事项', calendar: '月历', reminders: '提醒中心', settings: '设置',
};
const settings = ref<Settings | null>(null);
const data = shallowRef<Snapshot>({ tasks: [], events: [], reminders: [] });
const today = ref(localDay());
const calendarDay = ref(today.value);
const schedule = shallowRef<Timetable>({ terms: [], courses: [], stamp:'' });
const timetablePage = ref<InstanceType<typeof TimetablePage>>();
const notesPage = ref<InstanceType<typeof NotesPage>>();
const focusCourse = ref<{course: Course; day: string} | null>(null);
const todayCourses = computed(() => lessonsOn(schedule.value, today.value));
let scheduleSession: string | null = null;
const error = ref('');
const notice = ref('');
const busy = ref(false);
const editor = ref<Editor | null>(null);
const nextEntity = ref<EntityRef | null>(null);
const theme = ref(localStorage.getItem('workspace-theme') === 'dark' ? 'dark' : 'light');
const reduced = ref(localStorage.getItem('workspace-motion') === 'reduce');
watch(reduced, value => {
  document.documentElement.dataset.motion = value ? 'reduce' : 'system';
  localStorage.setItem('workspace-motion',document.documentElement.dataset.motion);
}, {immediate:true});
const quickTitle = ref('');
const query = ref('');
const filter = ref<'all' | 'active' | 'overdue' | TaskStatus>('all');
const reminderFilter = ref<'all' | 'pending' | 'history'>('all');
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
const unread = computed(() => data.value.reminders.filter((item) => item.readAt === null &&
  item.status !== 'pending' && item.status !== 'sending' && item.status !== 'cancelled').length);
const todayEvents = computed(() => data.value.events.filter((event) => onDay(event, today.value)).sort((a, b) => {
  if (a.allDay) return b.allDay ? a.id - b.id : -1;
  return b.allDay ? 1 : a.startsAt - b.startsAt;
}));
const todayTasks = computed(() => data.value.tasks.filter((task) => {
  const flags = taskFlags(task, today.value);
  return flags.planned || flags.due;
}));
const completedToday = computed(() => data.value.tasks.filter((task) => task.completedAt !== null &&
  localDay(new Date(task.completedAt)) === today.value).length);
const overdue = computed(() => data.value.tasks.filter((task) => taskFlags(task, today.value).overdue));
const weekEnd = computed(() => addDays(today.value, 7));
const upcoming = computed(() => data.value.tasks.filter((task) => {
  return (task.status === 'todo' || task.status === 'doing') && task.dueDate &&
    task.dueDate > today.value && task.dueDate <= weekEnd.value;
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

async function navigate(target: Page, nextFilter: typeof filter.value = 'all') {
  if (notesPage.value && target !== 'notes') {
    if (busy.value || !notesPage.value.canLeave()) return;
    busy.value = true;
    try { if (!await notesPage.value.flush()) return; }
    finally { busy.value = false; }
  }
  focusCourse.value = null;
  if (target === 'calendar' && page.value !== target) calendarDay.value = today.value;
  page.value = target;
  filter.value = nextFilter;
  query.value = '';
}

function showCourse(course: Course, day: string) {
  navigate('timetable');
  focusCourse.value = { course, day };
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
      focusCourse.value = null;
      data.value = { tasks: [], events: [], reminders: [] };
      quickTitle.value = query.value = '';
      nextEntity.value = null;
      editor.value = null;
      calendarDay.value = today.value;
    }
    settings.value = state.value;
    if (!state.value.directory) {
      data.value = { tasks: [], events: [], reminders: [] };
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
      if (key === 'restore' || key === 'login') await refresh();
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

function editTask(task: Task) {
  editor.value = { kind: 'task', value: task, inbox: task.inbox, planDate: task.planDate };
}

function editEvent(event: CalendarEvent) {
  editor.value = { kind: 'event', value: event, day: today.value };
}

function newEvent(day = today.value) {
  editor.value = { kind: 'event', value: null, day };
}

async function openEntity(entity: EntityRef) {
  if (busy.value) return;
  if (editor.value) {
    nextEntity.value = entity;
    return;
  }
  await refresh();
  const match = entity.kind === 'task'
    ? data.value.tasks.find((item) => item.id === entity.id)
    : data.value.events.find((item) => item.id === entity.id);
  if (!match) return;
  if ('status' in match) editTask(match);
  else editEvent(match);
}

function toggleTask(task: Task) {
  const status = task.status === 'done' ? 'todo' : 'done';
  void run('statusTask', { id: task.id, status }, () => status === 'done' ? '已完成待办' : '待办已重新打开');
}

function quickAdd() {
  if (!quickTitle.value.trim()) return;
  void run('saveTask', {
    id: null, reminderAt: null,
    task: {
      title: quickTitle.value, details: '', priority: 'normal', status: 'todo',
      planDate: null, dueDate: null, inbox: true,
    },
  }, () => {
    quickTitle.value = '';
    return '已加入收集箱';
  });
}

function readReminder(item: Reminder) {
  void run('readReminder', { id: item.id, read: item.readAt === null });
}

function chooseWorkspace() {
  const previous = settings.value?.directory;
  void run('choose', undefined, (state) => {
    if (state.directory && state.directory !== previous) return '工作区已打开';
  });
}

function keyboard(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented) return;
  if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'n' && settings.value?.directory && !editor.value && !busy.value) {
    event.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    if (page.value === 'notes') notesPage.value?.create();
    else if (page.value === 'timetable') timetablePage.value?.create();
    else if (page.value === 'calendar') newEvent(calendarDay.value);
    else if (page.value === 'reminders') editor.value = { kind: 'reminder' };
    else newTask(page.value === 'inbox', page.value === 'home');
  }
}

onMounted(() => {
  if (!window.workspace) {
    error.value = '请从 Windows 桌面应用打开工作台。';
    return;
  }
  unsubscribers.push(window.workspace.onChanged(() => { void refresh(); }),
    window.workspace.onOpenEntity((item) => { void openEntity(item); }));
  timer = setInterval(() => { today.value = localDay(); }, 15_000);
  window.addEventListener('keydown', keyboard);
  window.addEventListener('focus', resetDateFormats);
  void refresh();
});
onUnmounted(() => {
  clearInterval(timer);
  clearTimeout(noticeTimer);
  for (const unsubscribe of unsubscribers) unsubscribe();
  window.removeEventListener('keydown', keyboard);
  window.removeEventListener('focus', resetDateFormats);
});
</script>

<template>
  <div class="app-shell" :class="{ onboarding: !settings?.directory }" :inert="busy" :aria-busy="busy">
    <aside v-if="settings?.directory" class="sidebar" aria-label="工作台导航">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"></span>
        <div><strong>Personal Workspace</strong><small>个人工作台</small></div>
      </div>
      <nav>
        <button v-for="item in nav" :key="item.key" class="nav-item" :class="{ current: page === item.key }"
          :aria-current="page === item.key ? 'page' : undefined" :disabled="!settings?.directory"
          @click="navigate(item.key)">
          <component :is="item.icon" :size="18" />
          <span>{{ item.label }}</span>
          <span v-if="item.key === 'inbox' && inboxTasks.length" class="nav-count">{{ inboxTasks.length }}</span>
          <span v-if="item.key === 'reminders' && unread" class="nav-count unread">{{ unread }}</span>
        </button>
      </nav>
      <div class="sidebar-bottom">
        <button class="nav-item" :class="{ current: page === 'settings' }" :disabled="!settings?.directory"
          :aria-current="page === 'settings' ? 'page' : undefined" @click="navigate('settings')">
          <Gear :size="18" /><span>设置</span>
        </button>
        <div class="workspace-indicator"><span></span> 本地工作区</div>
      </div>
    </aside>

    <div class="main-shell">
      <div class="topbar">
        <div v-if="settings?.directory" class="breadcrumb"><span>工作区</span><span class="slash">/</span><strong>{{ headings[page] }}</strong></div>
        <div v-else class="brand"><span class="brand-mark" aria-hidden="true"></span><strong>Personal Workspace</strong></div>
        <div class="top-actions">
          <button v-if="settings?.directory" class="icon-button bell-button" aria-label="打开提醒中心" @click="navigate('reminders')">
            <Bell :size="19" /><span v-if="unread" class="notification-dot"></span>
          </button>
          <button class="icon-button" :aria-label="theme === 'dark' ? '切换浅色' : '切换深色'"
            @click="theme = theme === 'dark' ? 'light' : 'dark'">
            <Sun v-if="theme === 'dark'" :size="19" /><Moon v-else :size="19" />
          </button>
        </div>
      </div>
      <main class="content">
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
                @change="run('login', ($event.target as HTMLInputElement).checked)">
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
            <button v-else-if="page === 'home' || page === 'tasks' || page === 'inbox'" class="button primary" @click="newTask(page === 'inbox', page === 'home')">
              <Plus :size="18" />新建待办
            </button>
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
                <span class="stat-label">今日日程</span><strong>{{ todayEvents.length + todayCourses.length }}</strong>
              </button>
              <button class="stat" @click="navigate('tasks', 'overdue')">
                <span class="feature-icon danger"><Clock3 :size="19" /></span>
                <span class="stat-label">待处理逾期</span><strong>{{ overdue.length }}</strong>
              </button>
            </div>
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
                        @edit="editTask" @toggle="toggleTask" />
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
                  <div v-if="todayEvents.length || todayCourses.length" class="timeline">
                    <button v-for="course in todayCourses" :key="'course' + course.id" class="timeline-row" @click="showCourse(course, today)">
                      <GraduationCap :size="16" /><span><strong>{{ course.title }}</strong>
                      <small>{{ course.start }} – {{ course.end }} {{ course.room }}</small></span><ArrowUpRight :size="15" />
                    </button>
                    <button v-for="event in todayEvents" :key="event.id" class="timeline-row" @click="editEvent(event)">
                      <span class="timeline-point"></span>
                      <span><strong>{{ event.title }}</strong><small>{{ eventLabel(event, today) }}</small></span>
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
            <form v-if="page === 'inbox'" class="quick-add panel" @submit.prevent="quickAdd">
              <Inbox :size="20" />
              <input v-model="quickTitle" maxlength="200" aria-label="快速收集待办" placeholder="记录一件稍后整理的事">
              <button class="button primary" type="submit" :disabled="!quickTitle.trim() || busy"><Plus :size="17" />收集</button>
            </form>
            <section class="panel">
              <div class="panel-head list-filter">
                <label class="search"><Search :size="17" /><input v-model="query" aria-label="搜索待办" placeholder="搜索待办"></label>
                <select v-model="filter" aria-label="按状态筛选">
                  <option value="all">所有状态</option><option value="active">未完成</option><option value="overdue">已逾期</option>
                  <option v-for="(label, key) in statusLabels" :key="key" :value="key">{{ label }}</option>
                </select>
              </div>
              <div class="list-body">
                <PagedRows :key="JSON.stringify([page, query, filter])" :rows="visibleTasks" v-slot="{ items }">
                  <TaskRow v-for="task in items" :key="task.id" :task="task" :today="today" :disabled="busy"
                    @edit="editTask" @toggle="toggleTask" />
                </PagedRows>
                <div v-if="!visibleTasks.length" class="empty">
                  <span class="feature-icon accent"><Inbox v-if="page === 'inbox'" :size="25" /><ListTodo v-else :size="25" /></span>
                  <h3>{{ query || filter !== 'all' ? '没有匹配的待办' : page === 'inbox' ? '收集箱是空的' : '还没有待办' }}</h3>
                </div>
              </div>
            </section>
          </template>

          <NotesPage v-else-if="page === 'notes' && settings.session" :key="settings.session" ref="notesPage" :session="settings.session" />
          <TimetablePage v-else-if="page === 'timetable' && settings.session" :key="settings.session" ref="timetablePage"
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
              <PagedRows :key="reminderFilter" :rows="visibleReminders" v-slot="{ items }">
              <div v-for="item in items" :key="item.id" class="reminder-row">
                <span class="feature-icon" :class="item.status === 'failed' ? 'danger' : item.status === 'missed' ? 'warning' : 'accent'">
                  <Bell :size="17" />
                </span>
                <div class="reminder-copy"><strong>{{ item.title }}</strong>
                  <span>{{ formatTime(item.fireAt) }} · {{ reminderLabels[item.status] }}{{ item.recovered && item.status === 'sent' ? ' · 补发' : '' }}</span>
                </div>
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
                <div class="setting-item"><div><strong>登录时启动</strong><p>登录 Windows 后在托盘中检查提醒。</p></div>
                  <label class="switch"><input type="checkbox" aria-label="登录时启动" :disabled="busy" :checked="settings.login"
                    @change="run('login', ($event.target as HTMLInputElement).checked)"><span></span></label>
                </div>
                <div class="setting-item"><div><strong>减少动效</strong><p>关闭课表切换和控件过渡。默认跟随系统。</p></div>
                  <label class="switch"><input type="checkbox" aria-label="减少动效" v-model="reduced"><span></span></label>
                </div>
              </div>
            </section>
            <section class="panel">
              <div class="panel-head"><h2>备份与恢复</h2><ArrowDownToLine :size="18" /></div>
              <div class="settings-body">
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
  <WorkspaceEditor v-if="editor && settings?.session" :key="settings.session" :session="settings.session" :editor="editor" :snapshot="data" @close="editor = null"
    @saved="(message) => { editor = null; inform(message); refresh(); }" />
</template>
