import type { Term, TermDraft, Course, CourseDraft, Timetable, ScheduleChange, CourseBatch, BatchResult } from './timetable';
import type { NoteList, NoteQuery, NoteDraft, Note, Folder, FolderDraft } from './notes';

export type TaskStatus = 'todo' | 'doing' | 'done' | 'cancelled';
export type Priority = 'low' | 'normal' | 'high';
export type ReminderStatus = 'pending' | 'sending' | 'sent' | 'missed' | 'uncertain' | 'failed' | 'cancelled';
export type EntityRef = { kind: 'task' | 'event'; id: number };
export type OpenTarget = EntityRef | { kind: 'reminder'; id:number };
export type TaskInput = {
  title: string;
  details: string;
  priority: Priority;
  status: TaskStatus;
  inbox: boolean;
  planDate: string | null;
  dueDate: string | null;
};
export type Task = TaskInput & { id: number; completedAt: number | null };
export type Idea = { id: number; title: string; details: string };
export type ConversionSource = { kind: 'idea' | 'reminder'; id: number };

export type EventTiming =
  | { allDay: true; startDate: string; endDate: string }
  | { allDay: false; startsAt: number; endsAt: number };
export type EventInput = {
  title: string;
  details: string;
  taskId: number | null;
} & EventTiming;
export type CalendarEvent = EventInput & { id: number };

export type ReminderInput = { entity: EntityRef; fireAt: number };
export type Reminder = {
  id: number;
  title: string;
  standaloneDetails?: string;
  entity: EntityRef | null;
  fireAt: number;
  status: ReminderStatus;
  recovered: boolean;
  readAt: number | null;
};
export type Snapshot = { tasks: Task[]; events: CalendarEvent[]; reminders: Reminder[] };
export type WorkspaceData = Snapshot & { ideas: Idea[] };
export type Settings = { directory: string | null; session: string | null; login: boolean; issue: string | null;
  autoBackup:boolean; lastBackup:string|null; hotkey:boolean };
export type RestoreMode = 'new' | 'replace';
export type RestoreResult = { directory: string; safetyBackup: string | null };
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };

export type Journal = { day: string; body: string; revision: number };
export type Project = { id:number; title:string; details:string; tasks:number[]; notes:number[];
  events:number[]; progress:{done:number; total:number} };
export type ProjectLink = { project:number; kind:'task'|'note'|'event'; id:number; attach:boolean };
export type Destination = { kind:'task'|'note'|'event'|'course'; id:number; day?:string };
export type SearchHit = Destination & {title:string; detail:string};
export type RepeatDraft = {title:string; details:string; frequency:'daily'|'weekly'|'monthly';
  start:string; end:string|null; due:boolean};
export type RepeatRule = RepeatDraft & {id:number; next:string|null};
export type ReviewEntry = { day: string; excerpt: string };
export type UpdateInfo = {
  current: string;
  canInstall: boolean;
  latest?: string;
};
export type UpdateProgress = {
  phase: 'verifying' | 'downloading' | 'backup' | 'installing';
  percent: number;
};
export interface Requests {
  windowReady: { input: undefined; output: void };
  updateInfo: { input: undefined; output: UpdateInfo };
  checkUpdate: { input: undefined; output: UpdateInfo };
  installUpdate: { input: string; output: void };
  cancelUpdate: { input: undefined; output: void };
  hotkey: {input:boolean; output:void};
  autoBackup: {input:boolean; output:void};
  repeatRules: {input:undefined; output:RepeatRule[]};
  addRepeat: {input:RepeatDraft; output:number};
  stopRepeat: {input:number; output:void};
  search: { input: {query:string; limit:number}; output: SearchHit[] };
  projects: { input: undefined; output: Project[] };
  saveProject: { input: {id:number|null; title:string; details:string}; output:number };
  removeProject: { input: number; output:void };
  projectLink: { input: ProjectLink; output:void };
  journal: { input: string; output: Journal };
  saveJournal: { input: Journal; output: Journal };
  review: { input: { from: string; to: string }; output: ReviewEntry[] };
  notes: { input: NoteQuery; output: NoteList };
  note: { input: number; output: Note };
  saveNote: { input: NoteDraft; output: Note };
  deleteNote: { input: Pick<Note, 'id' | 'revision'>; output: void };
  saveFolder: { input: FolderDraft; output: Folder };
  deleteFolder: { input: number; output: void };
  exportNote: { input: number; output: string | null };
  noteState: { input: 'pending' | 'saved' | 'failed'; output: void };
  timetable: { input: undefined; output: Timetable };
  saveTerm: { input: TermDraft; output: Term };
  saveCourse: { input: CourseDraft; output: Course };
  saveSchedule: { input: ScheduleChange; output: Timetable };
  pasteTable: { input: undefined; output: void };
  saveCourses: { input: CourseBatch; output: BatchResult };
  deleteTerm: { input: number; output: void };
  deleteCourse: { input: number; output: void };
  settings: { input: undefined; output: Settings };
  choose: { input: undefined; output: Settings };
  login: { input: boolean; output: Settings };
  snapshot: { input: undefined; output: WorkspaceData };
  saveIdea: { input: {id:number|null; title:string; details:string}; output: Idea };
  deleteIdea: { input: number; output: void };
  saveTask: { input: { id: number | null; task: TaskInput; reminderAt: number | null; source?:ConversionSource }; output: Task };
  statusTask: { input: { id: number; status: TaskStatus }; output: Task };
  planTask: { input: { id: number; day: string | null }; output: Task };
  completeTask: { input: number; output: string };
  undoTask: { input: string; output: Task };
  deleteTask: { input: number; output: void };
  saveEvent: { input: { id: number | null; event: EventInput; reminderAt: number | null }; output: CalendarEvent };
  deleteEvent: { input: number; output: void };
  saveReminder: { input: ReminderInput; output: Reminder };
  saveStandalone: { input: {ideaId:number|null; title:string; details:string; fireAt:number}; output: Reminder };
  cancelReminder: { input: number; output: void };
  readReminder: { input: { id: number; read: boolean }; output: void };
  backup: { input: undefined; output: string | null };
  restore: { input: RestoreMode; output: RestoreResult | null };
}

export interface WorkspaceBridge {
  onUpdate(callback: (progress: UpdateProgress) => void): () => void;
  request<K extends keyof Requests>(key: K, input: Requests[K]['input'], session?: string | null): Promise<Result<Requests[K]['output']>>;
  onChanged(callback: () => void): () => void;
  onCapture(callback: () => void): () => void;
  onFlush(callback: () => void): () => void;
  onOpenEntity(callback: (entity: OpenTarget) => void): () => void;
}
