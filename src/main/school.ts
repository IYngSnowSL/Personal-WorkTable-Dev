import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import type { Course, CourseDraft, Term, TermDraft, Timetable } from '../shared/timetable';
import { formatWeeks, parseWeeks, reviewCourses, subjectKey, timeAt, timingIssue, validTime, weekList,
  type BatchResult, type Schedule } from '../shared/timetable';
import { dayDate, addDays } from '../shared/dates';
import * as check from './validation';
import { InputError } from './validation';

const selectCourses = `SELECT id, term_id AS termId, title, teacher, room, weekday, start, end,
  first_week AS firstWeek, last_week AS lastWeek, cycle`;

function integer(n: unknown, limit: number, label: string) {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > limit) {
    throw new InputError(label + '须为 1 到 ' + limit + ' 之间的整数。');
  }
  return n;
}

function termInput(value: unknown): TermDraft {
  const row = check.record(value);
  const start = check.day(row.start);
  const weeks = integer(row.weeks, 52, '学期周数');
  if (dayDate(start).getDay() !== 1) throw new InputError('请将第一教学周的周一设为开学日期。');
  check.day(addDays(start, weeks * 7 - 1));
  return { id: check.nullableId(row.id), name: check.text(row.name, 80, '学期名称', true), start, weeks };
}

function scheduleInput(value: unknown, term: Term): Schedule {
  const row = check.record(value);
  const from = integer(row.from,term.weeks,'生效周');
  if (!Array.isArray(row.periods) || !row.periods.length || row.periods.length > 24) {
    throw new InputError('请设置 1 到 24 节作息。');
  }
  let last = '';
  const periods = row.periods.map((raw,i) => {
    const {start,end} = check.record(raw);
    if (typeof start !== 'string' || typeof end !== 'string' || !validTime({start,end}) || start < last) {
      throw new InputError('第 '+(i+1)+' 节时间有误，请按先后顺序填写，节次之间不能重叠。');
    }
    last = end;
    return {start,end};
  });
  return {from,periods};
}

function courseInput(value: unknown, terms: Term[], stored = false): CourseDraft {
  const row = check.record(value);
  const term = terms.find(t => t.id === row.termId);
  if (!term) throw new InputError('请选择已有学期。');
  const { cycle } = row;
  if (cycle !== 'all' && cycle !== 'odd' && cycle !== 'even') throw new InputError('请选择重复周次。');
  const spec = row.weekSpec === undefined
    ? integer(row.firstWeek,term.weeks,'起始周')+'-'+integer(row.lastWeek,term.weeks,'结束周')
    : check.text(row.weekSpec,200,'教学周',true);
  const weeks = parseWeeks(spec,term.weeks);
  if (!weeks.length || (stored && (weeks[0] !== row.firstWeek || weeks.at(-1) !== row.lastWeek))) {
    throw new InputError('教学周范围无效，请检查起止周。');
  }
  const course: CourseDraft = {
    id: check.nullableId(row.id), termId: term.id, title: check.text(row.title, 100, '课程名称', true),
    teacher: check.text(row.teacher, 80, '教师'), room: check.text(row.room, 100, '地点'),
    weekday: integer(row.weekday, 7, '星期'), cycle, weekSpec:formatWeeks(weeks),
    firstWeek:weeks[0], lastWeek:weeks.at(-1)!,
    periodFrom:row.periodFrom == null ? null : integer(row.periodFrom,24,'开始节次'),
    periodTo:row.periodTo == null ? null : integer(row.periodTo,24,'结束节次'),
    start:check.text(row.start,5,'上课时间'), end:check.text(row.end,5,'下课时间'),
  };
  const issue = timingIssue(course,term);
  if (issue) throw new InputError(issue);
  if (stored && !validTime(course)) throw new InputError('课程时间无效。');
  return {...course, ...timeAt(course,term,weekList(course)[0])};
}

export class School {
  constructor(private readonly db: DatabaseSync, private readonly atomic: <T>(run: () => T) => T) {}

  private terms(version = 3): Term[] {
    const terms: Term[] = this.db.prepare('SELECT * FROM terms ORDER BY start DESC').all().map(row =>
      ({ ...termInput(row), id: check.id(row.id) }));
    if (version >= 3) for (const row of this.db.prepare('SELECT * FROM schedules ORDER BY from_week').iterate()) {
      const term = terms.find(t => t.id === row.term_id);
      if (!term) throw new InputError('作息对应的学期不存在。');
      let periods: unknown;
      try { periods = JSON.parse(String(row.periods)); } catch { throw new InputError('作息数据无法读取。'); }
      (term.schedules ??= []).push(scheduleInput({from:row.from_week, periods},term));
    }
    return terms;
  }

  read(version = 3): Timetable {
    const terms = this.terms(version);
    const sql = selectCourses + (version === 2 ? ' FROM courses' :
      ', group_id AS groupId, week_spec AS weekSpec, period_from AS periodFrom, period_to AS periodTo ' +
      'FROM courses LEFT JOIN course_rules ON course_id=id');
    const groups = new Map<string,string>();
    const courses = this.db.prepare(sql + ' ORDER BY weekday,start,id').all().map(row => {
      const course = { ...courseInput(row, terms, true), id: check.id(row.id) };
      if (version === 2) return course;
      const groupId = check.text(row.groupId,64,'课程分组',true);
      const fields = JSON.stringify([course.termId, course.title, course.teacher]);
      if (groups.has(groupId) && groups.get(groupId) !== fields) throw new InputError('同课时段的学期、课名或教师不一致。');
      groups.set(groupId,fields);
      return {...course, groupId};
    });
    const stamp = createHash('sha256').update(JSON.stringify([terms,courses])).digest('hex');
    return { terms, courses, stamp };
  }

  private checked(stamp: unknown) {
    const table = this.read();
    if (table.stamp !== stamp) throw new InputError('课表已变化，请重新预览后再保存。');
    return table;
  }

  saveSchedule(input: unknown): Timetable {
    return this.atomic(() => {
      const data = check.record(input);
      const term = this.checked(data.stamp).terms.find(t => t.id === data.termId);
      if (!term) throw new InputError('学期已不存在。');
      const {from,periods} = scheduleInput(data,term);
      this.db.prepare('INSERT OR REPLACE INTO schedules VALUES(?,?,?)').run(term.id,from,JSON.stringify(periods));
      // Re-read all bindings inside the transaction. A removed period must not strand a class.
      return this.read();
    });
  }

  saveTerm(input: unknown): Term {
    const { id, start, weeks, name } = termInput(input);
    if (this.terms().some(t => t.id !== id && t.start === start)) throw new InputError('该日期已经有学期开始。');
    if (this.db.prepare('SELECT id FROM courses WHERE term_id=? AND last_week>?').get(id, weeks)) {
      throw new InputError('已有课程超出新的学期周数，请先调整课程。');
    }
    if (this.db.prepare('SELECT 1 FROM schedules WHERE term_id=? AND from_week>?').get(id,weeks)) {
      throw new InputError('已有作息超出新的学期周数。');
    }
    const row = id === null
      ? this.db.prepare('INSERT INTO terms(name,start,weeks) VALUES(?,?,?) RETURNING id').get(name,start,weeks)
      : this.db.prepare('UPDATE terms SET name=?,start=?,weeks=? WHERE id=? RETURNING id').get(name,start,weeks,id);
    if (!row) throw new InputError('学期已不存在。');
    return this.terms().find(t => t.id === row.id)!;
  }

  saveCourse(input: unknown): Course {
    return this.saveCourses({stamp:this.read().stamp,rows:[input],scope:'single'}).saved[0];
  }

  saveCourses(input: unknown): BatchResult {
    return this.atomic(() => {
      const data = check.record(input);
      const table = this.checked(data.stamp);
      const {scope,rows} = data;
      if (!Array.isArray(rows) || !rows.length || rows.length > 500 ||
          (scope !== 'single' && scope !== 'group' && scope !== 'import')) {
        throw new InputError('请选择 1 到 500 个时段并核对修改范围。');
      }
      const drafts = rows.map(row => courseInput(row,table.terms));
      const first = drafts[0];
      const original = table.courses.find(c => c.id === first.id);
      if (first.id !== null && !original) throw new InputError('课程已不存在。');
      if (original && original.termId !== first.termId || drafts.some((d,i) =>
        d.termId !== first.termId || (d.id !== null && (scope === 'import' || i !== 0)))) {
        throw new InputError('时段标识或所属学期有误。');
      }
      let groupId: string = original?.groupId ?? randomUUID();
      if (scope === 'import') {
        const review = reviewCourses(table,drafts);
        if (review.some(r => r.duplicate)) throw new InputError('存在重复的时段，请重新预览。');
        if (review.some(r => r.conflicts.length) && data.acceptConflicts !== true) {
          throw new InputError('存在上课时间重叠，请核对后再导入。');
        }
      } else {
        if (drafts.some(d => d.title !== first.title || d.teacher !== first.teacher)) {
          throw new InputError('同课时段请使用相同的课名和教师。');
        }
        if (original && (original.title !== first.title || original.teacher !== first.teacher)) {
          if (scope === 'group') {
            this.db.prepare('UPDATE courses SET title=?,teacher=? WHERE id IN ' +
              '(SELECT course_id FROM course_rules WHERE group_id=?)').run(first.title,first.teacher,groupId);
          } else groupId = randomUUID();
        }
      }
      const linked = new Map<string,Course>();
      const saved = drafts.map(d => {
        if (scope !== 'import') return this.write(d,groupId);
        const key = subjectKey(d);
        const related = data.linkMatching === true && d.teacher ? linked.get(key) : undefined;
        const course = related
          ? this.write({...d,title:related.title,teacher:related.teacher},related.groupId!)
          : this.write(d,randomUUID());
        linked.set(key,course);
        return course;
      });
      return {table:this.read(),saved};
    });
  }

  private write(c: CourseDraft, groupId: string): Course {
    const args = [c.termId,c.title,c.teacher,c.room,c.weekday,c.start,c.end,c.firstWeek,c.lastWeek,c.cycle];
    const row = c.id === null
      ? this.db.prepare('INSERT INTO courses(term_id,title,teacher,room,weekday,start,end,first_week,last_week,cycle) ' +
          'VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id').get(...args)
      : this.db.prepare('UPDATE courses SET term_id=?,title=?,teacher=?,room=?,weekday=?,start=?,end=?,first_week=?,last_week=?,cycle=? ' +
          'WHERE id=? RETURNING id').get(...args,c.id);
    if (!row) throw new InputError('课程已不存在。');
    const id = Number(row.id);
    this.db.prepare('INSERT OR REPLACE INTO course_rules VALUES (?,?,?,?,?)')
      .run(id,groupId,c.weekSpec!,c.periodFrom ?? null,c.periodTo ?? null);
    return { ...c, id, groupId };
  }

  deleteCourse(input: unknown) {
    if (!this.db.prepare('DELETE FROM courses WHERE id=?').run(check.id(input)).changes) throw new InputError('课程已不存在。');
  }

  deleteTerm(input: unknown) {
    const id = check.id(input);
    if (this.db.prepare('SELECT id FROM courses WHERE term_id=?').get(id)) throw new InputError('请先移除此学期的课程。');
    if (!this.db.prepare('DELETE FROM terms WHERE id=?').run(id).changes) throw new InputError('学期已不存在。');
  }
}
