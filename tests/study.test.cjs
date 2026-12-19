const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, resolve, dirname, basename } = require('node:path');
const { _electron } = require('playwright-core');
const { localDay, dayDate, addDays } = require('../out/electron/shared/dates');
const { monday } = require('../out/electron/shared/timetable');

async function setupSchool(t) {
  const output = resolve(__dirname, '../test-results');
  fs.mkdirSync(output, { recursive: true });
  const parent = fs.realpathSync(output);
  const root = fs.mkdtempSync(join(parent, 'study-test-'));
  const profile = join(root,'profile'), directory = join(root,'workspace');
  const exported = join(root,'focus.md'), backup = join(root,'study.pwsbackup');
  for (const folder of [profile, directory]) fs.mkdirSync(folder);
  let app, page;
  const errors = [];
  const button = name => page.getByRole('button', { name, exact: true });
  const click = name => button(name).click();
  const field = name => page.getByLabel(name, {exact: true});
  const shot = async name => {
    if (!process.env.PWS_SCREENSHOTS) return;
    fs.mkdirSync(process.env.PWS_SCREENSHOTS, { recursive:true });
    await page.getByRole('status').waitFor({state:'hidden'});
    await page.screenshot({path: join(process.env.PWS_SCREENSHOTS, name+'.png')});
  };
  async function launch() {
    const exe = process.env.PWS_EXECUTABLE;
    app = await _electron.launch({ ...(exe && { executablePath: exe }),
      args: [...(exe ? [] : [resolve(__dirname,'..')]), '--user-data-dir='+profile] });
    page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => { errors.push(e.message); t.diagnostic(e.message); });
    page.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
    await page.context().setOffline(true);
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async (_, options) => ({ canceled:false,
        filePaths: [options.properties.includes('openFile') ? paths.backup : paths.directory] });
      dialog.showSaveDialog = async (_, options) => ({ canceled:false,
        filePath:options.filters[0].extensions.includes('md') ? paths.exported : paths.backup });
      dialog.showMessageBox = async () => ({ response:1 });
    }, { directory, exported, backup });
    return {page,app};
  }
  t.after(async () => {
    await app?.close();
    assert.equal(dirname(fs.realpathSync(root)), parent);
    assert.match(basename(root), /^study-test-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root, {recursive:true, force:true});
  });
  await launch();
  await click('选择工作区目录');
  await click('课表');
  await click('新建学期');
  await field('学期名称').fill('秋季学期');
  const today = localDay();
  await field('第一周周一').fill(monday(today));
  await click('保存学期');

  return {button,click,field,shot,page,app,launch,errors,today,exported,directory};
}

test('开机自启动偏好跨重启保留，只有点击检查更新才联网，离线可重试', { timeout: 45000 }, async t => {
  const ctx = await setupSchool(t);
  await ctx.app.evaluate(({net}) => {
    globalThis.checks = [];
    net.fetch = async url => {
      globalThis.checks.push(url);
      throw new Error('offline');
    };
  });
  await ctx.click('设置');
  const login = ctx.page.getByLabel('开机自启动');
  await login.uncheck();
  await ctx.page.getByText(/已关闭。需要时/).waitFor();
  assert.deepEqual(await ctx.app.evaluate(() => globalThis.checks), []);
  await ctx.click('检查更新');
  await ctx.page.getByText(/无法连接 GitHub/).waitFor();
  await ctx.click('检查更新');
  await ctx.page.getByText(/无法连接 GitHub/).waitFor();
  const url='https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/latest/download/SHA256SUMS.txt';
  assert.deepEqual(await ctx.app.evaluate(() => globalThis.checks), [url,url]);
  const isolated=await ctx.page.evaluate(async()=>{
    const settings=(await window.workspace.request('settings')).value;
    const info=(await window.workspace.request('updateInfo')).value;
    const attempt=await window.workspace.request('installUpdate','1.0.0',settings.session);
    return [info.canInstall,attempt.ok];
  });
  assert.deepEqual(isolated,[false,false]);
  await ctx.app.close();
  const {page}=await ctx.launch();
  await ctx.click('设置');
  assert.equal(await page.getByLabel('开机自启动').isChecked(),false);
  await page.getByLabel('开机自启动').check();
  await page.getByText(/登录 Windows 后自动在托盘运行/).waitFor();
  assert.deepEqual(ctx.errors,[]);
});

test('本周日程支持按日新建、编辑、打开课次和在月历查看余项', async t => {
  const { page, click, field, today, errors } = await setupSchool(t);
  await click('工作台');
  const week = page.getByRole('region', { name: '本周日程' });
  await week.getByText('本周暂无日程').waitFor();
  const days = Array.from({length: 7}, (_, i) => addDays(monday(today), i));
  assert.deepEqual(await week.locator('time').evaluateAll(nodes => nodes.map(n => n.dateTime)), days);
  assert.equal(await week.locator('[aria-current="date"] time').getAttribute('datetime'), today);
  await week.getByRole('button', { name: '收起' }).click();
  assert.equal(await week.locator('.week-days').isVisible(), false);
  await week.getByRole('button', { name: '展开' }).click();

  const index = days[0] === today ? 6 : 0;
  const day = days[index];
  await click('课表');
  await click('新建课程');
  await field('课程名称').fill('程序设计');
  await field('星期').selectOption(String(index + 1));
  await click('保存课程');
  await page.locator('.course-card').getByText('程序设计').waitFor();
  await click('工作台');
  await week.getByText('程序设计').click();
  assert.equal(await field('星期').inputValue(), String(index + 1));
  await click('取消');
  await click('工作台');

  const column = week.locator('.week-day').nth(index);
  await click('在 ' + day + ' 新建日程');
  assert.equal(await field('开始日期').inputValue(), day);
  assert.equal(await field('结束日期').inputValue(), day);
  await field('标题').fill('小组讨论');
  await click('保存');
  await column.getByText('小组讨论').click();
  await field('标题').fill('小组讨论与演示文稿排练');
  await click('保存');
  await column.getByText('小组讨论与演示文稿排练').waitFor();
  assert.deepEqual(await column.locator('strong').allTextContents(), ['小组讨论与演示文稿排练', '程序设计']);
  assert.equal(await page.locator('.timeline-row').count(), 0);
  await click('在 ' + day + ' 新建日程');
  await field('标题').fill('社团活动');
  await click('保存');
  await page.setViewportSize({width: 1024, height: 640});
  await column.getByText('另有 1 项').waitFor();
  assert.ok(await week.evaluate(el => el.scrollWidth <= el.clientWidth));
  await column.getByText('另有 1 项').click();
  assert.equal(await page.locator('.day-cell.selected').getAttribute('aria-label'), day);
  await page.locator('.calendar-detail').getByText('程序设计').waitFor();
  await click('工作台');
  await column.locator('.day-link').click();
  assert.equal(await page.locator('.day-cell.selected').getAttribute('aria-label'), day);
  await click('工作台');
  const nextMonday = addDays(days[0], 7);
  await page.clock.setFixedTime(dayDate(nextMonday));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await week.locator('[aria-current="date"] time').getAttribute('datetime'), nextMonday);
  assert.deepEqual(await week.locator('strong').allTextContents(), ['程序设计']);
  assert.deepEqual(errors, []);
});

test('快速记录可选灵感，转独立提醒再转为待办，月历与提醒中心同步', async t=>{
  const {page,click,field,today,shot,errors}=await setupSchool(t);
  await click('快速记录');
  const modal=page.getByRole('dialog',{name:'快速记录'});
  const kind=name=>modal.getByRole('button',{name,exact:true});
  assert.equal(await kind('灵感').count(),1);
  assert.equal(await kind('待办').getAttribute('aria-pressed'),'true');
  await kind('灵感').click();
  await field('记录内容').fill('研究一条骑行路线');
  await click('加入收集箱');
  await click('收集箱');
  await page.locator('.idea-row').waitFor();
  await click('快速记录');
  assert.equal(await kind('待办').getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');
  await click('研究一条骑行路线');
  await field('备注').fill('沿江，避开主干道');
  await click('保存');
  await page.getByText('沿江，避开主干道',{exact:true}).waitFor();
  await field('快速收集灵感').fill('看新一期杂志');
  await click('收集');
  await page.getByText('看新一期杂志',{exact:true}).waitFor();
  await shot('ideas');
  const row=page.locator('.idea-row').filter({hasText:'骑行路线'});
  await row.getByRole('button',{name:'转为待办'}).click();
  assert.equal(await field('备注').inputValue(),'沿江，避开主干道');
  await click('取消');
  await row.getByRole('button',{name:'转为提醒'}).click();
  const time=addDays(today,3)+'T09:30';
  await field('提醒时间').fill(time);
  await click('保存');
  const rem=page.locator('.reminder-row').filter({hasText:'骑行路线'});
  await rem.waitFor();
  assert.match(await rem.innerText(),/独立提醒/);
  await rem.getByRole('button',{name:'转为待办'}).click();
  assert.equal(await field('备注').inputValue(),'沿江，避开主干道');
  await field('标题').fill('规划周末骑行路线');
  await field('计划日').fill(today);
  await field('截止日期').fill(addDays(today,3));
  await click('保存');
  await page.locator('.task-row').filter({hasText:'规划周末骑行路线'}).waitFor();
  await click('月历');
  await page.locator('.calendar-entry').filter({hasText:'规划周末骑行路线'}).waitFor();
  await click('打开提醒中心');
  assert.equal(await page.locator('.reminder-row').count(),1);
  await rem.getByRole('button',{name:'打开事项'}).click();
  assert.equal(await field('标题').inputValue(),'规划周末骑行路线');
  await click('取消');
  await click('收集箱');
  await click('灵感');
  assert.equal(await page.locator('.idea-row').count(),1);
  await click('转为待办');
  await click('保存');
  await page.locator('.task-row').filter({hasText:'看新一期杂志'}).waitFor();
  await click('打开提醒中心');
  await click('新建提醒');
  await field('关联事项').selectOption({label:'独立提醒'});
  await field('标题').fill('喝水');
  await click('保存');
  await page.locator('.reminder-row').filter({hasText:'喝水'}).waitFor();
  assert.deepEqual(errors,[]);
});

test('恢复同路径后灵感与独立提醒可用，旧页面转换和删除请求失效', async t=>{
  const {click,page,field,errors}=await setupSchool(t);
  const before=await page.evaluate(async()=>{
    const {session}=(await window.workspace.request('settings')).value;
    const idea=await window.workspace.request('saveIdea',{id:null,title:'灵感原稿',details:'原始内容'},session);
    const reminder=await window.workspace.request('saveStandalone',{
      ideaId:null,title:'下周再看',details:'仍待提醒',fireAt:Date.now()+86400000,
    },session);
    return {session,idea:idea.value,reminder:reminder.value};
  });
  await click('设置');
  await click('保存备份');
  await page.getByText(/备份已保存/).waitFor();
  await click('收集箱');
  await click('灵感');
  await click('灵感原稿');
  await click('删除');
  await click('确认删除');
  await page.locator('.idea-row').waitFor({state:'hidden'});
  await field('快速收集灵感').fill('不应保留的草稿');
  await click('设置');
  await click('替换当前工作区');
  await page.getByText(/工作区已替换/).waitFor();
  const after=await page.evaluate(async({session,idea,reminder})=>{
    const api=window.workspace;
    const stale=[
      await api.request('deleteIdea',idea.id,session),
      await api.request('saveIdea',{...idea,title:'误改'},session),
      await api.request('saveStandalone',{...reminder,ideaId:idea.id,details:''},session),
      await api.request('saveTask',{id:null,task:{title:'误转',details:'',priority:'normal',status:'todo',
        planDate:null,dueDate:null,inbox:false},reminderAt:null,source:{kind:'reminder',id:reminder.id}},session),
    ];
    return {accepted:stale.map(r=>r.ok),data:(await api.request('snapshot')).value};
  },before);
  assert.deepEqual(after.accepted,[false,false,false,false]);
  assert.deepEqual(after.data.ideas,[before.idea]);
  assert.deepEqual(after.data.reminders,[before.reminder]);
  assert.deepEqual(after.data.tasks,[]);
  await click('收集箱');
  await click('灵感');
  assert.equal(await field('快速收集灵感').inputValue(),'');
  await page.getByText('灵感原稿',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});

test('重叠周期按天统计，月历详情可分页打开其余待办', async t=>{
  const {page,click,today,field}=await setupSchool(t);
  await page.evaluate(async({planDate,dueDate})=>{
    const session=(await window.workspace.request('settings')).value.session;
    for(let i=1;i<=52;i++){
      const saved=await window.workspace.request('saveTask',{id:null,reminderAt:null,task:{
        title:'重叠任务'+i,details:'',status:'todo',inbox:false,priority:'normal',planDate,dueDate,
      }},session);
      if(!saved.ok) throw new Error(saved.message);
    }
  },{planDate:addDays(today,-45),dueDate:addDays(today,45)});
  await click('设置');
  await page.setViewportSize({width:1024,height:640});
  await click('月历');
  assert.equal(await page.locator('.calendar-entry.due').count(),50);
  assert.equal(await page.locator('.task-bar').count(),12);
  assert.equal(await page.locator('.calendar-more').filter({hasText:'+50'}).count(),42);
  assert.ok(await page.locator('.calendar-detail').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await click('下一页');
  await page.locator('.calendar-entry').filter({hasText:'重叠任务1'}).click();
  assert.equal(await field('标题').inputValue(),'重叠任务1');
  await click('取消');
  await click(addDays(today,today.endsWith('-01')?1:-1));
  assert.equal(await page.locator('.calendar-entry.due').count(),50);
});

test('月历周期条跨周延续，从中间日编辑同一待办并即时更新', async t=>{
  const {page,click,field,shot,today,errors}=await setupSchool(t);
  await click('待办事项');
  const start=monday(today.slice(0,7)+'-15');
  for(const [title,a,b] of [['准备项目汇报',-2,3],['收集参考资料',0,2],['预约会议室',null,1],['整理反馈',5,null]]){
    await click('新建待办');
    await field('标题').fill(title);
    if(a!==null) await field('计划日').fill(addDays(start,a));
    if(b!==null) await field('截止日期').fill(addDays(start,b));
    await click('保存');
    await page.locator('.task-row').filter({hasText:title}).waitFor();
  }
  await click('月历');
  const bars=page.locator('.task-bar').filter({hasText:'准备项目汇报'});
  assert.equal(await bars.count(),2);
  assert.deepEqual(await bars.evaluateAll(els=>els.map(e=>Math.round(e.offsetWidth/e.parentElement.clientWidth*7))),[2,4]);
  await click(addDays(start,1));
  const entries=page.locator('.calendar-entry.due');
  assert.equal(await entries.count(),3);
  await shot('task-period');
  await page.setViewportSize({width:1024,height:640});
  await click('切换深色');
  await page.waitForTimeout(250);
  assert.ok(await page.locator('.calendar-layout').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await shot('task-period-compact');
  assert.ok(await page.locator('.calendar-detail h2').evaluate(el=>el.clientHeight<32),'日期标题应保持在一行');
  await entries.filter({hasText:'准备项目汇报'}).click();
  assert.equal(await field('计划日').inputValue(),addDays(start,-2));
  await field('截止日期').fill(start);
  await click('保存');
  await entries.filter({hasText:'准备项目汇报'}).waitFor({state:'hidden'});
  await click(addDays(start,5));
  assert.match(await entries.innerText(),/整理反馈[\s\S]*计划日/);
  assert.deepEqual(errors,[]);
});

test('离线课表、首页、月历、笔记和工作区恢复', { timeout: 120000 }, async t => {
  const {button,click,field,shot,page:initialPage,app:initialApp,launch:restart,errors,today,exported} = await setupSchool(t);
  let page = initialPage, app = initialApp;
  const launch = async () => { ({page,app} = await restart()); };
  await click('新建课程');
  await field('课程名称').fill('计算机网络');
  await field('教师').fill('李老师');
  await field('地点').fill('理科楼 203');
  await field('星期').selectOption(String(dayDate(today).getDay() || 7));
  await field('重复规则').selectOption('odd');
  await click('保存课程');
  await page.locator('.course-card').getByText('计算机网络').waitFor();
  await click('下一周');
  assert.equal(await page.locator('.course-card').count(), 0);
  await click('本周');
  await page.locator('.course-card').getByText('计算机网络').waitFor();
  await click('新建课程');
  await page.getByText(/与「计算机网络」上课时间重叠/).waitFor();
  await field('重复规则').selectOption('even');
  assert.equal(await page.getByText(/上课时间重叠/).count(), 0);
  await click('取消');
  if (process.env.PWS_SCREENSHOTS) {
    const data = [
      ['高等数学',1,'08:00','09:40','东楼 301','陈老师'], ['数据库原理',3,'08:00','09:40','实验楼 207','王老师'],
      ['离散数学',5,'08:00','09:40','北楼 405','赵老师'], ['大学英语',2,'10:10','11:50','语音室 2','吴老师'],
      ['操作系统',4,'10:10','11:50','理科楼 301','林老师'], ['数据结构',1,'14:00','15:40','东楼 403','徐老师'],
      ['软件工程',3,'14:00','15:40','实验楼 201','李老师'], ['体育',5,'14:00','15:40','体育馆','郑老师'],
    ];
    for (const [title, day, start, end, room, teacher] of data) {
      await click('新建课程');
      await field('课程名称').fill(title);
      await field('星期').selectOption(String(day));
      await field('上课时间').fill(start);
      await field('下课时间').fill(end);
      await field('地点').fill(room);
      await field('教师').fill(teacher);
      await click('保存课程');
      await page.locator('.course-card').getByText(title,{exact:true}).waitFor();
    }
  }
  await shot('timetable');
  await click('工作台');
  await page.locator('.timeline').getByText('计算机网络').waitFor();
  await click('月历');
  await page.locator('.calendar-detail').getByText('计算机网络').click();
  assert.equal(await field('地点').inputValue(), '理科楼 203');
  await field('地点').fill('理科楼 205');
  await click('保存课程');
  await page.locator('.course-card').getByText('理科楼 205').waitFor();
  await click('笔记');
  await click('新建目录');
  await field('目录名称').fill('计算机课程');
  await click('保存目录');
  await click('新建笔记');
  await field('笔记标题').fill('计算机网络 · 复习');
  const text = ['# 传输层', '', '可靠传输与**滑动窗口**', '', '- 确认应答', '- 超时重传', '',
    '公式 $x^2 + y^2 = r^2$', '', '```js', 'const windowSize = 8;', '```', ''].join('\n');
  await field('Markdown 正文').fill(text);
  await page.getByText('已自动保存',{exact:true}).waitFor();
  await click('分屏');
  await page.locator('.markdown-preview h1').filter({hasText:'传输层'}).waitFor();
  await page.locator('.markdown-preview .katex').waitFor();
  await page.locator('.markdown-preview .hljs-keyword').first().waitFor();
  await shot('notes');
  await click('切换深色');
  await shot('notes-dark');
  await click('切换浅色');
  await click('导出 Markdown');
  await page.getByText('已导出 Markdown',{exact:true}).waitFor();
  assert.equal(fs.readFileSync(exported,'utf8'),text);
  await field('搜索笔记').fill('滑动窗口');
  await page.locator('.note-item').getByText('计算机网络 · 复习').waitFor();
  await field('搜索笔记').fill('不存在的词');
  await page.getByText('没有匹配的笔记').waitFor();
  await field('搜索笔记').fill('');
  await field('Markdown 正文').fill('<img src="https://example.invalid/x"> ![远程图片](https://example.invalid/y)');
  await page.locator('.markdown-preview').getByText(/<img/).waitFor();
  assert.equal(await page.locator('.markdown-preview img').count(),0);
  await field('Markdown 正文').fill(text+'切页前未等待');
  await click('设置');
  await click('保存备份');
  await page.getByRole('status').filter({ hasText:'备份已保存' }).waitFor();
  await click('笔记');
  await page.locator('.note-item').first().click();
  assert.equal(await field('Markdown 正文').inputValue(),text+'切页前未等待');
  await field('Markdown 正文').fill('已修改');
  await click('设置');
  await click('替换当前工作区');
  await page.getByRole('status').filter({hasText:'工作区已替换'}).waitFor();
  await click('笔记');
  await page.locator('.note-item').first().click();
  assert.equal(await field('Markdown 正文').inputValue(),text+'切页前未等待');
  await click('课表');
  await page.locator('.course-card').getByText('理科楼 205').waitFor();
  await page.setViewportSize({width:1024,height:640});
  assert.ok(await page.locator('.content').evaluate(e => e.scrollWidth <= e.clientWidth));
  await click('笔记');
  await page.locator('.note-item').first().click();
  assert.ok(await page.locator('.content').evaluate(e => e.scrollWidth <= e.clientWidth));
  await field('Markdown 正文').fill('退出前最后一笔');
  await app.close();
  app = null;
  await launch();
  await click('笔记');
  await page.locator('.note-item').first().click();
  assert.equal(await field('Markdown 正文').inputValue(),'退出前最后一笔');
  await field('筛选目录').selectOption({ label:'计算机课程' });
  await click('删除目录');
  await click('确认删除');
  await page.locator('.note-item').first().click();
  assert.equal(await field('Markdown 正文').inputValue(),'退出前最后一笔');
  await click('删除笔记');
  await click('确认删除');
  await page.getByText('这里还没有笔记').waitFor();
  assert.deepEqual(errors, []);
});

test('按节次手填多时段、改教室、整课改名和作息联动', {timeout:70000}, async t => {
  const {button,click,field,shot,page,errors,today} = await setupSchool(t);
  await page.keyboard.press('Control+n');
  await field('课程名称').waitFor();
  await click('取消');
  await click('学期作息');
  await click('保存作息');
  await click('周一 第 1 节 添加');
  await field('课程名称').fill('高等数学');
  await field('教师').fill('陈老师');
  await field('地点').fill('东楼 301');
  await field('结束节次').selectOption('2');
  await field('教学周范围').fill('1–8、10–16');
  await click('添加时段');
  assert.equal(await field('星期').last().evaluate(e=>e===document.activeElement),true);
  await field('星期').last().selectOption('3');
  await field('开始节次').last().selectOption('5');
  await field('结束节次').last().selectOption('6');
  await field('地点').last().fill('北楼 405');
  await field('教学周范围').last().fill('1-16');
  await shot('course-editor');
  await click('保存课程');
  const cards = page.locator('.course-card');
  await cards.filter({hasText:'北楼 405'}).click();
  await field('地点').fill('北楼 406');
  await click('手动时间');
  await field('上课时间').fill('14:10');
  await field('下课时间').fill('15:50');
  await click('保存课程');
  await cards.filter({hasText:'东楼 301'}).click();
  await field('课程名称').fill('微积分');
  await click('整门课（2 个时段）');
  await click('保存课程');
  await cards.filter({hasText:'微积分'}).nth(1).waitFor();
  await click('学期作息');
  await field('第 1 节开始').fill('08:15');
  await field('第 5 节开始').fill('14:15');
  await click('保存作息');
  await cards.filter({hasText:'08:15–09:40'}).waitFor();
  await cards.filter({hasText:'14:10–15:50'}).waitFor();
  await field('教学周').selectOption('9');
  assert.equal(await cards.count(),1);
  await click('本周');
  await click('新建课程');
  await field('课程名称').fill('今日选修');
  await field('星期').selectOption(String(dayDate(today).getDay()||7));
  await field('开始节次').selectOption('3');
  await field('结束节次').selectOption('4');
  await click('保存课程');
  await cards.filter({hasText:'今日选修'}).waitFor();
  await click('学期作息');
  await field('第 3 节开始').fill('10:05');
  await click('保存作息');
  await cards.filter({hasText:'10:05–11:40'}).waitFor();
  await click('工作台');
  await page.locator('.timeline-row').filter({hasText:'10:05 – 11:40'}).waitFor();
  await click('月历');
  await page.locator('.calendar-entry').filter({hasText:'10:05 – 11:40'}).click();
  await click('手动时间');
  await field('上课时间').fill('10:08');
  await click('跟随作息');
  await field('开始节次').selectOption('3');
  await field('结束节次').selectOption('4');
  await click('保存课程');
  await cards.filter({hasText:'10:05–11:40'}).waitFor();
  await click('编辑学期');
  await field('学期名称').fill('秋季学期 · 试用');
  await click('保存学期');
  await page.getByRole('dialog').waitFor({state:'hidden'});
  assert.equal(await field('切换学期').locator('option:checked').innerText(),'秋季学期 · 试用');
  await cards.filter({hasText:'10:05–11:40'}).waitFor();
  await page.setViewportSize({width:1024,height:640});
  const add = button('周二 第 1 节 添加');
  await add.click();
  await page.keyboard.press('Escape');
  assert.ok(await add.evaluate(e=>e===document.activeElement));
  await button('下一周').evaluate(el=>{ el.focus(); for(let i=0;i<10;i++) el.click(); });
  assert.equal(await field('教学周').inputValue(),'11');
  assert.ok(await button('下一周').evaluate(e=>e===document.activeElement));
  await click('设置');
  await field('减少动效').check({force:true});
  await click('课表');
  await click('下一周');
  assert.equal(await page.locator('.slots').evaluate(el=>getComputedStyle(el).animationName),'none');
  await click('本周');
  await click('切换深色');
  await shot('timetable-compact');
  await page.emulateMedia({reducedMotion:'reduce'});
  await click('设置');
  await field('减少动效').uncheck({force:true});
  await click('课表');
  await click('下一周');
  assert.equal(await page.locator('.slots').evaluate(el=>getComputedStyle(el).animationName),'none');
  await click('上一周');
  await cards.filter({hasText:'今日选修'}).click();
  assert.equal(await field('课程名称').inputValue(),'今日选修');
  await click('取消');
  assert.ok(await page.locator('.content').evaluate(e=>e.scrollWidth<=e.clientWidth));
  assert.deepEqual(errors,[]);
});

test('离线粘贴、核对、原子重试、归组与去重，取消和还原不泄漏旧草稿', {timeout:90000}, async t => {
  const {DatabaseSync} = require('node:sqlite');
  const {click,button,field,page,shot,errors,directory} = await setupSchool(t);
  await page.setViewportSize({width:1440,height:900});
  await click('学期作息');
  await click('保存作息');
  const people = '高等数学 · 陈老师 · 东楼 301 · 1–8、10–16 周';
  const text = '节次\t周一\t周三\n1–2\t'+people+'\t"数据库 · 李老师 · 实验楼 207 · 单周 1–16\n操作系统 · 张老师 · 西楼 203 · 双周 1–16"\n5–6\t物理实验 · 周次待定 · 实验室 B\t高等数学 · 陈老师 · 北楼 405 · 1–16 周';
  const paste = async (data,html=false) => {
    await click('粘贴课表');
    return field('粘贴区').evaluate((el,{data,html})=>{
      const transfer = new DataTransfer();
      transfer.setData(html?'text/html':'text/plain',data);
      const start = performance.now();
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
      return Promise.resolve().then(()=>{
        document.querySelector('.import-grid')?.getBoundingClientRect();
        return performance.now()-start;
      });
    },{data,html});
  };
  const table = ()=>page.evaluate(async ()=>(await window.workspace.request('timetable')).value);
  await paste('<table><tr><th>节次</th><th>周三</th></tr><tr><td>1</td><td rowspan="2"><img src="https://example.invalid/x"><script>BAD()</script>网页课 · 王老师 · B · 第1-8周</td></tr><tr><td>2</td></tr></table>',true);
  assert.equal(await field('结束节次').inputValue(),'2');
  assert.equal(await field('课程名称').inputValue(),'网页课');
  await click('取消');
  assert.equal((await table()).courses.length,0);
  await page.setViewportSize({width:1024,height:640});
  await paste('高等数学 · 陈老师 · 教室 A · 1–8 周');
  await field('第 1 列星期').selectOption('3');
  await field('第 1 行节次').fill('1-2');
  await field('第 1 行节次').press('Tab');
  assert.equal(await field('星期').inputValue(),'3');
  assert.equal(await field('结束节次').inputValue(),'2');
  assert.ok(await button('确认导入').isEnabled());
  await click('拆分');
  assert.equal(await field('课程名称').count(),2);
  assert.ok(await button('确认导入').isDisabled());
  await button('跳过').last().click();
  assert.ok(await button('确认导入').isEnabled());
  assert.ok(await page.locator('.preview').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await click('取消');
  await page.setViewportSize({width:1440,height:900});
  await paste(text);
  await page.getByText('新增 4 个时段',{exact:true}).waitFor();
  await click('待核对 1');
  assert.equal(await field('课程名称').inputValue(),'物理实验');
  await shot('paste-preview');
  await click('跳过');
  await click('撤销跳过');
  await click('跳过');
  await field('将本批同名同教师的时段归为同一门课').check();
  const db = new DatabaseSync(join(directory,'workspace.sqlite'));
  try {
    db.exec("CREATE TRIGGER fail_import BEFORE INSERT ON courses WHEN NEW.weekday=3 BEGIN SELECT RAISE(ABORT,'test'); END");
    await click('确认导入');
    await page.getByRole('alert').filter({hasText:'操作未完成'}).waitFor();
    assert.equal((await table()).courses.length,0);
    db.exec('DROP TRIGGER fail_import');
  } finally {db.close();}
  await button('确认导入').evaluate(el=>{el.click(); el.click();});
  const cards = page.locator('.course-card');
  await cards.filter({hasText:'数据库'}).waitFor();
  const stored = await table();
  assert.equal(stored.courses.length,4);
  assert.equal(new Set(stored.courses.map(c=>c.groupId)).size,3);
  assert.equal(await cards.filter({hasText:'高等数学'}).count(),2);
  await page.mouse.move(0,0);
  await shot('timetable-bound');
  await field('教学周').selectOption('9');
  assert.equal(await cards.filter({hasText:'高等数学'}).count(),1);
  await field('教学周').selectOption('10');
  await cards.filter({hasText:'操作系统'}).waitFor();
  assert.equal(await cards.filter({hasText:'时间冲突'}).count(),0);
  await paste(text);
  await click('待核对 1');
  await click('跳过');
  assert.ok(await button('确认导入').isDisabled());
  await page.getByText('新增 0 个时段',{exact:true}).waitFor();
  await click('取消');
  await paste('节次\t周一\n1–2\t另一门课 · 陈老师 · 西楼 · 1–10 周');
  await page.getByText(/与「高等数学」.*1–8、10/).waitFor();
  assert.ok(await button('确认导入').isDisabled());
  await field('已核对并保留冲突时段').check();
  assert.ok(await button('确认导入').isEnabled());
  await click('取消');
  const sample = ['节次\t周一\t周二\t周三\t周四\t周五\t周六\t周日'];
  for (let i=0;i<12;i++) sample.push([i+1,...Array.from({length:7},(_,j)=>i*7+j<50?'课程'+(i*7+j)+' · 陈老师 · B · 1–16 周':'')].join('\t'));
  const duration = await paste(sample.join('\n'));
  assert.equal(await page.locator('.source-cell').count(),50);
  t.diagnostic('7 列 × 12 节，50 个候选时段解析及布局 '+duration.toFixed(1)+' ms');
  await click('取消');
  const session = await page.evaluate(async ()=>(await window.workspace.request('settings')).value.session);
  await click('设置');
  await click('保存备份');
  await page.getByRole('status').filter({hasText:'备份已保存'}).waitFor();
  await click('替换当前工作区');
  await page.getByRole('status').filter({hasText:'工作区已替换'}).waitFor();
  const stale = await page.evaluate(({session,stamp})=>window.workspace.request('saveCourses',
    {stamp,scope:'import',rows:[]},session),{session,stamp:stored.stamp});
  assert.equal(stale.ok,false);
  assert.match(stale.message,/工作区/);
  assert.deepEqual(await table(),stored);
  await click('课表');
  await click('粘贴课表');
  assert.equal(await field('粘贴区').inputValue(),'');
  await click('取消');
  assert.deepEqual(errors,[]);
});

test('心得切换日期前保存并按周期回顾，当日显示关联事项', async t => {
  const {page,click,field,today,errors,shot} = await setupSchool(t);
  await click('工作台');
  await click('新建待办');
  await field('标题').fill('整理实验报告');
  await click('保存');
  await click('每日心得');
  await page.getByText('整理实验报告').waitFor();
  await field('心得正文').fill('## 完成了实验\n\n复习 $x^2$');
  await click('预览');
  await page.locator('.markdown-preview .katex').waitFor();
  await click('前一天');
  await page.waitForFunction(day=>document.querySelector('[aria-label="心得日期"]').value !== day,today);
  await click('编辑');
  assert.equal(await field('心得正文').inputValue(),'');
  await field('心得正文').fill('昨天的记录');
  await click('回到今天');
  await page.getByText('昨天的记录',{exact:true}).waitFor();
  assert.match(await field('心得正文').inputValue(),/完成了实验/);
  await field('回顾周期').selectOption('30');
  await shot('journal');
  await click('设置');
  await click('保存备份');
  await page.getByText(/备份已保存/).waitFor();
  await click('每日心得');
  await field('心得正文').fill('改动');
  await click('设置');
  await click('替换当前工作区');
  await page.getByText(/工作区已替换/).waitFor();
  await click('每日心得');
  await field('心得正文').waitFor();
  assert.match(await field('心得正文').inputValue(),/完成了实验/);
  assert.deepEqual(errors,[]);
});

test('长笔记切页续写、折叠侧栏和切换工作区的定位隔离', async t=>{
  const {click,field,page,errors,shot} = await setupSchool(t);
  await click('笔记');
  await click('新建目录');
  await field('目录名称').fill('实验');
  await click('保存目录');
  await click('新建笔记');
  await field('笔记标题').fill('长文');
  const content = '# 复习\n\n$y=x$\n\n```js\nlet a=1\n```\n\n'+'中文段落\n\n'.repeat(120);
  await field('Markdown 正文').fill(content);
  await click('分屏');
  await page.locator('.katex').waitFor();
  await field('搜索笔记').fill('复习');
  const body = field('Markdown 正文');
  await body.fill(content+'最后输入');
  await body.evaluate(el=>{
    el.setSelectionRange(150,162);
    el.scrollTop=770;
    document.querySelector('.markdown-preview').scrollTop=580;
  });
  await click('课表');
  await click('笔记');
  await body.waitFor();
  await page.locator('.katex').waitFor();
  assert.equal(await body.inputValue(),content+'最后输入');
  assert.equal(await field('搜索笔记').inputValue(),'复习');
  assert.equal(await field('筛选目录').inputValue(),'1');
  await page.waitForFunction(()=>document.querySelector('.markdown-preview').scrollTop===580);
  assert.deepEqual(await body.evaluate(el=>[el.selectionStart,el.selectionEnd,el.scrollTop]),[150,162,770]);
  await click('收起侧栏');
  assert.ok(await page.locator('.sidebar').evaluate(el=>el.clientWidth<100));
  await page.setViewportSize({width:1024,height:640});
  await shot('resume');
  await page.keyboard.press('Control+Shift+n');
  assert.equal(await field('笔记标题').inputValue(),'长文');
  await click('展开侧栏');
  await click('设置');
  await click('保存备份');
  await page.getByText(/备份已保存/).waitFor();
  await click('替换当前工作区');
  await page.getByText(/工作区已替换/).waitFor();
  await click('笔记');
  assert.equal(await field('搜索笔记').inputValue(),'');
  assert.equal(await body.count(),0);
  assert.deepEqual(errors,[]);
});

test('待办行改期、过滤后连续完成两项并分别撤销', async t=>{
  const {page,click,field,today,errors}=await setupSchool(t);
  await click('工作台');
  for (const name of ['温习高数','学习英语']) {
    await click('新建待办');
    await field('标题').fill(name);
    await click('保存');
    await page.getByText(name,{exact:true}).waitFor();
  }
  await click('改期 温习高数');
  await click('明天');
  await page.locator('.task-row').filter({hasText:'温习高数'}).waitFor({state:'hidden'});
  await click('待办事项');
  await field('按状态筛选').selectOption('active');
  await click('完成 学习英语');
  await click('完成 温习高数');
  await page.getByText('没有匹配的待办').waitFor();
  await click('撤销 学习英语');
  await click('撤销 温习高数');
  await page.getByRole('button',{name:'完成 学习英语'}).waitFor();
  await click('编辑 温习高数');
  assert.equal(await field('计划日').inputValue(), require('../out/electron/shared/dates').addDays(today,1));
  await click('取消');
  assert.deepEqual(errors,[]);
});

async function seedStudy(page, today) {
  await page.evaluate(async day=>{
    const session = (await window.workspace.request('settings')).value.session;
    const save=async(key,input)=>{
      const res=await window.workspace.request(key,input,session);
      if(!res.ok) throw Error(res.message);
      return res.value;
    };
    const task={title:'网络作业',details:'',status:'doing',priority:'normal',inbox:false,planDate:day,dueDate:day};
    await save('saveTask',{id:null,task,reminderAt:null});
    for(let i=0;i<50;i++) await save('saveTask',{id:null,task:{...task,title:'练习'+i,planDate:null,dueDate:null},reminderAt:null});
    await save('saveNote',{id:null,title:'课后笔记',body:'第一章 网络协议',folderId:null,revision:null});
    await save('saveEvent',{id:null,event:{title:'网络讨论',allDay:true,startDate:'2027-01-03',endDate:'2027-01-03',details:'',taskId:null},reminderAt:null});
    await save('saveCourse',{id:null,termId:1,weekday:1,title:'网络课',teacher:'陈老师',room:'机房',start:'08:00',end:'09:40',firstWeek:1,lastWeek:16,cycle:'even'});
  },today);
  await page.reload();
  await page.getByRole('heading',{name:'今日工作台'}).waitFor();
}

test('项目关联与解除、顶部跨模块搜索和精确跳转', async t=>{
  const {page,click,field,today,shot,errors}=await setupSchool(t);
  await seedStudy(page,today);
  await click('项目');
  await click('新建项目');
  await field('项目名称').fill('网络实验');
  await field('项目说明').fill('复习与阶段汇报');
  await click('保存项目');
  for(const [type,name] of [['待办','网络作业'],['笔记','课后笔记'],['日程','网络讨论']]){
    await click('关联'+type);
    await field('查找资料').fill(name);
    await click('添加 '+name);
  }
  await page.getByText('0 / 1',{exact:true}).waitFor();
  await shot('project');
  await click('解除关联 课后笔记');
  await click('搜索工作区');
  const search=async q=>{
    await field('搜索关键词').fill(q);
    await page.locator('.search-hit').first().waitFor();
  };
  await search('网络');
  await page.waitForFunction(()=>document.querySelectorAll('.search-hit').length===4);
  await shot('search');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await search('网络协议');
  await page.keyboard.press('Enter');
  const body=field('Markdown 正文');
  await body.waitFor();
  await page.waitForFunction(()=>{const e=document.querySelector('.draft textarea');return e.value.slice(e.selectionStart,e.selectionEnd)==='网络协议';});
  await body.fill('网络协议 · 保存后定位');
  await page.keyboard.press('Control+k');
  await search('网络作业');
  await page.keyboard.press('Enter');
  await page.locator('.task-row').getByText('网络作业',{exact:true}).waitFor();
  await click('完成 网络作业');
  await click('项目');
  await page.getByText('1 / 1',{exact:true}).waitFor();
  await click('搜索工作区');
  await search('网络讨论');
  await page.keyboard.press('Enter');
  await field('标题').waitFor();
  assert.equal(await field('标题').inputValue(),'网络讨论');
  await click('取消');
  await page.locator('.calendar-detail').getByText('网络讨论').waitFor();
  await click('搜索工作区');
  await search('网络课');
  await page.keyboard.press('Enter');
  await field('课程名称').waitFor();
  assert.equal(await field('课程名称').inputValue(),'网络课');
  await click('取消');
  assert.equal(await field('教学周').inputValue(),'2');
  await click('笔记');
  await body.waitFor();
  assert.equal(await body.inputValue(),'网络协议 · 保存后定位');
  assert.deepEqual(errors,[]);
});

test('统计区间与每日趋势可核对，窄窗口和深色下可读', async t=>{
  const {page,click,field,shot,errors,today} = await setupSchool(t);
  await seedStudy(page,today);
  await click('完成 网络作业');
  await click('统计');
  await page.getByText('100%',{exact:true}).waitFor();
  await click('关闭完成提示');
  await click('近 7 天');
  assert.equal(await page.locator('.trend-day').count(),7);
  await page.locator('.trend-day').last().click();
  await page.getByText(/截止 1 项.*实际完成 1 项/).waitFor();
  await shot('statistics');
  await click('切换深色');
  await page.setViewportSize({width:1024,height:640});
  await click('近 30 天');
  assert.ok(await page.locator('.content').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await field('统计开始日期').fill('2032-01-01');
  await page.getByText(/最多 366 天/).waitFor();
  await click('近 7 天');
  await shot('statistics-dark');
  assert.deepEqual(errors,[]);
});

test('重复规则和每日备份可从界面启停，重启后不重复生成', async t=>{
  const {page,click,field,today,app,directory,launch,shot,errors}=await setupSchool(t);
  await click('待办事项');
  await click('重复任务');
  await field('重复任务标题').fill('读一章专业书');
  await field('重复周期').selectOption('weekly');
  await field('当日截止').check();
  await click('添加规则');
  await page.getByText(/下次计划/).waitFor();
  await shot('recurring');
  await click('关闭重复任务');
  await page.locator('.task-row').getByText('读一章专业书').waitFor();
  await click('设置');
  await field('每日自动备份').check({force:true});
  const file=join(directory,'automatic-backups','Personal-Workspace-'+today+'.pwsbackup');
  await page.getByText(/automatic-backups.*pwsbackup/).waitFor();
  assert.ok(fs.statSync(file).size>4096);
  await app.close();
  const next=(await launch()).page;
  await click('待办事项');
  await next.locator('.task-row').getByText('读一章专业书').waitFor();
  assert.equal(await next.locator('.task-row').count(),1);
  await click('重复任务');
  await click('停止 读一章专业书');
  await click('确认停止');
  await next.getByText('还没有重复规则').waitFor();
  await click('关闭重复任务');
  await click('设置');
  assert.ok(await field('每日自动备份').isChecked());
  await field('每日自动备份').uncheck({force:true});
  assert.deepEqual(errors,[]);
});

test('托盘没有窗口时首次快捷记录可选择灵感，模拟通知消息定位独立提醒', async t=>{
  const {app,page}=await setupSchool(t);
  await app.evaluate(({globalShortcut})=>{
    globalShortcut.isRegistered=()=>false;
    globalShortcut.register=(_key,fn)=>{globalThis.capture=fn;return true};
  });
  const enabled=await page.evaluate(async()=>window.workspace.request('hotkey',true,(await window.workspace.request('settings')).value.session));
  assert.equal(enabled.ok,true);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].destroy());
  const next=app.waitForEvent('window',{timeout:8500});
  await app.evaluate(()=>globalThis.capture());
  const opened=await next;
  opened.setDefaultTimeout(6000);
  await opened.locator('.week-days').waitFor();
  await opened.getByLabel('记录内容').waitFor({timeout:2000});
  await opened.getByRole('button',{name:'灵感',exact:true}).click();
  await opened.getByLabel('记录内容').fill('托盘新灵感');
  await opened.getByLabel('记录内容').press('Enter');
  await opened.getByLabel('记录内容').waitFor({state:'hidden'});
  const result=await opened.evaluate(async()=>{
    const {session}=(await window.workspace.request('settings')).value;
    const {ideas}=(await window.workspace.request('snapshot',undefined,session)).value;
    return window.workspace.request('saveStandalone',{title:ideas[0].title,details:'记录',ideaId:ideas[0].id,fireAt:Date.now()+3600000},session);
  });
  assert.ok(result.ok);
  await app.evaluate(({BrowserWindow},id)=>{
    BrowserWindow.getAllWindows()[0].webContents.send('workspace.open-entity',{kind:'reminder',id});
  },result.value.id);
  const row=opened.locator('.reminder-row');
  await row.waitFor();
  assert.match(await row.innerText(),/托盘新灵感/);
  await opened.locator('.reminder-row:focus').waitFor();
});

test('命令面板与快捷记录保留当前笔记，热键注册、冲突提示、注销和收集箱', async t=>{
  const {app,page,click,field,errors,shot}=await setupSchool(t);
  await click('搜索工作区');
  await field('搜索关键词').fill('>新建笔记');
  await page.getByRole('button',{name:'新建笔记',exact:true}).waitFor();
  await page.keyboard.press('Enter');
  await field('笔记标题').fill('课堂笔记');
  await field('Markdown 正文').fill('不能丢的草稿');
  await click('快速记录');
  await field('记录内容').fill('去图书馆');
  await field('记录内容').press('Enter');
  assert.equal(await field('Markdown 正文').inputValue(),'不能丢的草稿');
  await click('设置');
  const key='CommandOrControl+Shift+Space';
  await app.evaluate(({globalShortcut})=>{
    const register=globalShortcut.register.bind(globalShortcut);
    let first=true;
    globalShortcut.register=(k,callback)=>{
      if(first){ first=false; return false; }
      globalThis.capture=callback;
      return register(k,callback);
    };
  });
  const toggle=field('全局快捷记录');
  assert.equal(await toggle.isChecked(),false);
  await toggle.check({force:true}).catch(()=>{});
  await page.getByText(/快捷键已被占用/).first().waitFor();
  await page.waitForFunction(()=>!document.querySelector('[aria-label="全局快捷记录"]').checked);
  await toggle.check({force:true});
  await page.waitForFunction(()=>document.querySelector('.app-shell').getAttribute('aria-busy')==='false');
  assert.ok(await app.evaluate(({globalShortcut},k)=>globalShortcut.isRegistered(k),key));
  await shot('settings');
  await app.evaluate(()=>globalThis.capture());
  await field('记录内容').fill('收集新的想法');
  await click('加入收集箱');
  await toggle.uncheck({force:true});
  await page.waitForFunction(()=>document.querySelector('.app-shell').getAttribute('aria-busy')==='false');
  assert.equal(await app.evaluate(({globalShortcut},k)=>globalShortcut.isRegistered(k),key),false);
  await page.keyboard.press('Control+k');
  await field('搜索关键词').fill('>打开收集箱');
  await page.getByRole('button',{name:'打开收集箱',exact:true}).waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.task-row').getByText('收集新的想法').waitFor();
  await page.locator('.task-row').getByText('去图书馆').waitFor();
  assert.deepEqual(errors,[]);
});

test('小窗口导航和搜索入口在长页面固定，任务跨页定位后仍可直接切页', async t=>{
  const {page,click,today,field}=await setupSchool(t);
  await seedStudy(page,today);
  await page.setViewportSize({width:1024,height:640});
  await click('待办事项');
  await page.locator('.task-row').first().waitFor();
  await page.locator('.task-row').last().scrollIntoViewIfNeeded();
  const layout=await page.evaluate(()=>({
    toolbar:document.querySelector('.topbar').getBoundingClientRect().top,
    settings:document.querySelector('.sidebar-bottom').getBoundingClientRect().bottom,
    width:document.querySelector('.content').scrollWidth-document.querySelector('.content').clientWidth,
  }));
  assert.equal(layout.toolbar,0);
  assert.ok(layout.settings<=640);
  assert.equal(layout.width,0);
  await click('收起侧栏');
  await click('设置');
  await field('每日自动备份').waitFor();
  assert.ok(await page.locator('.sidebar').evaluate(el=>el.getBoundingClientRect().height<=640));
});

test('搜索跳转先保护草稿，已删除的结果不能带到别的笔记',async t=>{
  const {page,click,field,errors,today}=await setupSchool(t);
  await seedStudy(page,today);
  await click('笔记');
  await click('新建笔记');
  await field('笔记标题').fill('草稿');
  await page.getByText('已自动保存',{exact:true}).waitFor();
  await page.evaluate(async()=>{
    const session=(await window.workspace.request('settings')).value.session;
    const note=(await window.workspace.request('note',2,session)).value;
    const res=await window.workspace.request('saveNote',{...note,body:'其他修订'},session);
    if(!res.ok) throw Error(res.message);
  });
  await field('Markdown 正文').fill('不能覆盖的临时内容');
  await click('搜索工作区');
  await field('搜索关键词').fill('网络作业');
  await page.locator('.search-hit').click();
  await page.getByText(/笔记已更新或删除/).waitFor();
  assert.equal(await field('Markdown 正文').inputValue(),'不能覆盖的临时内容');
  await click('放弃修改');
  await click('确认放弃');
  await page.locator('.note-item').filter({hasText:'草稿'}).click();
  await field('Markdown 正文').waitFor();
  await click('课表');
  await click('搜索工作区');
  await field('搜索关键词').fill('网络协议');
  await page.locator('.search-hit').waitFor();
  await page.evaluate(async()=>{
    const session=(await window.workspace.request('settings')).value.session;
    const res=await window.workspace.request('deleteNote',{id:1,revision:1},session);
    if(!res.ok) throw Error(res.message);
  });
  await page.locator('.search-hit').click();
  await page.getByText(/已不存在/).first().waitFor();
  assert.equal(await page.locator('.breadcrumb strong').innerText(),'课表');
  assert.equal(await field('Markdown 正文').count(),0);
  assert.deepEqual(errors,[]);
});
