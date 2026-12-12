export type TaskStatus = 'todo' | 'doing' | 'done' | 'cancelled';
export type Priority = 'low' | 'normal' | 'high';
export type ReminderStatus = 'pending' | 'sending' | 'sent' | 'missed' | 'uncertain' | 'failed' | 'cancelled';
export type EntityRef = { kind: 'task' | 'event'; id: number };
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
  entity: EntityRef | null;
  fireAt: number;
  status: ReminderStatus;
  recovered: boolean;
  readAt: number | null;
};
export type Snapshot = { tasks: Task[]; events: CalendarEvent[]; reminders: Reminder[] };
export type Settings = { directory: string | null; login: boolean; issue: string | null };
export type RestoreMode = 'new' | 'replace';
export type RestoreResult = { directory: string; safetyBackup: string | null };
export type Result<T> = { ok: true; value: T } | { ok: false; message: string };

export interface Requests {
  settings: { input: undefined; output: Settings };
  choose: { input: undefined; output: Settings };
  login: { input: boolean; output: Settings };
  snapshot: { input: undefined; output: Snapshot };
  saveTask: { input: { id: number | null; task: TaskInput; reminderAt: number | null }; output: Task };
  statusTask: { input: { id: number; status: TaskStatus }; output: Task };
  deleteTask: { input: number; output: void };
  saveEvent: { input: { id: number | null; event: EventInput; reminderAt: number | null }; output: CalendarEvent };
  deleteEvent: { input: number; output: void };
  saveReminder: { input: ReminderInput; output: Reminder };
  cancelReminder: { input: number; output: void };
  readReminder: { input: { id: number; read: boolean }; output: void };
  backup: { input: undefined; output: string | null };
  restore: { input: RestoreMode; output: RestoreResult | null };
}

export interface WorkspaceBridge {
  request<K extends keyof Requests>(key: K, input: Requests[K]['input']): Promise<Result<Requests[K]['output']>>;
  onChanged(callback: () => void): () => void;
  onOpenEntity(callback: (entity: EntityRef) => void): () => void;
}
