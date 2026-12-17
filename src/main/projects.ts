import type { DatabaseSync } from 'node:sqlite';
import type { Project } from '../shared/model';
import * as check from './validation';

function fields(row: Record<string,unknown>) {
  return {title:check.text(row.title,120,'项目名称',true),details:check.text(row.details,4000,'项目说明')};
}

export function validateProjects(db: DatabaseSync) {
  for (const row of db.prepare('SELECT * FROM projects').iterate()) {
    check.id(row.id);
    fields(row);
  }
}

const links = {
  task: {table:'project_tasks',source:'tasks'},
  note: {table:'project_notes',source:'notes'},
  event: {table:'project_events',source:'events'},
} as const;

export class Projects {
  constructor(private readonly db:DatabaseSync) {}

  list(): Project[] {
    const projects = new Map<number,Project>();
    for (const row of this.db.prepare('SELECT * FROM projects ORDER BY id DESC').iterate()) {
      const id = check.id(row.id);
      projects.set(id,{id,...fields(row),tasks:[],notes:[],events:[],progress:{done:0,total:0}});
    }
    for (const row of this.db.prepare('SELECT project_id,t.id,t.status FROM project_tasks JOIN tasks t ON t.id=target_id').iterate()) {
      const project = projects.get(Number(row.project_id))!;
      project.tasks.push(Number(row.id));
      if (row.status !== 'cancelled') project.progress.total++;
      if (row.status === 'done') project.progress.done++;
    }
    for (const kind of ['event','note'] as const) {
      const {table,source} = links[kind];
      for (const row of this.db.prepare('SELECT * FROM '+table).iterate()) {
        projects.get(Number(row.project_id))![source].push(Number(row.target_id));
      }
    }
    return Array.from(projects.values());
  }

  save(input:unknown) {
    const row = check.record(input);
    const id = check.nullableId(row.id);
    const {title,details} = fields(row);
    if (id === null) return Number(this.db.prepare('INSERT INTO projects(title,details) VALUES(?,?)').run(title,details).lastInsertRowid);
    if (!this.db.prepare('UPDATE projects SET title=?,details=? WHERE id=?').run(title,details,id).changes)
      throw new check.InputError('项目已不存在。');
    return id;
  }

  remove(input:unknown) {
    if (!this.db.prepare('DELETE FROM projects WHERE id=?').run(check.id(input)).changes)
      throw new check.InputError('项目已不存在。');
  }

  link(input:unknown) {
    const {kind,project,id,attach} = check.record(input);
    if (kind !== 'task' && kind !== 'note' && kind !== 'event') throw new check.InputError('关联类型无效。');
    const {table,source} = links[kind];
    const target = check.id(id), parent = check.id(project);
    if (!check.flag(attach)) {
      this.db.prepare('DELETE FROM '+table+' WHERE target_id=? AND project_id=?').run(target,parent);
      return;
    }
    if (!this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(parent) ||
        !this.db.prepare('SELECT 1 FROM '+source+' WHERE id=?').get(target))
      throw new check.InputError('项目或关联的资料已不存在。');
    if (kind === 'task' && this.db.prepare('SELECT 1 FROM project_tasks WHERE target_id=? AND project_id<>?').get(target,parent))
      throw new check.InputError('这项待办已有归属，请先从原项目解除。');
    this.db.prepare('INSERT INTO '+table+'(target_id,project_id) VALUES(?,?) ON CONFLICT DO NOTHING').run(target,parent);
  }
}
