import { addDays, dayDate } from './dates';

export type Term = { id: number; name: string; start: string; weeks: number };
export type Course = {
  id: number; termId: number; title: string; teacher: string; room: string;
  weekday: number; start: string; end: string; firstWeek: number; lastWeek: number;
  cycle: 'all' | 'odd' | 'even';
};
export type CourseDraft = Omit<Course, 'id'> & { id: number | null };
export type TermDraft = Omit<Term, 'id'> & { id: number | null };
export type Timetable = { terms: Term[]; courses: Course[] };
export const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const cycles = { all: '每周', odd: '单周', even: '双周' } as const;

export function monday(day: string) {
  return addDays(day, -((dayDate(day).getDay() + 6) % 7));
}

export function weekNumber(term: Pick<Term, 'start'>, day: string) {
  // Parse calendar dates as UTC midnights to count days across DST boundaries.
  return Math.floor((Date.parse(day) - Date.parse(term.start)) / 604_800_000) + 1;
}

export function meets(course: CourseDraft, week: number) {
  return week >= course.firstWeek && week <= course.lastWeek &&
    (course.cycle === 'all' || week % 2 === (course.cycle === 'odd' ? 1 : 0));
}

export function lessonsOn(table: Timetable, day: string) {
  const weekday = dayDate(day).getDay() || 7;
  const weeks = new Map(table.terms.map(term => [term.id, weekNumber(term, day)]));
  return table.courses.filter(course => course.weekday === weekday && meets(course, weeks.get(course.termId) ?? 0))
    .sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
}

export function overlaps(table: Timetable, draft: CourseDraft) {
  const term = table.terms.find(t => t.id === draft.termId);
  if (!term) return;
  for (let week = draft.firstWeek; week <= draft.lastWeek; week++) {
    if (!meets(draft, week)) continue;
    const day = addDays(term.start, (week - 1) * 7 + draft.weekday - 1);
    const match = lessonsOn(table, day).find(c => c.id !== draft.id && c.start < draft.end && c.end > draft.start);
    if (match) return match;
  }
}
