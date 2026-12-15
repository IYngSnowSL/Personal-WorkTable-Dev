const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join,resolve,dirname,basename} = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {_electron} = require('playwright-core');
const {localDay,addDays} = require('../out/electron/shared/dates');

test('大样本首屏、翻页和跨页筛选', {timeout:120000}, async t=>{
  const parent = resolve(__dirname,'../test-results');
  fs.mkdirSync(parent,{recursive:true});
  const root = fs.mkdtempSync(join(fs.realpathSync(parent),'list-trial-'));
  const folder = join(root,'workspace');
  fs.mkdirSync(folder);
  const exe = process.env.PWS_EXECUTABLE;
  const launch = () => _electron.launch({...(exe && {executablePath:exe}),
    args:[...(exe?[]:[resolve(__dirname,'..')]), '--user-data-dir='+join(root,'profile')]});
  let app;
  t.after(async ()=>{
    await app?.close();
    assert.equal(dirname(fs.realpathSync(root)),fs.realpathSync(parent));
    assert.match(basename(root),/^list-trial-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root,{recursive:true,force:true});
  });
  app = await launch();
  const setup = await app.firstWindow();
  await app.evaluate(({dialog},dir)=>{
    dialog.showOpenDialog = async ()=>({canceled:false,filePaths:[dir]});
  },folder);
  await setup.getByRole('button',{name:'选择工作区目录'}).click();
  await setup.getByRole('heading',{name:'今日工作台'}).waitFor();
  await app.close();
  app = null;
  const db = new DatabaseSync(join(folder,'workspace.sqlite'));
  try {
    db.exec('BEGIN');
    const task = db.prepare("INSERT INTO tasks(title,details,priority,status,inbox,due_date) VALUES(?,'','normal','todo',0,?)");
    const event = db.prepare("INSERT INTO events(title,details,all_day,start_date,end_date) VALUES(?,'',1,?,?)");
    const reminder = db.prepare("INSERT INTO reminders(task_id,title,fire_at,status,read_at) VALUES(?,?,?,'sent',?)");
    const today = localDay();
    for (let i=1;i<=3000;i++) {
      const day = addDays(today,1+(i%180));
      const title = '复习编号'+String(i).padStart(4,'0');
      task.run(title,day);
      event.run('课程讨论'+i,day,day);
      reminder.run(i,title,Date.now()-86400000,Date.now());
    }
    db.exec('COMMIT');
  } finally { db.close(); }
  app = await launch();
  t.diagnostic('版本 '+await app.evaluate(({app})=>app.getVersion()));
  const page = await app.firstWindow();
  await page.setViewportSize({width:1440,height:900});
  await page.context().setOffline(true);
  await page.locator('.upcoming button').first().waitFor();
  for (const [name,selector] of [['待办事项','.task-row'],['提醒','.reminder-row'],['月历','.day-cell']]) {
    const times = await page.evaluate(async ({name,selector})=>{
      const nav = label => Array.from(document.querySelectorAll('button.nav-item')).find(el=>el.innerText.trim()===label);
      const results=[];
      for (let i=0;i<4;i++) {
        nav('工作台').click();
        await new Promise(requestAnimationFrame);
        const button = nav(name);
        const start = performance.now();
        button.click();
        await Promise.resolve();
        document.querySelector(selector).getBoundingClientRect();
        const layout = performance.now()-start;
        const transitions = document.querySelector('main').getAnimations({subtree:true});
        await Promise.allSettled(transitions.map(a=>a.finished));
        if (i) results.push([layout,performance.now()-start]);
      }
      return results;
    },{name,selector});
    const median = n=>times.map(pair=>pair[n]).sort((a,b)=>a-b)[1].toFixed(1);
    t.diagnostic(name+' 首屏 '+median(0)+' ms，动效结束 '+median(1)+' ms');
    assert.equal(await page.locator(selector).count(), name==='月历'?42:50);
    if (name==='月历') continue;
    await page.getByRole('button',{name:'下一页',exact:true}).click();
    await page.getByText('2 / 60',{exact:true}).waitFor();
    if (name==='待办事项') {
      const target = await page.locator('.task-title').first().innerText();
      await page.getByRole('button',{name:'上一页',exact:true}).click();
      await page.getByLabel('搜索待办').fill(target);
      await page.getByText(target,{exact:true}).waitFor();
      assert.equal(await page.locator('.task-row').count(),1);
    }
  }
});
