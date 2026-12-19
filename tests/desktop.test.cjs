const assert = require('node:assert/strict');
const fs = require('node:fs');
const { basename, dirname, join, resolve } = require('node:path');
const { test } = require('node:test');
const { _electron } = require('playwright-core');
const { addDays, localDay, timeInput } = require('../out/electron/shared/dates');

async function click(page, name) {
  await page.getByRole('button', { name, exact: true }).click();
}

async function dialogRoutes(application, folder, output) {
  await application.evaluate(({ dialog }, values) => {
    dialog.showOpenDialog = async (_window, options) => {
      const pathname = options.properties.includes('openFile') ? values.output : values.folder;
      return { canceled: false, filePaths: [pathname] };
    };
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: values.output });
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  }, { folder, output });
}

test('桌面端在隔离工作区完成任务、月历、托盘与两种恢复', { timeout: 100_000 }, async (t) => {
  const testDirectory = resolve(__dirname, '../test-results');
  fs.mkdirSync(testDirectory, { recursive: true });
  const parent = fs.realpathSync(testDirectory);
  const root = fs.mkdtempSync(join(parent, 'personal-workspace-desktop-'));
  const profile = join(root, 'profile');
  const workspace = join(root, 'workspace');
  const restored = join(root, 'restored');
  const backup = join(root, 'test.pwsbackup');
  for (const folder of [profile, workspace, restored]) fs.mkdirSync(folder);
  const exe = process.env.PWS_EXECUTABLE;
  const args = exe ? [] : [resolve(__dirname, '..')];
  args.push('--user-data-dir=' + profile);
  if (process.env.PWS_DIAGNOSTIC_NO_SANDBOX === '1') {
    args.push('--no-sandbox');
    t.diagnostic('此轮仅验证桌面流程，Chromium 沙箱以独立诊断参数关闭。');
  }
  const options = { args, ...(exe ? { executablePath: exe } : {}) };
  const diagnostics = [];
  const external = [];
  async function launch() {
    const application = await _electron.launch(options);
    const page = await application.firstWindow();
    page.on('pageerror', (error) => diagnostics.push(error.message));
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) external.push(request.url());
    });
    await page.context().setOffline(true);
    await page.locator('.app-shell').waitFor();
    if (process.env.PWS_DIAGNOSTIC_NO_SANDBOX !== '1') {
      assert.equal(await application.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox')), false);
    }
    return { application, page };
  }
  async function screenshot(page, name) {
    if (!process.env.PWS_SCREENSHOTS) return;
    fs.mkdirSync(process.env.PWS_SCREENSHOTS, { recursive: true });
    if (name === 'workspace') {
      await page.getByRole('status').waitFor({ state: 'hidden' });
      await page.getByRole('heading', { name: '今日工作台' }).waitFor();
    }
    await page.screenshot({ path: join(process.env.PWS_SCREENSHOTS, name + '.png') });
  }
  let current;
  t.after(async () => {
    await current?.application.close();
    assert.equal(dirname(fs.realpathSync(root)), parent);
    assert.match(basename(root), /^personal-workspace-desktop-/);
    fs.rmSync(root, { recursive: true, force: true });
  });

  current = await launch();
  const { application, page } = current;
  assert.equal(await application.evaluate(() => process.versions.electron), '45.7.0');
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  await page.getByRole('heading', { name: '选择你的工作区' }).waitFor();
  assert.equal(await page.getByLabel('登录 Windows 后从托盘启动').isChecked(), true);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await screenshot(page, 'setup');
  await dialogRoutes(application, workspace, backup);
  await click(page, '选择工作区目录');
  await page.getByRole('heading', { name: '今日工作台' }).waitFor();
  const today = localDay();
  const due = addDays(today, (5 - new Date().getDay() + 7) % 7 || 7);

  await click(page, '新建待办');
  await page.getByLabel('标题', { exact: true }).fill('完成实验报告初稿');
  assert.equal(await page.getByLabel('计划日').inputValue(), today);
  await page.getByLabel('截止日期').fill(due);
  await page.getByLabel('添加一条提醒').check();
  await page.getByLabel('提醒时间').fill(timeInput(Date.now() + 3_600_000));
  await screenshot(page, 'editor');
  await click(page, '保存');
  await page.getByText('完成实验报告初稿', { exact: true }).first().waitFor();
  await click(page, '新建待办');
  await page.getByLabel('标题', { exact: true }).fill('整理上周阅读笔记');
  await page.getByLabel('计划日').fill(addDays(today, -1));
  await click(page, '保存');
  await page.getByText('错过计划', { exact: true }).waitFor();

  await click(page, '新建待办');
  await page.getByLabel('标题', { exact: true }).fill('提交图表修订稿');
  await page.getByLabel('截止日期').fill(addDays(today, -1));
  await click(page, '保存');
  await page.getByText('已逾期', { exact: true }).waitFor();
  await click(page, '收集箱');
  await page.getByLabel('快速收集待办').fill('借阅植物图鉴');
  await click(page, '收集');
  await page.getByText('借阅植物图鉴', { exact: true }).waitFor();
  assert.equal(await page.getByText('错过计划', { exact: true }).count(), 0);
  await click(page, '月历');
  if (!(await page.getByRole('button', { name: due, exact: true }).count())) await click(page, '下个月');
  await click(page, due);
  await page.locator('.calendar-detail').getByText('完成实验报告初稿', { exact: true }).waitFor();
  await click(page, '新建日程');
  assert.equal(await page.getByLabel('开始日期').inputValue(), due);
  await page.getByLabel('开始日期').fill(today);
  await page.getByLabel('全天日程').uncheck();
  assert.equal(await page.getByLabel('开始时间').inputValue(), today + 'T09:00');
  await page.getByLabel('开始时间').fill(due + 'T11:00');
  await page.getByLabel('全天日程').check();
  assert.equal(await page.getByLabel('开始日期').inputValue(), due);
  await click(page, '取消');
  await page.keyboard.press('Control+n');
  assert.equal(await page.getByLabel('开始日期').inputValue(), due);
  await click(page, '取消');
  await click(page, '今天');
  await click(page, '新建日程');
  await page.getByLabel('标题', { exact: true }).fill('项目进度同步');
  await page.getByLabel('全天日程').uncheck();
  await click(page, '保存');
  await click(page, '工作台');
  await page.locator('.timeline').getByText('项目进度同步', { exact: true }).waitFor();
  await page.locator('.week-day.current').getByText('项目进度同步', { exact: true }).waitFor();

  await screenshot(page, 'workspace');
  await click(page, '月历');
  await screenshot(page, 'calendar');
  await click(page, '工作台');
  await page.setViewportSize({ width: 1024, height: 640 });
  assert.ok(await page.locator('.content').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await screenshot(page, 'compact');
  await click(page, '切换深色');
  await screenshot(page, 'dark');
  await page.setViewportSize({ width: 1360, height: 810 });

  await click(page, '设置');
  await click(page, '保存备份');
  await page.getByRole('status').filter({ hasText: '备份已保存' }).waitFor();
  assert.ok(fs.statSync(backup).size > 4096);
  await click(page, '工作台');
  await click(page, '完成 完成实验报告初稿');
  await page.getByRole('status').filter({ hasText: '已完成待办' }).waitFor();
  await click(page, '打开提醒中心');
  await page.getByText(/已取消/).waitFor();

  await click(page, '设置');
  await application.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
  });
  await click(page, '替换当前工作区');
  await page.getByRole('button', { name: '替换当前工作区' }).waitFor();
  await click(page, '打开提醒中心');
  await page.getByText(/已取消/).waitFor();
  assert.equal(fs.existsSync(join(workspace, 'protection')), false);
  await dialogRoutes(application, workspace, backup);
  await click(page, '设置');
  const priorSession = await page.evaluate(async () => (await window.workspace.request('settings')).value.session);
  await application.evaluate(() => {
    const sqlite = process.getBuiltinModule('node:sqlite');
    const backup = sqlite.backup;
    sqlite.backup = async (...args) => {
      sqlite.backup = backup;
      await new Promise(resolve => {
        globalThis.releaseCopy = resolve;
        setTimeout(resolve, 15000).unref();
      });
      return backup(...args);
    };
  });
  await click(page, '替换当前工作区');
  try {
    await application.evaluate(async () => {
      for (let i = 0; i < 100 && !globalThis.releaseCopy; i++) await new Promise(r => setTimeout(r, 30));
      if (!globalThis.releaseCopy) throw Error('没有进入备份复制阶段');
    });
    assert.equal(await page.locator('.app-shell').evaluate(el => el.inert), true);
    await page.keyboard.press('Control+n');
    assert.equal(await page.locator('dialog[open]').count(), 0);
  } finally {
    await application.evaluate(() => globalThis.releaseCopy?.());
  }
  await page.getByRole('status').filter({ hasText: '工作区已替换' }).waitFor();
  const stale = await page.evaluate((session) => window.workspace.request('deleteTask', 1, session), priorSession);
  assert.equal(stale.ok, false);
  assert.match(stale.message, /工作区已变更/);
  assert.ok(fs.readdirSync(join(workspace, 'protection')).some((file) => file.endsWith('.pwsbackup')));
  await dialogRoutes(application, restored, backup);
  await click(page, '恢复到新目录');
  await page.getByRole('status').filter({ hasText: '工作区已恢复' }).waitFor();
  await page.getByText(restored, { exact: true }).waitFor();
  assert.ok(fs.existsSync(join(workspace, 'workspace.sqlite')));

  const hidden = await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.close();
    return BrowserWindow.getAllWindows().includes(window) && !window.isVisible();
  });
  assert.equal(hidden, true);
  await application.close();
  current = await launch();
  await current.page.getByText('完成实验报告初稿', { exact: true }).first().waitFor();
  await current.page.getByText('错过计划', { exact: true }).waitFor();
  assert.equal(await current.page.locator('html').getAttribute('data-theme'), 'dark');
  await current.page.getByRole('button', { name: /错过计划.*重新安排/ }).click();
  assert.equal(await current.page.getByLabel('计划日').inputValue(), addDays(today, -1));
  await current.page.getByLabel('计划日').fill(today);
  await click(current.page, '保存');
  await current.page.getByText('错过计划', { exact: true }).waitFor({ state: 'detached' });
  if (process.env.PWS_TEST_NOTIFICATION === '1') {
    const reminderId = await current.page.evaluate(async () => {
      const snapshot = await window.workspace.request('snapshot');
      const task = snapshot.value.tasks.find((item) => item.title === '完成实验报告初稿');
      const result = await window.workspace.request('saveReminder', {
        entity: { kind: 'task', id: task.id }, fireAt: Date.now() + 2000,
      }, (await window.workspace.request('settings')).value.session);
      return result.value.id;
    });
    let status = 'pending';
    const deadline = Date.now() + 18000;
    while (['pending', 'sending'].includes(status) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      status = await current.page.evaluate(async (id) => {
        const result = await window.workspace.request('snapshot');
        return result.value.reminders.find((r) => r.id === id).status;
      }, reminderId);
    }
    assert.equal(status, 'sent');
    t.diagnostic('本机 Windows 通知返回 show 事件。');
  }
  await current.application.close();
  current = null;
  const startup = await _electron.launch({ ...options, args: [...args, '--startup'] });
  try {
    const state = await startup.evaluate(async ({ app, BrowserWindow }) => {
      await app.whenReady();
      return { ready: app.isReady(), windows: BrowserWindow.getAllWindows().length };
    });
    assert.deepEqual(state, { ready: true, windows: 0 });
    await startup.evaluate(({ app }) => { app.emit('second-instance'); });
    const reopened = await startup.firstWindow();
    await reopened.getByRole('heading', { name: '今日工作台' }).waitFor();
    await reopened.getByText('完成实验报告初稿', { exact: true }).first().waitFor();
    t.diagnostic('启动参数进入托盘，模拟再次启动后可打开首页。');
  } finally {
    await startup.close();
  }
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(external, []);
});
