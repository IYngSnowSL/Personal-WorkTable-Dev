import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { bodyLimit, type Folder, type Note, type NoteList, type NoteSummary } from '../shared/notes';
import * as check from './validation';
import { InputError } from './validation';
import type { Journal, ReviewEntry } from '../shared/model';
import { addDays } from '../shared/dates';

type Row = Record<string, SQLOutputValue>;
const fields = 'id,folder_id AS folderId,title,updated_at AS updatedAt,revision';
const conflict = '笔记已更新或删除。请先保留当前草稿，再重新打开。';

function body(value: unknown) {
  if (typeof value !== 'string' || value.length > bodyLimit || value.includes('\0')) {
    throw new InputError('笔记正文过长或含有无效字符。');
  }
  return value;
}

function summary(row: Row): NoteSummary {
  return { id:check.id(row.id), folderId:check.nullableId(row.folderId),
    title:check.text(row.title, 200, '笔记标题', true), updatedAt:check.timestamp(row.updatedAt),
    revision:check.id(row.revision) };
}

function readFolder(row: Row): Folder {
  return { id:check.id(row.id), name:check.text(row.name, 80, '目录名称', true) };
}

export function validateNotes(db: DatabaseSync, version: number) {
  if (version >= 4) {
    for (const row of db.prepare('SELECT * FROM journal').iterate()) {
      check.day(row.day);
      body(row.body);
      check.id(row.revision);
    }
  }
  for (const row of db.prepare('SELECT * FROM folders').iterate()) readFolder(row);
  for (const row of db.prepare('SELECT '+fields+',body FROM notes').iterate()) {
    summary(row);
    body(row.body);
  }
}

export class Notes {
  constructor(private readonly db: DatabaseSync, private readonly now: () => number,
    private readonly atomic: (fn: () => void) => void) {}

  journal(input: unknown): Journal {
    const day = check.day(input);
    const row = this.db.prepare('SELECT * FROM journal WHERE day=?').get(day);
    return row ? { day, body:body(row.body), revision:check.id(row.revision) } : { day, body:'', revision:0 };
  }

  saveJournal(input: unknown): Journal {
    const row = check.record(input);
    const day = check.day(row.day);
    const content = body(row.body);
    const revision = row.revision === 0 ? 0 : check.id(row.revision);
    const change = revision === 0
      ? this.db.prepare('INSERT INTO journal(day,body,revision) VALUES(?,?,1) ON CONFLICT DO NOTHING').run(day,content)
      : this.db.prepare('UPDATE journal SET body=?,revision=revision+1 WHERE day=? AND revision=?').run(content,day,revision);
    if (!change.changes) throw new InputError('心得已更新，请先保留草稿再重新打开。');
    return { day, body:content, revision:revision+1 };
  }

  review(input: unknown): ReviewEntry[] {
    const row = check.record(input);
    const from = check.day(row.from), to = check.day(row.to);
    if (from > to || addDays(to,-365) > from) throw new InputError('请选择一年内的回顾区间。');
    return this.db.prepare(`SELECT day, substr(body,1,100) AS excerpt FROM journal
      WHERE day BETWEEN ? AND ? AND length(trim(body))>0 ORDER BY day DESC`).all(from,to)
      .map(item=>({ day:String(item.day), excerpt:String(item.excerpt) }));
  }

  list(input: unknown): NoteList {
    const row = check.record(input);
    const term = check.text(row.query, 200, '关键词');
    const args: (string | number | null)[] = [];
    const where: string[] = [];
    if (row.folderId !== 'all') {
      where.push('folder_id IS ?');
      args.push(check.nullableId(row.folderId));
    }
    if (term) {
      where.push('(instr(lower(title),lower(?))>0 OR instr(lower(body),lower(?))>0)');
      args.push(term,term);
    }
    const sql = 'SELECT '+fields+' FROM notes ' + (where.length ? 'WHERE '+where.join(' AND ') : '') +
      ' ORDER BY updated_at DESC,id DESC';
    return {
      folders: this.db.prepare('SELECT * FROM folders ORDER BY name COLLATE NOCASE').all().map(readFolder),
      items: this.db.prepare(sql).all(...args).map(summary),
    };
  }

  get(input: unknown): Note {
    const row = this.db.prepare('SELECT '+fields+',body FROM notes WHERE id=?').get(check.id(input));
    if (!row) throw new InputError('笔记已不存在。');
    return { ...summary(row), body:body(row.body) };
  }

  save(input: unknown): Note {
    const row = check.record(input);
    const id = check.nullableId(row.id);
    const folderId = check.nullableId(row.folderId);
    if (folderId !== null && !this.db.prepare('SELECT id FROM folders WHERE id=?').get(folderId)) {
      throw new InputError('目录已更新，所选目录已不存在，请重新选择。');
    }
    const title = check.text(row.title, 200, '笔记标题') || '未命名笔记';
    const content = body(row.body);
    const args = [folderId, title, content, this.now()];
    const result = id === null
      ? this.db.prepare('INSERT INTO notes(folder_id,title,body,updated_at) VALUES(?,?,?,?) RETURNING '+fields).get(...args)
      : this.db.prepare('UPDATE notes SET folder_id=?, title=?, body=?, updated_at=?, revision=revision+1 ' +
          'WHERE id=? AND revision=? RETURNING '+fields).get(...args, id, check.id(row.revision));
    if (!result) throw new InputError(conflict);
    return { ...summary(result), body:content };
  }

  remove(input: unknown) {
    const row = check.record(input);
    const result = this.db.prepare('DELETE FROM notes WHERE id=? AND revision=?').run(check.id(row.id), check.id(row.revision));
    if (!result.changes) throw new InputError(conflict);
  }

  folder(input: unknown): Folder {
    const row = check.record(input);
    const id = check.nullableId(row.id);
    const name = check.text(row.name, 80, '目录名称', true);
    if (this.db.prepare('SELECT id FROM folders WHERE name=? AND id IS NOT ?').get(name, id)) {
      throw new InputError('此目录名称已存在。');
    }
    const result = id === null
      ? this.db.prepare('INSERT INTO folders(name) VALUES(?) RETURNING *').get(name)
      : this.db.prepare('UPDATE folders SET name=? WHERE id=? RETURNING *').get(name, id);
    if (!result) throw new InputError('目录已不存在。');
    return readFolder(result);
  }

  deleteFolder(input: unknown) {
    const id = check.id(input);
    this.atomic(() => {
      this.db.prepare('UPDATE notes SET folder_id=NULL, revision=revision+1 WHERE folder_id=?').run(id);
      if (!this.db.prepare('DELETE FROM folders WHERE id=?').run(id).changes) throw new InputError('目录已不存在。');
    });
  }
}
