const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, resolve, dirname, basename } = require('node:path');
const { _electron } = require('playwright-core');
const { localDay, dayDate } = require('../out/electron/shared/dates');
const { monday } = require('../out/electron/shared/timetable');

test('离线课表、首页、月历、笔记和工作区恢复', { timeout: 120000 }, async t => {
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
