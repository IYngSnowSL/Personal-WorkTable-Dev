import type { DatabaseSync } from 'node:sqlite';
import type { Course, CourseDraft, Term, TermDraft, Timetable } from '../shared/timetable';
import { meets } from '../shared/timetable';
import { dayDate, addDays } from '../shared/dates';
import * as check from './validation';
import { InputError } from './validation';

const selectCourses = `SELECT id, term_id AS termId, title, teacher, room, weekday, start, end,
  first_week AS firstWeek, last_week AS lastWeek, cycle FROM courses`;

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

function courseInput(value: unknown, terms: Term[]): CourseDraft {
  const row = check.record(value);
  const term = terms.find(t => t.id === row.termId);
  if (!term) throw new InputError('请选择已有学期。');
  const { start, end, cycle } = row;
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (typeof start !== 'string' || typeof end !== 'string' || !time.test(start) || !time.test(end) || start >= end) {
    throw new InputError('请填写有效时间，下课时间须晚于上课时间。');
  }
  if (cycle !== 'all' && cycle !== 'odd' && cycle !== 'even') throw new InputError('请选择重复周次。');
  const course: CourseDraft = {
    id: check.nullableId(row.id), termId: term.id, title: check.text(row.title, 100, '课程名称', true),
    teacher: check.text(row.teacher, 80, '教师'), room: check.text(row.room, 100, '地点'),
    weekday: integer(row.weekday, 7, '星期'), start, end, cycle,
    firstWeek: integer(row.firstWeek, term.weeks, '起始周'), lastWeek: integer(row.lastWeek, term.weeks, '结束周'),
  };
  if (!meets(course, course.firstWeek) && !meets(course, course.firstWeek + 1)) {
    throw new InputError('所选周次没有有效的上课周，请检查范围和单双周。');
  }
  return course;
}

export class School {
  constructor(private readonly db: DatabaseSync) {}

  private terms(): Term[] {
    return this.db.prepare('SELECT * FROM terms ORDER BY start DESC').all().map(row =>
      ({ ...termInput(row), id: check.id(row.id) }));
  }

  read(): Timetable {
    const terms = this.terms();
    const courses = this.db.prepare(selectCourses + ' ORDER BY weekday,start,id').all().map(row =>
      ({ ...courseInput(row, terms), id: check.id(row.id) }));
    return { terms, courses };
  }

  saveTerm(input: unknown): Term {
    const { id, start, weeks, name } = termInput(input);
    if (this.terms().some(t => t.id !== id && t.start === start)) throw new InputError('该日期已经有学期开始。');
    if (this.db.prepare('SELECT id FROM courses WHERE term_id=? AND last_week>?').get(id, weeks)) {
      throw new InputError('已有课程超出新的学期周数，请先调整课程。');
    }
    const row = id === null
      ? this.db.prepare('INSERT INTO terms(name,start,weeks) VALUES(?,?,?) RETURNING id').get(name,start,weeks)
      : this.db.prepare('UPDATE terms SET name=?,start=?,weeks=? WHERE id=? RETURNING id').get(name,start,weeks,id);
    if (!row) throw new InputError('学期已不存在。');
    return { id: Number(row.id), name, start, weeks };
  }

  saveCourse(input: unknown): Course {
    const c = courseInput(input, this.terms());
    const args = [c.termId,c.title,c.teacher,c.room,c.weekday,c.start,c.end,c.firstWeek,c.lastWeek,c.cycle];
    const row = c.id === null
      ? this.db.prepare('INSERT INTO courses(term_id,title,teacher,room,weekday,start,end,first_week,last_week,cycle) ' +
          'VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id').get(...args)
      : this.db.prepare('UPDATE courses SET term_id=?,title=?,teacher=?,room=?,weekday=?,start=?,end=?,first_week=?,last_week=?,cycle=? ' +
          'WHERE id=? RETURNING id').get(...args,c.id);
    if (!row) throw new InputError('课程已不存在。');
    return { ...c, id: Number(row.id) };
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
