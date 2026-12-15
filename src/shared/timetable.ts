import { addDays, dayDate } from './dates';

export type Period = { start: string; end: string };
export type Schedule = { from: number; periods: Period[] };
export type Term = { id: number; name: string; start: string; weeks: number; schedules?: Schedule[] };
export type Course = {
  id: number; termId: number; title: string; teacher: string; room: string;
  weekday: number; start: string; end: string; firstWeek: number; lastWeek: number;
  cycle: 'all' | 'odd' | 'even';
  weekSpec?: string; periodFrom?: number | null; periodTo?: number | null;
  groupId?: string;
};
export type CourseDraft = Omit<Course, 'id'> & { id: number | null };
export type TermDraft = Omit<Term, 'id'|'schedules'> & { id: number | null };
export type Timetable = { terms: Term[]; courses: Course[]; stamp: string };
export type ScheduleChange = Schedule & { termId:number; stamp:string };
export type CourseBatch = {
  stamp:string; rows:CourseDraft[]; scope:'single'|'group'|'import';
  linkMatching?:boolean; acceptConflicts?:boolean;
};
export type BatchResult = { table:Timetable; saved:Course[] };
export const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const cycles = { all: '每周', odd: '单周', even: '双周' } as const;

export function monday(day: string) {
  return addDays(day, -((dayDate(day).getDay() + 6) % 7));
}

export function weekNumber(term: Pick<Term, 'start'>, day: string) {
  // Parse calendar dates as UTC midnights to count days across DST boundaries.
  return Math.floor((Date.parse(day) - Date.parse(term.start)) / 604_800_000) + 1;
}

export function parseWeeks(spec: string, limit: number): number[] {
  if (!spec || spec.length > 200) return [];
  const result = new Set<number>();
  for (const part of spec.normalize('NFKC').split(/[,、]/)) {
    const match = /^\s*第?\s*(\d{1,2})(?:\s*[-–—~至]\s*(\d{1,2}))?\s*周?\s*$/.exec(part);
    if (!match) return [];
    const from = Number(match[1]), to = Number(match[2] ?? match[1]);
    if (!from || from > to || to > limit) return [];
    for (let n = from; n <= to; n++) result.add(n);
  }
  return [...result].sort((a,b) => a-b);
}

export function weekList(course: CourseDraft, limit = 52) {
  const spec = course.weekSpec ?? (course.firstWeek + '-' + course.lastWeek);
  return parseWeeks(spec, limit).filter(week =>
    course.cycle === 'all' || week % 2 === (course.cycle === 'odd' ? 1 : 0));
}

export function meets(course: CourseDraft, week: number) {
  return weekList(course).includes(week);
}

export function periodsAt(term: Term, week: number) {
  return term.schedules?.findLast(s => s.from <= week)?.periods ?? [];
}

export function timeAt(course: CourseDraft, term: Term, week: number): Period | undefined {
  const { periodFrom: from, periodTo: to } = course;
  if (from == null && to == null) return {start:course.start, end:course.end};
  if (!from || !to || from > to) return;
  const times = periodsAt(term, week);
  if (times[from-1] && times[to-1]) return {start:times[from-1].start, end:times[to-1].end};
}

export function validTime({start,end}: Period) {
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  return typeof start === 'string' && typeof end === 'string' && clock.test(start) && clock.test(end) && start < end;
}

export function timingIssue(c: CourseDraft, term: Term) {
  const weeks = weekList(c,term.weeks);
  if (!weeks.length) return '请检查教学周范围和单双周，至少需要一个有效上课周。';
  for (const w of weeks) {
    const period = timeAt(c,term,w);
    if (!period) return '「'+c.title+'」'+weekdays[c.weekday-1]+'第 '+w+' 周缺少对应节次，请补齐作息或改为手动时间。';
    if (!validTime(period)) return '请填写有效时间，下课时间须晚于上课时间。';
  }
  return '';
}

export function lessonsOn(table: Timetable, day: string) {
  const weekday = dayDate(day).getDay() || 7;
  const terms = new Map(table.terms.map(t => [t.id, { term:t, week:weekNumber(t, day) }]));
  const lessons: Course[] = [];
  for (const course of table.courses) {
    if (course.weekday !== weekday) continue;
    const entry = terms.get(course.termId);
    if (!entry || entry.week < 1 || entry.week > entry.term.weeks || !meets(course, entry.week)) continue;
    const times = timeAt(course, entry.term, entry.week);
    if (times) lessons.push({ ...course, ...times });
  }
  return lessons.sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
}

export function formatWeeks(weeks: number[]) {
  const parts: string[] = [];
  for (let i = 0; i < weeks.length; i++) {
    const first = weeks[i];
    while (weeks[i+1] === weeks[i]+1) i++;
    parts.push(first === weeks[i] ? String(first) : first+'–'+weeks[i]);
  }
  return parts.join('、');
}

function normalized(s: string) {
  return s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function subjectKey(c: CourseDraft) {
  return JSON.stringify([normalized(c.title), normalized(c.teacher)]);
}

type Conflict = { course: CourseDraft; weeks: number[] };
type Review = { duplicate: boolean; conflicts: Conflict[] };

// Compare actual calendar days once per occurrence. Row indexes distinguish unsaved slots.
export function reviewCourses(table: Timetable, drafts: CourseDraft[]): Review[] {
  const results: Review[] = drafts.map(() => ({duplicate:false, conflicts:[]}));
  const edited = new Set(drafts.map(d => d.id).filter(id => id !== null));
  const terms = new Map(table.terms.map(t => [t.id,t]));
  const keys = new Set<string>();
  type Visit = Period & { course: CourseDraft; index: number; week: number };
  const days = new Map<number, Visit[]>();
  const hits = drafts.map(() => new Map<CourseDraft,number[]>());
  function record(a: Visit, b: Visit) {
    if (a.index < 0) return;
    const group = hits[a.index];
    if (!group.has(b.course)) group.set(b.course, []);
    group.get(b.course)!.push(a.week);
  }
  function add(c: CourseDraft, index: number) {
    const term = terms.get(c.termId);
    if (!term) return;
    const weeks = weekList(c, term.weeks);
    const key = JSON.stringify([c.termId, subjectKey(c), normalized(c.room), c.weekday, weeks,
      c.periodFrom == null ? [c.start,c.end] : [c.periodFrom,c.periodTo]]);
    if (index >= 0 && keys.has(key)) {
      results[index].duplicate = true;
      return;
    }
    keys.add(key);
    const first = Date.parse(term.start) / 86400000 + c.weekday - 1;
    for (const week of weeks) {
      const time = timeAt(c, term, week);
      if (!time) continue;
      const day = first + 7 * (week-1);
      const visit = {course:c,index,week,...time};
      const earlier = days.get(day) ?? [];
      if (index >= 0) for (const other of earlier) {
        if (other.end <= time.start || other.start >= time.end) continue;
        record(visit, other);
        record(other, visit);
      }
      earlier.push(visit);
      days.set(day, earlier);
    }
  }
  for (const c of table.courses) if (!edited.has(c.id)) add(c, -1);
  drafts.forEach(add);
  hits.forEach((group,i) => group.forEach((weeks,course) => results[i].conflicts.push({course,weeks})));
  return results;
}

export function overlaps(table: Timetable, draft: CourseDraft) {
  const result = reviewCourses(table, [draft])[0];
  return result.duplicate ? draft : result.conflicts[0]?.course;
}
