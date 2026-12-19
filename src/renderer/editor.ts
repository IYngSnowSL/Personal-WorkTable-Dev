import type { CalendarEvent, EntityRef, Idea, Reminder, Task } from '../shared/model';

export type TaskSource = {kind:'idea'; value:Idea} | {kind:'reminder'; value:Reminder};

export type Editor =
  | { kind: 'task'; value: Task | null; inbox: boolean; planDate: string | null; source?:TaskSource }
  | { kind: 'idea'; value: Idea | null }
  | { kind: 'event'; value: CalendarEvent | null; day: string }
  | { kind: 'reminder'; entity?: EntityRef; idea?:Idea };
