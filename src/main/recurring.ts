import type { DatabaseSync } from 'node:sqlite';
import type { RepeatDraft, RepeatRule, TaskInput } from '../shared/model';
import { addDays, dayDate, localDay } from '../shared/dates';
import * as check from './validation';

function draft(input:unknown):RepeatDraft {
  const data = check.record(input);
  const {frequency} = data;
  if (frequency!=='daily' && frequency!=='weekly' && frequency!=='monthly') throw new check.InputError('请选择重复周期。');
  const start = check.day(data.start), end = data.end===null ? null : check.day(data.end);
  if (end && end<start) throw new check.InputError('结束日不能早于首次计划日。');
  return {title:check.text(data.title,200,'标题',true),details:check.text(data.details,12000,'备注'),
    start,end,frequency,due:check.flag(data.due)};
}

function decode(row:Record<string,unknown>):RepeatRule {
  const value = draft({...row,due:row.due===1});
  const next = row.next===null ? null : check.day(row.next);
  if (next && (next < value.start || (value.end && next > value.end))) throw new check.InputError('重复任务的下次日期有误。');
  return {id:check.id(row.id),...value,next};
}

export function validateRules(db:DatabaseSync) {
  for (const row of db.prepare('SELECT * FROM repeat_rules').iterate()) decode(row);
}

function advance(rule:RepeatRule, day:string) {
  if (rule.frequency==='monthly') {
    // Always anchor to the original day so that Jan 31 -> Feb 28 -> Mar 31.
    const date = dayDate(day);
    date.setMonth(date.getMonth()+2,0);
    date.setDate(Math.min(date.getDate(),Number(rule.start.slice(-2))));
    return localDay(date);
  }
  return addDays(day,rule.frequency==='weekly'?7:1);
}

export class Recurring {
  constructor(private readonly db:DatabaseSync,private readonly atomic:<T>(run:()=>T)=>T,
    private readonly create:(task:TaskInput)=>void) {}

  list() {
    return this.db.prepare('SELECT * FROM repeat_rules ORDER BY id DESC').all().map(decode);
  }

  add(input:unknown,today=localDay()) {
    const r = draft(input);
    if (Date.parse(today)-Date.parse(r.start)>365*86_400_000)
      throw new check.InputError('首次计划日最多可回溯 365 天。');
    return this.atomic(()=>{
      const row = this.db.prepare(`INSERT INTO repeat_rules(title,details,start,end,frequency,due,next)
        VALUES(?,?,?,?,?,?,?) RETURNING *`).get(r.title,r.details,r.start,r.end,r.frequency,Number(r.due),r.start);
      return this.process(decode(row!),today);
    });
  }

  stop(input:unknown) {
    if (!this.db.prepare('DELETE FROM repeat_rules WHERE id=?').run(check.id(input)).changes)
      throw new check.InputError('该规则已移除。');
  }

  generate(today=localDay()) {
    check.day(today);
    if (!this.db.prepare('SELECT 1 FROM repeat_rules WHERE next<=? LIMIT 1').get(today)) return 0;
    return this.atomic(()=>{
      const rules = this.db.prepare('SELECT * FROM repeat_rules WHERE next<=?').all(today);
      let count = 0;
      for (const row of rules) {
        count += this.process(decode(row),today);
        if (count>=500) break;
      }
      return count;
    });
  }

  private process(r:RepeatRule,today:string) {
    let next = r.next, count=0;
    // The cursor and generated tasks commit together. Deleting an instance never rewinds it.
    while (next && next<=today && count<366) {
      this.create({title:r.title,details:r.details,inbox:false,priority:'normal',status:'todo',
        planDate:next,dueDate:r.due?next:null});
      count++;
      const date = advance(r,next);
      next = date.length>10 || (r.end && date>r.end) ? null : date;
    }
    this.db.prepare('UPDATE repeat_rules SET next=? WHERE id=?').run(next,r.id);
    return count;
  }
}
