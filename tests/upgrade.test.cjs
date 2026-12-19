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
  const development = !initial && process.env.PWS_EXPECT_VERSION==='development';
  const application = await _electron.launch({
    ...(!development && {executablePath: process.env.PWS_EXECUTABLE || join(trial, 'app', 'Personal Workspace.exe')}),
    args: [...(development ? [resolve(__dirname,'..')] : []),'--user-data-dir=' + profile],
  });
  t.after(() => application.close());
  const version = await application.evaluate(({ app }) => app.getVersion());
  const toSchema7 = development || (!initial && version === '0.8.0' && process.env.PWS_INITIAL_VERSION === '0.7.0');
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
  } else if (development) {
    assert.equal(await application.evaluate(({app})=>app.isPackaged),false);
    assert.equal(process.env.PWS_INITIAL_VERSION,'0.7.0');
  } else {
    assert.equal(version, process.env.PWS_EXPECT_VERSION ?? '0.2.0');
  }
  if (toSchema7) await page.locator('.week-days').waitFor();
  await page.getByRole('button', { name: '待办事项' }).click();
  await page.getByText(title, { exact: true }).click();
  assert.equal(await page.getByLabel('计划日').inputValue(), '2026-12-11');
  assert.equal(await page.getByLabel('截止日期', { exact: true }).inputValue(), '2026-12-18');
  if (initial && ['0.2.0','0.2.1','0.6.0','0.7.0'].includes(version)) {
    const result = await page.evaluate(async (version) => {
      const {session} = (await window.workspace.request('settings')).value;
      async function save(key,input) {
        const res = await window.workspace.request(key,input,session);
        if (!res.ok) throw Error(res.message);
        return res.value;
      }
      const term = await save('saveTerm',{id:null,name:'秋季学期',start:'2026-09-07',weeks:16});
      for (const weekday of [1,3]) await save('saveCourse',{id:null,termId:term.id,weekday,title:'高数',
        teacher:'陈老师',room:'教室'+weekday,firstWeek:1,lastWeek:16,start:'08:00',end:'09:40',cycle:'all'});
      const note = await save('saveNote',{id:null,folderId:null,title:'复习',revision:null,body:'初稿'});
      if (version === '0.6.0' || version === '0.7.0') {
        await save('login',false);
        await save('autoBackup',true);
        await save('saveProject',{id:null,title:'期末复习',details:''});
        localStorage.setItem('workspace-theme','dark');
        localStorage.setItem('workspace-motion','reduce');
        localStorage.setItem('workspace-collapsed','true');
      }
      return save('saveNote',{...note,body:'保留修订后的正文'});
    },version);
    assert.equal(result.revision,2);
  }
  if (toSchema7 || (!initial && version==='0.7.0' && process.env.PWS_INITIAL_VERSION==='0.6.0')) {
    const state = await page.evaluate(async () => {
      const {session,directory,autoBackup,login}=(await window.workspace.request('settings')).value;
      const note=(await window.workspace.request('note',1,session)).value;
      const projects=(await window.workspace.request('projects',undefined,session)).value;
      const table=(await window.workspace.request('timetable')).value;
      return {directory,autoBackup,login,body:note.body,revision:note.revision,
        project:projects[0].title,courses:table.courses.length,
        theme:document.documentElement.dataset.theme,motion:localStorage.getItem('workspace-motion'),
        sidebar:localStorage.getItem('workspace-collapsed')};
    });
    assert.deepEqual(state,{directory:require('node:fs').realpathSync(folder),autoBackup:true,login:false,
      body:'保留修订后的正文',revision:2,project:'期末复习',courses:2,theme:'dark',motion:'reduce',sidebar:'true'});
    t.diagnostic('升级保留工作区、待办、项目、课程、笔记修订、启动偏好、自动备份、主题、动效和侧栏设置。');
  }
  if (toSchema7) {
    const {readdirSync}=require('node:fs');
    const {validateBackup}=require('../out/electron/main/database');
    const dir=join(folder,'protection');
    const files=readdirSync(dir).filter(f=>f.startsWith('before-upgrade-'));
    assert.equal(files.length,1);
    for(const [file,schema] of [[join(dir,files[0]),6],[join(folder,'workspace.sqlite'),7]]) {
      const db=validateBackup(file);
      try {
        assert.equal(db.prepare('PRAGMA user_version').get().user_version,schema);
        assert.equal(db.prepare('SELECT title FROM tasks').get().title,title);
        if(schema===7) assert.equal(db.prepare('SELECT count(*) AS n FROM ideas').get().n,0);
      } finally {db.close();}
    }
    t.diagnostic('已校验 0.7.0 的模式 6 保护副本和升级后的模式 7 工作区。');
  }
  if (!initial && ['0.2.0','0.2.1','0.6.0'].includes(version)) {
    const { readdirSync } = require('node:fs');
    const { validateBackup } = require('../out/electron/main/database');
    const protection = join(folder,'protection');
    const files = readdirSync(protection).filter(f => f.startsWith('before-upgrade-'));
    assert.equal(files.length,1);
    const db = validateBackup(join(protection,files[0]));
    try {
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, {'0.2.0':1,'0.2.1':2,'0.6.0':3}[version]);
      assert.equal(db.prepare('SELECT title FROM tasks').get().title, title);
      if (version === '0.2.1' || version === '0.6.0') {
        assert.equal(db.prepare('SELECT count(*) AS n FROM courses').get().n,2);
        const [table,note] = await page.evaluate(async () => {
          const {session} = (await window.workspace.request('settings')).value;
          return [(await window.workspace.request('timetable')).value,(await window.workspace.request('note',1,session)).value];
        });
        assert.deepEqual(table.courses.map(c=>[c.id,c.title,c.room,c.start,c.end,c.periodFrom]),
          [[1,'高数','教室1','08:00','09:40',null],[2,'高数','教室3','08:00','09:40',null]]);
        assert.notEqual(table.courses[0].groupId,table.courses[1].groupId);
        assert.equal(note.body,'保留修订后的正文');
        assert.equal(note.revision,2);
        if (version==='0.6.0') {
          const {DatabaseSync} = require('node:sqlite');
          const current = new DatabaseSync(join(folder,'workspace.sqlite'),{readOnly:true});
          try {
            assert.equal(current.prepare('PRAGMA user_version').get().user_version,6);
            assert.equal(current.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
            assert.deepEqual(current.prepare('PRAGMA foreign_key_check').all(),[]);
          } finally {current.close();}
        }
      }
    } finally { db.close(); }
  }
  t.diagnostic((development?'开发版':version) + ' 已在默认沙箱下读取测试待办。');
});
