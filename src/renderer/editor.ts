import type { CalendarEvent, EntityRef, Task } from '../shared/model';

export type Editor =
  | { kind: 'task'; value: Task | null; inbox: boolean; planDate: string | null }
  | { kind: 'event'; value: CalendarEvent | null; day: string }
  | { kind: 'reminder'; entity?: EntityRef };
