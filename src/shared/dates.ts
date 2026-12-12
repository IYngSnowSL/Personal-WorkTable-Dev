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

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: new Date(timestamp).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(timestamp);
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
