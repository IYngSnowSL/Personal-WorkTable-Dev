import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type {
  CalendarEvent, EntityRef, Idea, Reminder, ReminderStatus, WorkspaceData, Task, TaskStatus,
} from '../shared/model';
import { transaction } from './database';
import * as check from './validation';
import { School } from './school';
import { Notes } from './notes';
import { Projects } from './projects';
import { search } from './search';
import { Recurring } from './recurring';

type Row = Record<string, SQLOutputValue>;
export const RECOVERY_MS = 72 * 60 * 60 * 1000;

function toTask(row: Row): Task {
  return {
    id: Number(row.id),
    title: String(row.title),
    details: String(row.details),
    priority: row.priority as Task['priority'],
    status: row.status as TaskStatus,
    inbox: row.inbox === 1,
    planDate: row.plan_date as string | null,
    dueDate: row.due_date as string | null,
    completedAt: row.completed_at as number | null,
  };
}

function toIdea(row: Row): Idea {
  return { id:Number(row.id), title:String(row.title), details:String(row.details) };
}

function toEvent(row: Row): CalendarEvent {
  const base = { id: Number(row.id), title: String(row.title), details: String(row.details), taskId: row.task_id as number | null };
  if (row.all_day === 1) return { ...base, allDay: true, startDate: String(row.start_date), endDate: String(row.end_date) };
  return { ...base, allDay: false, startsAt: Number(row.starts_at), endsAt: Number(row.ends_at) };
}

function toReminder(row: Row): Reminder {
  let entity: EntityRef | null = null;
  if (row.task_id !== null) entity = { kind: 'task', id: Number(row.task_id) };
  if (row.event_id !== null) entity = { kind: 'event', id: Number(row.event_id) };
  return {
    id: Number(row.id), title: String(row.title), entity, fireAt: Number(row.fire_at),
    ...(typeof row.standalone_details==='string' && {standaloneDetails:row.standalone_details}),
    status: row.status as ReminderStatus, recovered: row.recovered === 1, readAt: row.read_at as number | null,
  };
}

export class WorkspaceService {
  readonly session = randomUUID();
  private readonly undo = new Map<string,{ task:Task; ids:number[]; expires:number }>();

  private invalidateUndo(id: number) {
    for (const [key, item] of this.undo) {
      if (item.task.id === id || item.expires <= this.now()) this.undo.delete(key);
    }
  }

  readonly school: School;
  readonly notes: Notes;
  readonly projects: Projects;
  readonly recurring: Recurring;

  constructor(readonly db: DatabaseSync, private readonly now: () => number = Date.now) {
    this.school = new School(db, run => this.atomic(run));
    this.notes = new Notes(db, now, run => this.atomic(run));
    this.projects = new Projects(db);
    this.recurring = new Recurring(db,run=>this.atomic(run),task=>this.writeTask(null,task));
  }

  close(): void { this.db.close(); }

  search(input:unknown) { return search(this.db,input); }

  atomic<T>(run: () => T): T { return transaction(this.db, run); }

  snapshot(): WorkspaceData {
    return {
      ideas: this.db.prepare('SELECT * FROM ideas ORDER BY id DESC').all().map(toIdea),
      tasks: this.db.prepare('SELECT * FROM tasks ORDER BY id DESC').all().map(toTask),
      events: this.db.prepare('SELECT * FROM events ORDER BY COALESCE(start_date, starts_at), id').all().map(toEvent),
      reminders: this.db.prepare('SELECT * FROM reminders ORDER BY fire_at DESC, id DESC').all().map(toReminder),
    };
  }

  task(id: number): Task {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
    if (!row) throw new check.InputError('这项待办已经不存在。');
    return toTask(row);
  }

  event(id: number): CalendarEvent {
    const row = this.db.prepare('SELECT * FROM events WHERE id=?').get(id);
    if (!row) throw new check.InputError('这项日程已经不存在。');
    return toEvent(row);
  }

  saveIdea(input: unknown): Idea {
    const row=check.record(input);
    const id=check.nullableId(row.id);
    const title=check.text(row.title,200,'灵感标题',true);
    const details=check.text(row.details,12000,'备注');
    const saved=id===null
      ? this.db.prepare('INSERT INTO ideas(title,details) VALUES(?,?) RETURNING *').get(title,details)
      : this.db.prepare('UPDATE ideas SET title=?,details=? WHERE id=? RETURNING *').get(title,details,id);
    if (!saved) throw new check.InputError('这条灵感已转换或不存在。');
    return toIdea(saved);
  }

  deleteIdea(id: unknown) {
    if (!this.db.prepare('DELETE FROM ideas WHERE id=?').run(check.id(id)).changes) {
      throw new check.InputError('这条灵感已转换或不存在。');
    }
  }

  saveTask(input: unknown): Task {
    const row=check.record(input);
    return this.atomic(()=>{
      const task=this.writeTask(row.id,row.task);
      if (row.source !== undefined) {
        const source=check.record(row.source);
        if (row.id!==null) throw new check.InputError('仅可转换为新待办。');
        if (source.kind==='idea') this.deleteIdea(source.id);
        else if (source.kind==='reminder') {
          if (row.reminderAt!==null || task.status==='done' || task.status==='cancelled') {
            throw new check.InputError('请保留原提醒并选择未完成的待办状态。');
          }
          const changed=this.db.prepare(`UPDATE reminders SET task_id=?, standalone_details=NULL,
            title=CASE WHEN status='pending' THEN ? ELSE title END
            WHERE id=? AND standalone_details IS NOT NULL AND status<>'sending'`)
            .run(task.id,task.title,check.id(source.id)).changes;
          if (!changed) throw new check.InputError('独立提醒正在发送、已转换或不存在。');
        } else throw new check.InputError('转换来源无效。');
      }
      if (row.reminderAt!==null) this.writeReminder({kind:'task',id:task.id},row.reminderAt);
      return task;
    });
  }

  saveStandalone(input: unknown): Reminder {
    const row=check.record(input);
    const title=check.text(row.title,200,'提醒标题',true);
    const details=check.text(row.details,12000,'备注');
    const fireAt=check.timestamp(row.fireAt);
    return this.atomic(()=>{
      if (row.ideaId!==null) this.deleteIdea(row.ideaId);
      const saved=this.db.prepare('INSERT INTO reminders(title,standalone_details,fire_at) VALUES(?,?,?) RETURNING *')
        .get(title,details,fireAt);
      return toReminder(saved!);
    });
  }

  writeTask(rawId: unknown, input: unknown): Task {
    const id = check.nullableId(rawId);
    const task = check.task(input);
    const original = id === null ? null : this.task(id);
    const completedAt = task.status === 'done' ? original?.completedAt ?? this.now() : null;
    const values = [task.title, task.details, task.priority, task.status, Number(task.inbox), task.planDate, task.dueDate, completedAt];
    if (id === null) {
      const row = this.db.prepare(`
        INSERT INTO tasks(title,details,priority,status,inbox,plan_date,due_date,completed_at)
        VALUES (?,?,?,?,?,?,?,?) RETURNING *
      `).get(...values);
      return toTask(row!);
    }
    const row = this.db.prepare(`
      UPDATE tasks SET title=?,details=?,priority=?,status=?,inbox=?,plan_date=?,due_date=?,completed_at=?
      WHERE id=? RETURNING *
    `).get(...values, id);
    this.invalidateUndo(id);
    if (task.status === 'done' || task.status === 'cancelled') {
      this.stopReminders({ kind: 'task', id });
    } else {
      this.db.prepare("UPDATE reminders SET title=? WHERE task_id=? AND status='pending'").run(task.title, id);
    }
    return toTask(row!);
  }

  planTask(input: unknown): Task {
    const row = check.record(input);
    const day = row.day === null ? null : check.day(row.day);
    const task = this.db.prepare('UPDATE tasks SET plan_date=? WHERE id=? RETURNING *').get(day,check.id(row.id));
    if (!task) throw new check.InputError('这项待办已经不存在。');
    this.invalidateUndo(Number(task.id));
    return toTask(task);
  }

  completeTask(input: unknown): string {
    const id = check.id(input);
    const entry = this.atomic(() => {
      const task = this.task(id);
      if (task.status !== 'todo' && task.status !== 'doing') throw new check.InputError('待办状态已变更。');
      const rows = this.db.prepare("SELECT id FROM reminders WHERE task_id=? AND status='pending'").all(id);
      this.writeTask(id,{...task,status:'done'});
      return {task, ids:rows.map(r=>Number(r.id)), expires:this.now()+300_000};
    });
    const key = randomUUID();
    this.undo.set(key,entry);
    return key;
  }

  undoTask(input: unknown): Task {
    const key = check.text(input,64,'撤销凭据',true);
    const entry = this.undo.get(key);
    if (!entry || entry.expires <= this.now()) throw new check.InputError('撤销已失效，请重新打开待办。');
    const {task,ids} = entry;
    const restored = this.atomic(() => {
      const row = this.db.prepare("UPDATE tasks SET status=?,completed_at=NULL WHERE id=? AND status='done' RETURNING *")
        .get(task.status,task.id);
      if (!row) throw new check.InputError('待办已修改或删除。');
      const restore = this.db.prepare(`UPDATE reminders AS r SET status='pending'
        WHERE id=? AND task_id=? AND status='cancelled' AND fire_at>?
        AND NOT EXISTS(SELECT 1 FROM reminders p WHERE p.task_id=r.task_id
          AND p.fire_at=r.fire_at AND p.status='pending')`);
      const now = this.now();
      for (const id of ids) restore.run(id,task.id,now);
      return toTask(row);
    });
    this.undo.delete(key);
    return restored;
  }

  setTaskStatus(rawId: unknown, rawStatus: unknown): Task {
    const id = check.id(rawId);
    const status = check.taskStatus(rawStatus);
    return this.atomic(() => this.writeTask(id, { ...this.task(id), status }));
  }

  deleteTask(rawId: unknown): void {
    const id = check.id(rawId);
    this.atomic(() => {
      this.task(id);
      this.stopReminders({ kind: 'task', id });
      this.db.prepare('DELETE FROM tasks WHERE id=?').run(id);
      this.invalidateUndo(id);
    });
  }

  writeEvent(rawId: unknown, input: unknown): CalendarEvent {
    const id = check.nullableId(rawId);
    const event = check.calendarEvent(input);
    if (event.taskId !== null) this.task(event.taskId);
    const timing = event.allDay ? [event.startDate, event.endDate, null, null] : [null, null, event.startsAt, event.endsAt];
    const values = [event.title, event.details, event.taskId, Number(event.allDay), ...timing];
    if (id === null) {
      const row = this.db.prepare(`
        INSERT INTO events(title,details,task_id,all_day,start_date,end_date,starts_at,ends_at)
        VALUES (?,?,?,?,?,?,?,?) RETURNING *
      `).get(...values);
      return toEvent(row!);
    }
    this.event(id);
    const row = this.db.prepare(`
      UPDATE events SET title=?,details=?,task_id=?,all_day=?,start_date=?,end_date=?,starts_at=?,ends_at=?
      WHERE id=? RETURNING *
    `).get(...values, id);
    this.db.prepare("UPDATE reminders SET title=? WHERE event_id=? AND status='pending'").run(event.title, id);
    return toEvent(row!);
  }

  deleteEvent(rawId: unknown): void {
    const id = check.id(rawId);
    this.atomic(() => {
      this.event(id);
      this.stopReminders({ kind: 'event', id });
      this.db.prepare('DELETE FROM events WHERE id=?').run(id);
    });
  }

  private stopReminders(entity: EntityRef): void {
    const column = entity.kind === 'task' ? 'task_id' : 'event_id';
    this.db.prepare("UPDATE reminders SET status='cancelled' WHERE " + column + "=? AND status='pending'").run(entity.id);
  }

  writeReminder(input: unknown, fireAtValue: unknown): Reminder {
    const entity = check.entity(input);
    const fireAt = check.timestamp(fireAtValue);
    const target = entity.kind === 'task' ? this.task(entity.id) : this.event(entity.id);
    if ('status' in target && (target.status === 'done' || target.status === 'cancelled')) {
      throw new check.InputError('只能为未完成、未取消的待办添加提醒。');
    }
    const taskId = entity.kind === 'task' ? entity.id : null;
    const eventId = entity.kind === 'event' ? entity.id : null;
    const existing = this.db.prepare(`
      SELECT * FROM reminders WHERE task_id IS ? AND event_id IS ? AND fire_at=? AND status='pending'
    `).get(taskId, eventId, fireAt);
    if (existing) return toReminder(existing);
    const row = this.db.prepare('INSERT INTO reminders(task_id,event_id,title,fire_at) VALUES (?,?,?,?) RETURNING *')
      .get(taskId, eventId, target.title, fireAt);
    return toReminder(row!);
  }

  cancelReminder(rawId: unknown): void {
    const changed = this.db.prepare("UPDATE reminders SET status='cancelled' WHERE id=? AND status='pending'").run(check.id(rawId)).changes;
    if (!changed) throw new check.InputError('这条提醒已经处理。');
  }

  markRead(rawId: unknown, rawRead: unknown): void {
    const changed = this.db.prepare("UPDATE reminders SET read_at=? WHERE id=? AND status NOT IN ('pending','sending','cancelled')")
      .run(check.flag(rawRead) ? this.now() : null, check.id(rawId)).changes;
    if (!changed) throw new check.InputError('这条提醒还不能标记。');
  }

  recoverInterrupted(): boolean {
    return Boolean(this.db.prepare("UPDATE reminders SET status='uncertain' WHERE status='sending'").run().changes);
  }

  parkStale(now: number): boolean {
    return Boolean(this.db.prepare("UPDATE reminders SET status='missed',recovered=1 WHERE status='pending' AND fire_at<?")
      .run(now - RECOVERY_MS).changes);
  }

  claim(now: number, recoveryCutoff: number): Reminder | undefined {
    const row = this.db.prepare(`
      UPDATE reminders SET status='sending', recovered=(fire_at<=?)
      WHERE id=(SELECT id FROM reminders WHERE status='pending' AND fire_at<=? ORDER BY fire_at,id LIMIT 1)
      RETURNING *
    `).get(recoveryCutoff, now);
    return row ? toReminder(row) : undefined;
  }

  finish(id: number, status: 'sent' | 'failed' | 'uncertain'): boolean {
    return Boolean(this.db.prepare("UPDATE reminders SET status=? WHERE id=? AND status='sending'").run(status, id).changes);
  }
}
