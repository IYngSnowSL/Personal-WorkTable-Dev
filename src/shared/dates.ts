import type { CalendarEvent, Task } from './model';

const pad = (n: number) => String(n).padStart(2, '0');

export function localDay(date = new Date()): string {
  return [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

export function dayDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const result = new Date(2000, 0, 1);
  result.setFullYear(year, month - 1, date);
  return result;
}

export function addDays(day: string, amount: number): string {
  const date = dayDate(day);
  date.setDate(date.getDate() + amount);
  return localDay(date);
}

export function timeInput(timestamp: number): string {
  const date = new Date(timestamp);
  return localDay(date) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

export function parseTimeInput(input: string): number {
  const value = new Date(input).getTime();
  if (!Number.isFinite(value) || timeInput(value) !== input) {
    throw new Error('这个本地时间不存在，请重新选择。');
  }
  return value;
}

const formats = new Map<string, Intl.DateTimeFormat>();
export function resetDateFormats() { formats.clear(); }

export function formatDate(date: Date, mode: 'time' | 'day' | 'weekday'): string {
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  const key = mode + year;
  let formatter = formats.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('zh-CN', mode === 'time'
      ? { year, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
      : { year, month: 'long', day: 'numeric', weekday: mode === 'weekday' ? 'long' : undefined });
    formats.set(key, formatter);
  }
  return formatter.format(date);
}

export function formatTime(timestamp: number): string {
  return formatDate(new Date(timestamp), 'time');
}

export function taskFlags(task: Task, today: string) {
  const active = task.status === 'todo' || task.status === 'doing';
  return {
    overdue: active && task.dueDate !== null && task.dueDate < today,
    missed: active && task.planDate !== null && task.planDate < today,
    planned: active && task.planDate === today,
    due: active && task.dueDate === today,
  };
}

export function onDay(event: CalendarEvent, day: string): boolean {
  if (event.allDay) return event.startDate <= day && event.endDate >= day;
  return event.startsAt < dayDate(addDays(day, 1)).getTime() && event.endsAt > dayDate(day).getTime();
}

export function calendarGrid(month: string, tasks: Task[], events: CalendarEvent[]) {
  const first = month + '-01';
  const offset = (dayDate(first).getDay() + 6) % 7;
  return calendarDays(addDays(first, -offset), 42, events, tasks);
}

export function calendarDays(first: string, length: number, events: CalendarEvent[], tasks: Task[] = []) {
  const grid = Array.from({ length }, (_, i) => ({
    day: addDays(first, i), tasks: [] as Task[], events: [] as CalendarEvent[],
  }));
  const byDay = new Map(grid.map(({ day }, i) => [day, i]));
  const low = grid[0].day, high = grid[grid.length - 1].day;
  for (const task of tasks) {
    const start = task.planDate ?? task.dueDate, end = task.dueDate ?? task.planDate;
    if (!start || !end || task.status === 'cancelled') continue;
    if (start > end) {
      // A late plan and its earlier deadline are independent markers.
      for (const day of [start, end]) {
        const i = byDay.get(day);
        if (i !== undefined) grid[i].tasks.push(task);
      }
    } else if (start <= high && end >= low) {
      const last = byDay.get(end > high ? high : end)!;
      for (let i = byDay.get(start < low ? low : start)!; i <= last; i++) grid[i].tasks.push(task);
    }
  }
  const from = +dayDate(low), until = +dayDate(addDays(high, 1));
  for (const event of events) {
    if (event.allDay ? event.startDate > high || event.endDate < low
      : event.startsAt >= until || event.endsAt <= from) continue;
    const start = event.allDay ? event.startDate : localDay(new Date(event.startsAt));
    // Timed events are half-open. Midnight belongs only to the preceding day.
    const end = event.allDay ? event.endDate : localDay(new Date(event.endsAt - 1));
    const last = byDay.get(end > high ? high : end)!;
    for (let i = byDay.get(start < low ? low : start)!; i <= last; i++) grid[i].events.push(event);
  }
  return grid;
}

export function statistics(tasks: Task[], from:string, to:string) {
  if (![from,to].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d) && localDay(dayDate(d))===d)
    || from>to || Date.parse(to)-Date.parse(from)>365*86_400_000) {
    throw new Error('请选择有效的起止日期，最多 366 天。');
  }
  const length = (Date.parse(to)-Date.parse(from))/86_400_000+1;
  const days = Array.from({length},(_,i)=>({day:addDays(from,i),due:0,completed:0}));
  const index = new Map(days.map(row=>[row.day,row]));
  let due=0,done=0,onTime=0,completed=0,cancelled=0;
  for (const task of tasks) {
    const bucket = task.dueDate && index.get(task.dueDate);
    if (task.status==='cancelled') {
      if (bucket) cancelled++;
      continue;
    }
    const actual = task.completedAt===null ? null : localDay(new Date(task.completedAt));
    if (bucket) {
      bucket.due++;
      due++;
      if (actual) {
        done++;
        if (actual <= bucket.day) onTime++;
      }
    }
    const day = actual && index.get(actual);
    if (day) {
      day.completed++;
      completed++;
    }
  }
  return { days, totals:{due,done,onTime,completed,cancelled,rate:due?Math.round(done/due*1000)/10:null} };
}
