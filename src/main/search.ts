import type { DatabaseSync } from 'node:sqlite';
import type { SearchHit } from '../shared/model';
import { addDays, localDay } from '../shared/dates';
import { parseWeeks, weekdays } from '../shared/timetable';
import * as check from './validation';

export function search(db: DatabaseSync, input: unknown): SearchHit[] {
  const data = check.record(input);
  const term = check.text(data.query,200,'关键词',true);
  const limit = check.id(data.limit);
  const hits:SearchHit[] = [];
  // Only scan bodies for matches. Send compact excerpts over IPC and read the note on open.
  for (const kind of ['task','note','course','event'] as const) {
    const source = kind==='course'
      ? 'courses c JOIN course_rules r ON r.course_id=c.id JOIN terms t ON t.id=c.term_id'
      : kind+'s c';
    const text = kind==='note' ? 'body' : kind==='course' ? "teacher||' '||room||' '||t.name" : 'details';
    const fields = kind==='course' ? ',t.start AS monday,weekday,week_spec,cycle' :
      kind==='event' ? ',start_date,starts_at' : kind==='task' ? ',plan_date,due_date' : '';
    const order = kind==='note' ? 'updated_at DESC,' : '';
    const result = db.prepare(`SELECT c.id,c.title,
      substr(${text},max(1,instr(lower(${text}),lower(?))-18),96) AS excerpt ${fields}
      FROM ${source} WHERE instr(lower(c.title),lower(?)) OR instr(lower(${text}),lower(?))
      ORDER BY ${order}c.id DESC LIMIT ?`).iterate(term,term,term,limit);
    for (const row of result) {
      const base = { id:Number(row.id), title:String(row.title), detail:String(row.excerpt) };
      if (kind==='course') {
        const week = parseWeeks(String(row.week_spec),52).find(w=>row.cycle==='all'||w%2===(row.cycle==='odd'?1:0))!;
        const day = addDays(String(row.monday),7*(week-1)+Number(row.weekday)-1);
        hits.push({...base,kind,day,detail:base.detail+' · '+weekdays[Number(row.weekday)-1]+' · 第 '+week+' 周'});
      } else if (kind==='event') {
        const day = row.start_date ? String(row.start_date) : localDay(new Date(Number(row.starts_at)));
        hits.push({...base,kind,day,detail:day+' '+base.detail});
      } else if (kind==='task') {
        hits.push({...base,kind,detail:[row.plan_date ?? row.due_date,base.detail].filter(Boolean).join(' · ')});
      } else hits.push({...base,kind});
    }
  }
  return hits;
}
