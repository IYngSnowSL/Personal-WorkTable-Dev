import type { CalendarEvent, EventInput, Snapshot, Task, TaskInput } from '../shared/model';
import type { WorkspaceService } from './service';
import { InputError, nullableId } from './validation';

export type AgentGrant = Readonly<{ read?: true; create?: true; update?: true }>;
export type AgentChange =
  | { entity: 'task'; id: number | null; value: TaskInput }
  | { entity: 'event'; id: number | null; value: EventInput };
export type AgentRecord =
  | { entity: 'task'; value: Task }
  | { entity: 'event'; value: CalendarEvent };

/** In-process contract. A future authenticated adapter must supply trusted grants. */
export class AgentWorkspaceV1 {
  readonly version = 1;

  constructor(private readonly workspace: WorkspaceService) {}

  query(grant: AgentGrant): Snapshot {
    if (grant.read !== true) throw new InputError('助手没有读取授权。');
    const {tasks,events,reminders} = this.workspace.snapshot();
    return {tasks,events,reminders:reminders.filter(item=>item.standaloneDetails===undefined)};
  }

  write(grant: AgentGrant, change: AgentChange): AgentRecord {
    return this.batch(grant, [change])[0];
  }

  batch(grant: AgentGrant, changes: readonly AgentChange[]): AgentRecord[] {
    if (!Array.isArray(changes) || changes.length < 1 || changes.length > 500) {
      throw new InputError('每批须包含 1 至 500 项操作。');
    }
    return this.workspace.atomic(() => changes.map((change) => {
      const id = nullableId(change?.id);
      const allowed = id === null ? grant.create : grant.update;
      if (allowed !== true) throw new InputError('助手没有执行该写入的授权。');
      if (change.entity === 'task') return { entity: 'task', value: this.workspace.writeTask(id, change.value) };
      if (change.entity === 'event') return { entity: 'event', value: this.workspace.writeEvent(id, change.value) };
      throw new InputError('助手接口只接受待办和日程。');
    }));
  }
}
