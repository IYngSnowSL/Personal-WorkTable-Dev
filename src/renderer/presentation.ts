import type { CalendarEvent, Priority, ReminderStatus, TaskStatus } from '../shared/model';
import { dayDate, formatTime, timeInput } from '../shared/dates';

export const statusLabels: Record<TaskStatus, string> = {
  todo: '待处理', doing: '进行中', done: '已完成', cancelled: '已取消',
};

export const priorityLabels: Record<Priority, string> = { low: '低', normal: '普通', high: '高' };

export const reminderLabels: Record<ReminderStatus, string> = {
  pending: '待提醒', sending: '正在发送', sent: '已发送', missed: '错过 · 已留档',
  uncertain: '发送结果未知', failed: '发送失败', cancelled: '已取消',
};

export function dayLabel(day: string, weekday = false): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: dayDate(day).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    month: 'long', day: 'numeric', ...(weekday ? { weekday: 'long' } : {}),
  }).format(dayDate(day));
}

export function eventLabel(event: CalendarEvent, forDay: string): string {
  if (event.allDay) return '全天';
  const start = timeInput(event.startsAt);
  const end = timeInput(event.endsAt);
  if (start.slice(0, 10) !== forDay || end.slice(0, 10) !== forDay) {
    return formatTime(event.startsAt) + ' – ' + formatTime(event.endsAt);
  }
  return start.slice(11) + ' – ' + end.slice(11);
}
