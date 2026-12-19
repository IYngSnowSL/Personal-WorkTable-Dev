import { calendarDays } from './dates';
import type { CalendarEvent } from './model';
import { lessonsOn, monday, type Course, type Timetable } from './timetable';

export type AgendaItem = CalendarEvent | Course;
export type AgendaDay = { day: string; items: AgendaItem[] };

export function weekAgenda(today: string, events: CalendarEvent[], schedule: Timetable): AgendaDay[] {
  return calendarDays(monday(today), 7, events).map(({ day, events }) => {
    const items: AgendaItem[] = [...events, ...lessonsOn(schedule, day)];
    function start(item: AgendaItem) {
      if ('allDay' in item) return item.allDay ? -Infinity : item.startsAt;
      return Date.parse(day + 'T' + item.start);
    }
    items.sort((a, b) => {
      const left = start(a), right = start(b);
      return left === right ? a.id - b.id : left - right;
    });
    return { day, items };
  });
}
