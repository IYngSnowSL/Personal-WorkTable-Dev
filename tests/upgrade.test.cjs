const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const { existsSync, mkdirSync } = require('node:fs');
const { join, basename, resolve } = require('node:path');
const { test } = require('node:test');

// Run against a dedicated installation twice, before and after updating it.
test('Windows 安装升级后重新打开同一份工作区', { timeout: 40000 }, async (t) => {
  const trial = resolve(process.env.PWS_TRIAL);
  assert.match(basename(trial), /^Personal-Workspace-Validation-[a-f0-9]{32}$/);
  const profile = join(trial, 'profile');
  const folder = join(trial, 'data');
  const initial = !existsSync(profile);
  if (initial) {
    mkdirSync(profile);
    mkdirSync(folder);
  }
  const application = await _electron.launch({
    executablePath: process.env.PWS_EXECUTABLE || join(trial, 'app', 'Personal Workspace.exe'),
    args: ['--user-data-dir=' + profile],
  });
  t.after(() => application.close());
  const version = await application.evaluate(({ app }) => app.getVersion());
  assert.equal(await application.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox')), false);
  const page = await application.firstWindow();
  await page.context().setOffline(true);
  const title = '升级测试 · 保留计划与截止日期';
  if (initial) {
    assert.equal(version, process.env.PWS_INITIAL_VERSION ?? '0.1.0');
    await application.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, folder);
    await page.getByRole('button', { name: '选择工作区目录' }).click();
    await page.getByRole('button', { name: '新建待办' }).click();
    await page.getByLabel('标题', { exact: true }).fill(title);
    await page.getByLabel('计划日').fill('2026-12-11');
    await page.getByLabel('截止日期', { exact: true }).fill('2026-12-18');
    await page.getByRole('button', { name: '保存' }).click();
  } else {
    assert.equal(version, process.env.PWS_EXPECT_VERSION ?? '0.2.0');
  }
  await page.getByRole('button', { name: '待办事项' }).click();
  await page.getByText(title, { exact: true }).click();
  assert.equal(await page.getByLabel('计划日').inputValue(), '2026-12-11');
  assert.equal(await page.getByLabel('截止日期', { exact: true }).inputValue(), '2026-12-18');
  if (!initial && version === '0.2.0') {
    const { readdirSync } = require('node:fs');
    const { validateBackup } = require('../out/electron/main/database');
    const protection = join(folder,'protection');
    const files = readdirSync(protection).filter(f => f.startsWith('before-upgrade-'));
    assert.equal(files.length,1);
    const db = validateBackup(join(protection,files[0]));
    try {
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
      assert.equal(db.prepare('SELECT title FROM tasks').get().title, title);
    } finally { db.close(); }
  }
  t.diagnostic(version + ' 已在默认沙箱下读取测试待办。');
});
