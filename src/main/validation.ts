import type { EntityRef, EventInput, Priority, TaskInput, TaskStatus } from '../shared/model';
import { dayDate, localDay } from '../shared/dates';

export class InputError extends Error {}

export function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new InputError('提交的数据格式有误。');
  }
  return value as Record<string, unknown>;
}

export function id(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new InputError('记录编号无效。');
  }
  return value;
}

export function nullableId(value: unknown): number | null {
  return value === null ? null : id(value);
}

export function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new InputError('开关值无效。');
  return value;
}

export function text(value: unknown, max: number, label: string, required = false): string {
  if (typeof value !== 'string') throw new InputError(label + '格式有误。');
  const trimmed = value.trim();
  if (required && !trimmed) throw new InputError('请填写' + label + '。');
  if (trimmed.length > max) throw new InputError(label + '不能超过 ' + max + ' 个字符。');
  return trimmed;
}

export function day(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(dayDate(value).getTime()) || localDay(dayDate(value)) !== value) {
    throw new InputError('请选择有效的日期。');
  }
  return value;
}

export function timestamp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
      value < -62135596800000 || value > 253402300799999) {
    throw new InputError('请选择有效的时间。');
  }
  return value;
}

export function taskStatus(value: unknown): TaskStatus {
  if (value === 'todo' || value === 'doing' || value === 'done' || value === 'cancelled') return value;
  throw new InputError('待办状态无效。');
}

function priority(value: unknown): Priority {
  if (value === 'low' || value === 'normal' || value === 'high') return value;
  throw new InputError('优先级无效。');
}

export function task(value: unknown): TaskInput {
  const row = record(value);
  return {
    title: text(row.title, 200, '标题', true),
    details: text(row.details, 12000, '备注'),
    status: taskStatus(row.status),
    priority: priority(row.priority),
    inbox: flag(row.inbox),
    planDate: row.planDate === null ? null : day(row.planDate),
    dueDate: row.dueDate === null ? null : day(row.dueDate),
  };
}

export function calendarEvent(value: unknown): EventInput {
  const row = record(value);
  const base = {
    title: text(row.title, 200, '标题', true),
    details: text(row.details, 12000, '备注'),
    taskId: nullableId(row.taskId),
  };
  if (flag(row.allDay)) {
    const startDate = day(row.startDate);
    const endDate = day(row.endDate);
    if (endDate < startDate) throw new InputError('结束日期不能早于开始日期。');
    return { ...base, allDay: true, startDate, endDate };
  }
  const startsAt = timestamp(row.startsAt);
  const endsAt = timestamp(row.endsAt);
  if (endsAt <= startsAt) throw new InputError('结束时间必须晚于开始时间。');
  return { ...base, allDay: false, startsAt, endsAt };
}

export function entity(value: unknown): EntityRef {
  const row = record(value);
  if (row.kind !== 'task' && row.kind !== 'event') throw new InputError('提醒关联类型无效。');
  return { kind: row.kind, id: id(row.id) };
}
