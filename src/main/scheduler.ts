import type { Reminder } from '../shared/model';
import type { WorkspaceService } from './service';

type Delivery = (reminder: Reminder, workspace: WorkspaceService) => void;

export class Scheduler {
  private recoveryCutoff = 0;
  private lastScan = 0;
  private lastDelivery = 0;

  constructor(
    private readonly workspace: () => WorkspaceService | null,
    private readonly deliver: Delivery,
    private readonly changed: () => void,
  ) {}

  startWorkspace(now: number): void {
    this.lastDelivery = 0;
    this.lastScan = 0;
    this.recoveryCutoff = now;
    if (this.workspace()?.recoverInterrupted()) this.changed();
    this.scan(now);
  }

  resume(now: number): void {
    this.lastDelivery = 0;
    this.recoveryCutoff = now;
    this.scan(now);
  }

  scan(now: number): void {
    const workspace = this.workspace();
    if (!workspace) return;
    if (this.lastScan && (now < this.lastScan || now - this.lastScan > 15_000)) {
      this.lastDelivery = 0;
      this.recoveryCutoff = now;
    }
    this.lastScan = now;
    const parked = workspace.parkStale(this.recoveryCutoff || now);
    const reminder = now - this.lastDelivery >= 2_000 ? workspace.claim(now, this.recoveryCutoff) : undefined;
    if (reminder) {
      this.lastDelivery = now;
      try {
        this.deliver(reminder, workspace);
      } catch {
        workspace.finish(reminder.id, 'failed');
      }
    }
    if (parked || reminder) this.changed();
  }
}
