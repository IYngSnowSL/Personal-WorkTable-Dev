const assert = require('node:assert/strict');
const fs = require('node:fs');
const { basename, dirname, join } = require('node:path');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { DATABASE_NAME, openDatabase } = require('../out/electron/main/database');
const { Workspaces } = require('../out/electron/main/workspaces');
const { RECOVERY_MS, WorkspaceService } = require('../out/electron/main/service');
const { Scheduler } = require('../out/electron/main/scheduler');
const { AgentWorkspaceV1 } = require('../out/electron/main/agent');
const { taskFlags, onDay, dayDate } = require('../out/electron/shared/dates');

const baseTask = {
  title: '复习数据库',
  details: '检查更新后的练习',
  status: 'todo',
  priority: 'normal',
  inbox: false,
  planDate: '2026-12-10',
  dueDate: '2026-12-11',
};
const now = Date.UTC(2026, 11, 10, 2);

function fixture(t) {
  const temp = join(__dirname, '../test-results');
  fs.mkdirSync(temp, { recursive: true });
  const parent = fs.realpathSync(temp);
  const cleanups = [];
  const root = fs.mkdtempSync(join(parent, 'personal-workspace-test-'));
  const mkdir = (name) => {
    const directory = join(root, name);
    fs.mkdirSync(directory);
    return directory;
  };
  t.after(() => {
    for (const close of cleanups) close();
    assert.equal(dirname(fs.realpathSync(root)), parent);
    assert.match(basename(root), /^personal-workspace-test-/);
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, mkdir, cleanups };
}

test('计划、截止、错过、逾期与未安排各自独立，重启后仍保存', (t) => {
  const { root } = fixture(t);
  const file = join(root, DATABASE_NAME);
  let service = new WorkspaceService(openDatabase(file, true), () => now);
  const task = service.writeTask(null, baseTask);
  const inbox = service.writeTask(null, { ...baseTask, title: '随手记', inbox: true, planDate: null, dueDate: null });
  assert.deepEqual(taskFlags(task, '2026-12-10'), { overdue: false, missed: false, planned: true, due: false });
  assert.deepEqual(taskFlags(task, '2026-12-11'), { overdue: false, missed: true, planned: false, due: true });
  assert.deepEqual(taskFlags(task, '2026-12-12'), { overdue: true, missed: true, planned: false, due: false });
  assert.deepEqual(taskFlags(inbox, '2026-12-12'), { overdue: false, missed: false, planned: false, due: false });
  assert.throws(() => service.writeTask(null, { ...baseTask, dueDate: '2026-02-30' }), /有效的日期/);
  service.close();
  service = new WorkspaceService(openDatabase(file, false), () => now);
  assert.equal(service.task(task.id).planDate, '2026-12-10');
  assert.equal(service.task(inbox.id).inbox, true);
  assert.equal(service.setTaskStatus(task.id, 'done').completedAt, now);
  assert.equal(service.setTaskStatus(task.id, 'todo').completedAt, null);
  service.close();
});

test('全天日程包含结束日，有时刻的日程在午夜边界只投影一天', (t) => {
  const { root } = fixture(t);
  const service = new WorkspaceService(openDatabase(join(root, DATABASE_NAME), true));
  const task = service.writeTask(null, baseTask);
  const event = service.writeEvent(null, {
    title: '研讨', details: '', taskId: task.id, allDay: true,
    startDate: '2026-12-10', endDate: '2026-12-11',
  });
  assert.equal(onDay(event, '2026-12-11'), true);
  assert.equal(onDay(event, '2026-12-12'), false);
  const timed = service.writeEvent(null, {
    title: '夜间活动', details: '', taskId: null, allDay: false,
    startsAt: dayDate('2026-12-11').getTime() - 3600_000, endsAt: dayDate('2026-12-11').getTime(),
  });
  assert.equal(onDay(timed, '2026-12-10'), true);
  assert.equal(onDay(timed, '2026-12-11'), false);
  service.deleteTask(task.id);
  assert.equal(service.event(event.id).taskId, null);
  service.close();
});

test('完成任务取消待发提醒，重新打开不重新激活，删除保留提醒历史', (t) => {
  const { root } = fixture(t);
  const service = new WorkspaceService(openDatabase(join(root, DATABASE_NAME), true), () => now);
  const task = service.writeTask(null, baseTask);
  const ref = { kind: 'task', id: task.id };
  const reminder = service.writeReminder(ref, now + 5_000);
  assert.equal(service.writeReminder(ref, now + 5_000).id, reminder.id);
  service.setTaskStatus(task.id, 'done');
  assert.throws(() => service.writeReminder(ref, now + 10_000), /未完成/);
  service.setTaskStatus(task.id, 'todo');
  assert.deepEqual(service.snapshot().reminders.map((item) => item.status), ['cancelled']);
  const sent = service.writeReminder(ref, now);
  assert.equal(service.claim(now, 0).id, sent.id);
  service.finish(sent.id, 'sent');
  service.markRead(sent.id, true);
  service.deleteTask(task.id);
  const history = service.snapshot().reminders.find((item) => item.id === sent.id);
  assert.deepEqual([history.status, history.title, history.entity, history.readAt], ['sent', baseTask.title, null, now]);
  service.close();
});

test('启动补发恰好 72 小时的提醒，旧提醒留档，已发送和发送中重启后不重发', (t) => {
  const { root } = fixture(t);
  const path = join(root, DATABASE_NAME);
  const service = new WorkspaceService(openDatabase(path, true));
  const task = service.writeTask(null, baseTask);
  const entity = { kind: 'task', id: task.id };
  const old = service.writeReminder(entity, now - RECOVERY_MS - 1);
  const boundary = service.writeReminder(entity, now - RECOVERY_MS);
  const recent = service.writeReminder(entity, now - 50_000);
  const upcoming = service.writeReminder(entity, now + 10_000);
  const delivered = [];
  const scheduler = new Scheduler(() => service, (item) => {
    delivered.push(item.id);
    service.finish(item.id, 'sent');
  }, () => {});
  scheduler.startWorkspace(now);
  scheduler.scan(now + 2_000);
  scheduler.scan(now + 10_000);
  assert.deepEqual(delivered, [boundary.id, recent.id, upcoming.id]);
  const states = new Map(service.snapshot().reminders.map((item) => [item.id, item]));
  assert.deepEqual([states.get(old.id).status, states.get(boundary.id).recovered, states.get(upcoming.id).recovered],
    ['missed', true, false]);
  const interrupted = service.writeReminder(entity, now + 11_000);
  assert.equal(service.claim(now + 11_000, 0).id, interrupted.id);
  service.close();
  const reopened = new WorkspaceService(openDatabase(path, false));
  const duplicates = [];
  new Scheduler(() => reopened, (item) => duplicates.push(item.id), () => {}).startWorkspace(now + 12_000);
  assert.deepEqual(duplicates, []);
  assert.equal(reopened.snapshot().reminders.find((item) => item.id === interrupted.id).status, 'uncertain');
  reopened.close();
});

test('备份恢复到新目录和替换均可用，替换保留保护副本', async (t) => {
  const { root, mkdir } = fixture(t);
  const prefs = join(root, 'settings', 'workspace.json');
  const source = mkdir('working');
  const target = mkdir('restored');
  const workspaces = new Workspaces(prefs, () => {});
  workspaces.choose(source);
  workspaces.service().writeTask(null, baseTask);
  const backup = await workspaces.backup(join(root, 'manual'));
  assert.match(backup, /\.pwsbackup$/);
  workspaces.service().writeTask(null, { ...baseTask, title: '备份后新增' });
  const replace = await workspaces.restore(backup, 'replace');
  assert.equal(workspaces.service().snapshot().tasks.length, 1);
  const safety = new DatabaseSync(replace.safetyBackup, { readOnly: true });
  assert.equal(safety.prepare('SELECT COUNT(*) AS count FROM tasks').get().count, 2);
  safety.close();
  await workspaces.restore(backup, 'new', target);
  assert.equal(workspaces.service().snapshot().tasks.length, 1);
  assert.equal(workspaces.settings().directory, target);
  assert.equal(fs.existsSync(join(source, DATABASE_NAME)), true);
  workspaces.close();
  const reopened = new Workspaces(prefs, () => {});
  reopened.start();
  assert.equal(reopened.settings().directory, target);
  assert.equal(reopened.service().snapshot().tasks[0].title, baseTask.title);
  reopened.close();
});

test('损坏备份和替换中途错误均保留当前数据，拒绝非空恢复目录', async (t) => {
  const { root, mkdir } = fixture(t);
  const source = mkdir('working');
  const occupied = mkdir('occupied');
  fs.writeFileSync(join(occupied, 'other.txt'), '保留');
  const workspaces = new Workspaces(join(root, 'prefs.json'), () => {});
  workspaces.choose(source);
  workspaces.service().writeTask(null, baseTask);
  const backup = await workspaces.backup(join(root, 'valid.pwsbackup'));
  const bad = join(root, 'broken.pwsbackup');
  fs.writeFileSync(bad, 'corrupt');
  await assert.rejects(workspaces.restore(bad, 'replace'), /备份无法读取/);
  await assert.rejects(workspaces.restore(backup, 'new', occupied), /空目录/);
  workspaces.service().writeTask(null, { ...baseTask, title: '保留这个待办' });

  const actualRename = fs.renameSync;
  const patch = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === join(source, DATABASE_NAME)) throw Object.assign(new Error('simulated lock'), { code: 'EPERM' });
    actualRename(from, to);
  });
  await assert.rejects(workspaces.restore(backup, 'replace'), /恢复中断，已继续使用/);
  patch.mock.restore();
  assert.equal(workspaces.service().snapshot().tasks.length, 2);
  assert.equal(fs.readFileSync(join(occupied, 'other.txt'), 'utf8'), '保留');
  workspaces.close();
});

test('助手读、增、改独立授权，整批在数据校验失败后回滚', (t) => {
  const { root } = fixture(t);
  const service = new WorkspaceService(openDatabase(join(root, DATABASE_NAME), true));
  const agent = new AgentWorkspaceV1(service);
  assert.throws(() => agent.query({}), /读取授权/);
  assert.throws(() => agent.write({}, { entity: 'task', id: null, value: baseTask }), /写入的授权/);
  const { value } = agent.write({ create: true }, { entity: 'task', id: null, value: baseTask });
  assert.throws(() => agent.write({ create: true }, { entity: 'task', id: value.id, value: baseTask }), /写入的授权/);
  agent.write({ update: true }, { entity: 'task', id: value.id, value: { ...baseTask, title: '授权修改' } });
  assert.throws(() => agent.batch({ create: true }, [
    { entity: 'task', id: null, value: baseTask },
    { entity: 'task', id: null, value: { ...baseTask, title: '' } },
  ]), /请填写标题/);
  assert.deepEqual(agent.query({ read: true }).tasks.map((item) => item.title), ['授权修改']);
  service.close();
});

test('工作区、备份和恢复路径不能落在可被卸载的程序目录', async (t) => {
  const { root, mkdir } = fixture(t);
  const install = mkdir('installed');
  const nested = join(install, 'nested');
  fs.mkdirSync(nested);
  const workspace = mkdir('user-workspace');
  const controller = new Workspaces(join(root, 'prefs.json'), () => {}, install);
  assert.throws(() => controller.choose(nested), /安装目录之外/);
  controller.choose(workspace);
  const backup = await controller.backup(join(root, 'backup'));
  await assert.rejects(controller.backup(join(nested, 'backup')), /安装目录之外/);
  await assert.rejects(controller.restore(backup, 'new', nested), /安装目录之外/);
  assert.equal(fs.readdirSync(nested).length, 0);
  controller.close();
});

test('拒绝业务数据损坏、缺表及多出触发器的同版本文件，当前工作区不变', async (t) => {
  const { root, mkdir, cleanups } = fixture(t);
  const work = new Workspaces(join(root, 'prefs.json'), () => {});
  cleanups.push(() => work.close());
  const active = mkdir('active');
  work.choose(active);
  work.service().writeTask(null, baseTask);
  const bad = mkdir('bad');
  for (const sql of [
    "UPDATE tasks SET plan_date='2026-02-30'",
    'DROP TABLE reminders',
    "CREATE TRIGGER extra AFTER INSERT ON tasks BEGIN DELETE FROM tasks; END",
    "INSERT INTO reminders(title, fire_at) VALUES('无关联', 1234)",
  ]) {
    const backup = await work.backup(join(root, 'copy-' + sql.length));
    const db = new DatabaseSync(backup);
    db.exec(sql);
    db.close();
    fs.copyFileSync(backup, join(bad, DATABASE_NAME));
    await assert.rejects(work.restore(backup, 'replace'));
    assert.throws(() => work.choose(bad));
    assert.equal(work.settings().directory, active);
    assert.equal(work.service().snapshot().tasks[0].title, baseTask.title);
    assert.equal(fs.existsSync(join(active, 'protection')), false);
  }
});

test('重新启动也拒绝把安装目录里的数据当作工作区', (t) => {
  const { root, mkdir, cleanups } = fixture(t);
  const app = mkdir('app');
  const prefs = join(root, 'prefs.json');
  openDatabase(join(app, DATABASE_NAME), true).close();
  fs.writeFileSync(prefs, JSON.stringify({ directory: app, login: true }));
  const work = new Workspaces(prefs, () => {}, app);
  cleanups.push(() => work.close());
  work.start();
  assert.equal(work.available(), null);
  assert.match(work.settings().issue, /工作区/);
});

test('唤醒时按原时间逐条补发，取消的任务不再提醒', (t) => {
  const { root, cleanups } = fixture(t);
  const service = new WorkspaceService(openDatabase(join(root, DATABASE_NAME), true));
  cleanups.push(() => service.close());
  const sent = [];
  const scheduler = new Scheduler(() => service, (item) => {
    sent.push([item.fireAt, item.recovered]);
    service.finish(item.id, 'sent');
  }, () => {});
  const first = service.writeTask(null, baseTask);
  const second = service.writeTask(null, baseTask);
  scheduler.startWorkspace(now - RECOVERY_MS * 2);
  for (const time of [now - 1, now - RECOVERY_MS, now - RECOVERY_MS - 1]) {
    service.writeReminder({ kind: 'task', id: first.id }, time);
  }
  service.writeReminder({ kind: 'task', id: second.id }, now - 5000);
  service.setTaskStatus(second.id, 'cancelled');
  scheduler.resume(now);
  scheduler.scan(now + 1000);
  assert.deepEqual(sent, [[now - RECOVERY_MS, true]]);
  scheduler.scan(now + 2000);
  scheduler.scan(now + 4000);
  assert.deepEqual(sent, [[now - RECOVERY_MS, true], [now - 1, true]]);
});

test('替换已经落盘但首次重开失败时，从保护快照恢复原内容', async (t) => {
  const { root, mkdir, cleanups } = fixture(t);
  const prefs = join(root, 'prefs.json');
  const directory = mkdir('working');
  const work = new Workspaces(prefs, () => {});
  cleanups.push(() => work.close());
  work.choose(directory);
  work.service().writeTask(null, baseTask);
  const backup = await work.backup(join(root, 'earlier'));
  const latest = { ...baseTask, title: '备份之后的更改' };
  work.service().writeTask(null, latest);
  const database = require('../out/electron/main/database');
  const original = database.openDatabase;
  let openAttempts = 0;
  let countAfterSwap;
  t.mock.method(database, 'openDatabase', (path, create) => {
    if (path === join(directory, DATABASE_NAME) && ++openAttempts === 1) {
      const swapped = new DatabaseSync(path, { readOnly: true });
      try {
        countAfterSwap = swapped.prepare('SELECT COUNT(*) AS total FROM tasks').get().total;
      } finally {
        swapped.close();
      }
      throw new Error('simulated error after replacement');
    }
    return original(path, create);
  });
  await assert.rejects(work.restore(backup, 'replace'), /已继续使用/);
  assert.equal(countAfterSwap, 1);
  assert.equal(openAttempts, 2);
  assert.equal(work.working(), false);
  assert.deepEqual(work.service().snapshot().tasks.map((record) => record.title), [latest.title, baseTask.title]);
  work.close();
  work.start();
  assert.equal(work.service().snapshot().tasks.length, 2);
});

test('助手混合批次遇到未授权的修改时，连同先前新增的日程一起回滚', (t) => {
  const { root, cleanups } = fixture(t);
  const service = new WorkspaceService(openDatabase(join(root, DATABASE_NAME), true));
  cleanups.push(() => service.close());
  const task = service.writeTask(null, baseTask);
  const agent = new AgentWorkspaceV1(service);
  const event = {
    title: '联动检查', details: '', taskId: task.id, allDay: true,
    startDate: '2026-12-12', endDate: '2026-12-12',
  };
  const changes = [
    { entity: 'event', id: null, value: event },
    { entity: 'task', id: task.id, value: { ...baseTask, title: '批量修改' } },
  ];
  assert.throws(() => agent.batch({ create: true }, changes), /授权/);
  assert.equal(service.snapshot().events.length, 0);
  const result = agent.batch({ create: true, update: true }, changes);
  assert.equal(result[0].value.taskId, task.id);
  assert.equal(result[1].value.title, '批量修改');
  assert.throws(() => agent.batch({ create: true }, [ { entity: 'delete', id: null } ]), /只接受/);
  assert.throws(() => agent.batch({ create: true }, Array(501).fill(changes[0])), /500/);
});
