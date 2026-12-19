import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, lstatSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as check from './validation';
import { InputError } from './validation';
import { School } from './school';
import { validateNotes } from './notes';
import { validateProjects } from './projects';
import { validateRules } from './recurring';

export const DATABASE_NAME = 'workspace.sqlite';
const APPLICATION_ID = 0x50575331;
const migrations = [
  `
    CREATE TABLE tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('low','normal','high')),
      status TEXT NOT NULL CHECK (status IN ('todo','doing','done','cancelled')),
      inbox INTEGER NOT NULL CHECK (inbox IN (0,1)),
      plan_date TEXT,
      due_date TEXT,
      completed_at INTEGER
    ) STRICT;
    CREATE INDEX tasks_plan ON tasks(plan_date);
    CREATE INDEX tasks_due ON tasks(due_date);

    CREATE TABLE events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
      all_day INTEGER NOT NULL CHECK (all_day IN (0,1)),
      start_date TEXT,
      end_date TEXT,
      starts_at INTEGER,
      ends_at INTEGER,
      CHECK (
        (all_day=1 AND start_date IS NOT NULL AND end_date IS NOT NULL AND end_date>=start_date
          AND starts_at IS NULL AND ends_at IS NULL)
        OR (all_day=0 AND start_date IS NULL AND end_date IS NULL
          AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at>starts_at)
      )
    ) STRICT;

    CREATE TABLE reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      fire_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','sending','sent','missed','uncertain','failed','cancelled')),
      recovered INTEGER NOT NULL DEFAULT 0 CHECK (recovered IN (0,1)),
      read_at INTEGER,
      CHECK (task_id IS NULL OR event_id IS NULL)
    ) STRICT;
    CREATE INDEX reminders_due ON reminders(status, fire_at, id);
    CREATE INDEX reminders_task ON reminders(task_id);
    CREATE INDEX reminders_event ON reminders(event_id);
  `,
  `
    CREATE TABLE terms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, start TEXT NOT NULL UNIQUE,
      weeks INTEGER NOT NULL CHECK (weeks BETWEEN 1 AND 52)
    ) STRICT;
    CREATE TABLE courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
      title TEXT NOT NULL, teacher TEXT NOT NULL, room TEXT NOT NULL,
      weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
      start TEXT NOT NULL, end TEXT NOT NULL CHECK (end > start),
      first_week INTEGER NOT NULL CHECK (first_week >= 1),
      last_week INTEGER NOT NULL CHECK (last_week BETWEEN first_week AND 52),
      cycle TEXT NOT NULL CHECK (cycle IN ('all','odd','even'))
    ) STRICT;
    CREATE INDEX course_weekday ON courses(term_id, weekday, start);
    CREATE TABLE folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE
    ) STRICT;
    CREATE TABLE notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
      title TEXT NOT NULL, body TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0)
    ) STRICT;
    CREATE INDEX notes_modified ON notes(updated_at DESC, id DESC);
    CREATE INDEX notes_folder ON notes(folder_id, updated_at DESC, id DESC);
  `,
  `
    CREATE TABLE schedules (
      term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
      from_week INTEGER NOT NULL CHECK(from_week BETWEEN 1 AND 52),
      periods TEXT NOT NULL,
      PRIMARY KEY(term_id, from_week)
    ) STRICT;
    CREATE TABLE course_rules (
      course_id INTEGER PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
      group_id TEXT NOT NULL,
      week_spec TEXT NOT NULL,
      period_from INTEGER, period_to INTEGER,
      CHECK ((period_from IS NULL AND period_to IS NULL) OR
        (period_from IS NOT NULL AND period_to IS NOT NULL AND
          period_from >= 1 AND period_to BETWEEN period_from AND 24))
    ) STRICT;
    CREATE INDEX course_group ON course_rules(group_id);
    INSERT INTO course_rules(course_id, group_id, week_spec)
      SELECT id, 'legacy-' || id, first_week || '-' || last_week FROM courses;
  `,
  `
    CREATE TABLE journal (
      day TEXT PRIMARY KEY, body TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision > 0)
    ) STRICT;
  `,
  `
    CREATE TABLE projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, details TEXT NOT NULL
    ) STRICT;
    CREATE TABLE project_tasks (
      target_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE project_notes (
      target_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      PRIMARY KEY(target_id,project_id)
    ) STRICT;
    CREATE TABLE project_events (
      target_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      PRIMARY KEY(target_id,project_id)
    ) STRICT;
  `,
  `
    CREATE TABLE repeat_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, details TEXT NOT NULL,
      start TEXT NOT NULL, end TEXT, frequency TEXT NOT NULL CHECK(frequency IN ('daily','weekly','monthly')),
      due INTEGER NOT NULL CHECK(due IN (0,1)), next TEXT
    ) STRICT;
    CREATE INDEX repeat_next ON repeat_rules(next);
  `,
  `
    CREATE TABLE ideas (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, details TEXT NOT NULL
    ) STRICT;
    ALTER TABLE reminders ADD COLUMN standalone_details TEXT
      CHECK (standalone_details IS NULL OR (task_id IS NULL AND event_id IS NULL));
  `,
];

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function identity(db: DatabaseSync): number {
  const applicationId = db.prepare('PRAGMA application_id').get()?.application_id;
  const version = db.prepare('PRAGMA user_version').get()?.user_version;
  if (applicationId !== APPLICATION_ID || typeof version !== 'number' || version < 1) {
    throw new InputError('该文件不是 Personal Workspace 工作区或备份。');
  }
  if (version > migrations.length) throw new InputError('该工作区由更新版本创建，请升级应用后再打开。');
  return version;
}

// Compare against the schema produced by the same migrations, including constraints and indexes.
function schema(db: DatabaseSync): string {
  const rows = db.prepare(
    "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name"
  ).all();
  return JSON.stringify(rows.map((row) => [row.type, row.name, row.tbl_name, String(row.sql).replaceAll('\r\n', '\n')]));
}

const expectedSchemas = new Map<number, string>();
function expectedSchema(version: number): string {
  const cached = expectedSchemas.get(version);
  if (cached) return cached;
  const reference = new DatabaseSync(':memory:');
  try {
    for (const migration of migrations.slice(0, version)) reference.exec(migration);
    const result = schema(reference);
    expectedSchemas.set(version, result);
    return result;
  } finally {
    reference.close();
  }
}

function validateExisting(db: DatabaseSync): number {
  const version = identity(db);
  if (schema(db) !== expectedSchema(version)) throw new InputError('工作区或备份的表结构与版本不符。');
  const checks = db.prepare('PRAGMA integrity_check').all();
  if (checks.length !== 1 || checks[0].integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
    throw new InputError('工作区或备份未通过完整性校验。');
  }
  for (const row of db.prepare('SELECT * FROM tasks').iterate()) {
    check.id(row.id);
    check.task({ ...row, planDate: row.plan_date, dueDate: row.due_date, inbox: row.inbox === 1 });
    if (row.completed_at !== null) check.timestamp(row.completed_at);
    if ((row.status === 'done') !== (row.completed_at !== null)) throw new InputError('待办的完成时间与状态不符。');
  }
  for (const row of db.prepare('SELECT * FROM events').iterate()) {
    check.id(row.id);
    check.calendarEvent({
      ...row, taskId: row.task_id, allDay: row.all_day === 1,
      startDate: row.start_date, endDate: row.end_date, startsAt: row.starts_at, endsAt: row.ends_at,
    });
  }
  for (const row of db.prepare(
    'SELECT r.*, t.status AS task_status FROM reminders r LEFT JOIN tasks t ON t.id=r.task_id'
  ).iterate()) {
    check.id(row.id);
    check.text(row.title, 200, '提醒标题', true);
    check.timestamp(row.fire_at);
    if (row.read_at !== null) check.timestamp(row.read_at);
    const standalone = version>=7 && row.standalone_details!==null;
    if (standalone) check.text(row.standalone_details,12000,'备注');
    if (!standalone && row.status === 'pending' && row.event_id === null && row.task_status !== 'todo' && row.task_status !== 'doing') {
      throw new InputError('待发送提醒缺少有效的关联事项。');
    }
  }
  if (version >= 2) {
    new School(db, run => transaction(db,run)).read(version);
    validateNotes(db, version);
  }
  if (version >= 5) validateProjects(db);
  if (version >= 6) validateRules(db);
  if (version >= 7) {
    for (const row of db.prepare('SELECT * FROM ideas').iterate()) {
      check.id(row.id);
      check.text(row.title,200,'灵感标题',true);
      check.text(row.details,12000,'备注');
    }
  }
  return version;
}

export function openDatabase(path: string, create: boolean): DatabaseSync {
  const existed = existsSync(path);
  if (!existed && !create) throw new InputError('工作区数据库缺失。请重新选择目录或恢复备份。');
  const db = new DatabaseSync(path, { allowExtension: false, enableForeignKeyConstraints: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3500;');
    const version = existed ? validateExisting(db) : 0;
    db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');
    if (version < migrations.length) {
      if (version > 0) {
        const dir = join(dirname(path), 'protection');
        mkdirSync(dir, { recursive: true });
        if (lstatSync(dir).isSymbolicLink()) throw new InputError('保护备份目录不能是快捷路径。');
        const file = join(dir, 'before-upgrade-' + randomUUID() + '.pwsbackup');
        db.prepare('VACUUM INTO ?').run(file);
        validateBackup(file).close();
      }
      transaction(db, () => {
        for (const migration of migrations.slice(version)) db.exec(migration);
        db.exec('PRAGMA application_id=' + APPLICATION_ID + '; PRAGMA user_version=' + migrations.length);
      });
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function validateBackup(path: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(path, { readOnly: true, allowExtension: false, enableForeignKeyConstraints: true });
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    validateExisting(db);
    return db;
  } catch (error) {
    db?.close();
    if (error instanceof InputError) throw error;
    throw new InputError('备份无法读取，可能已经损坏。');
  }
}
