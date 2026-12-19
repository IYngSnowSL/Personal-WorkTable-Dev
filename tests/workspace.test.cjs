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

test('月历一次归类截止日和可见日程，含跨年、越界与午夜结束', () => {
  const { calendarGrid } = require('../out/electron/shared/dates');
  const tasks = [
    { id: 1, dueDate: '2026-12-31', status: 'todo' },
    { id: 2, dueDate: '2026-12-31', status: 'cancelled' },
  ];
  const events = [
    { allDay: true, startDate: '2026-12-31', endDate: '2027-01-01' },
    { allDay: false, startsAt: +dayDate('2026-12-31'), endsAt: +dayDate('2027-01-01') },
    { allDay: true, startDate: '2001-02-03', endDate: '2050-01-01' },
  ];
  assert.equal(typeof calendarGrid, 'function');
  const grid = calendarGrid('2026-12', tasks, events);
  assert.equal(grid.length, 42);
  assert.equal(grid[0].day, '2026-11-30');
  for (const day of grid) {
    assert.deepEqual(day.events, events.filter(e => onDay(e, day.day)));
    assert.deepEqual(day.tasks, day.day === '2026-12-31' ? [tasks[0]] : []);
  }
});

test('月历按计划至截止显示待办，单日和倒置日期不虚构周期', () => {
  const { calendarGrid } = require('../out/electron/shared/dates');
  const rows = [
    ['2026-12-30','2027-01-02'], ['2026-12-31',null], [null,'2026-12-31'],
    ['2026-12-31','2026-12-31'], [null,null], ['2027-01-02','2026-12-31'],
    ['2025-01-01','2030-01-01'], ['2026-12-31','2027-01-02'],
  ].map(([planDate,dueDate],id)=>({id,planDate,dueDate,status:id===7?'cancelled':id===3?'done':'todo'}));
  const grid=calendarGrid('2026-12',rows,[]);
  const days=id=>grid.filter(d=>d.tasks.includes(rows[id])).map(d=>d.day);
  assert.deepEqual(days(0),['2026-12-30','2026-12-31','2027-01-01','2027-01-02']);
  for(const id of [1,2,3]) assert.deepEqual(days(id),['2026-12-31']);
  assert.deepEqual(days(4),[]);
  assert.deepEqual(days(5),['2026-12-31','2027-01-02']);
  assert.equal(days(6).length,42);
  assert.deepEqual(days(7),[]);
  assert.equal(grid.find(d=>d.day==='2026-12-31').tasks.length,6);
});

test('本周日程从周一到周日，跨年按日期合并日程与当周实际课次', () => {
  const { weekAgenda } = require('../out/electron/shared/agenda');
  const term = { id: 1, start: '2026-12-21', weeks: 4,
    schedules: [{ from: 2, periods: [{ start: '09:15', end: '10:00' }] }] };
  const course = { id: 1, termId: 1, weekday: 5, firstWeek: 1, lastWeek: 4, cycle: 'even',
    periodFrom: 1, periodTo: 1, start: '08:00', end: '08:45', title: '数据库' };
  const table = { terms: [term], courses: [course, { ...course, id: 2, cycle: 'odd' }] };
  const events = [
    { id: 1, title: '讨论', allDay: false, startsAt: +new Date('2027-01-01T10:00'), endsAt: +new Date('2027-01-01T11:00') },
    { id: 2, title: '跨年', allDay: false, startsAt: +new Date('2026-12-31T23:00'), endsAt: +new Date('2027-01-01T01:00') },
    { id: 3, title: '元旦', allDay: true, startDate: '2027-01-01', endDate: '2027-01-02' },
    { id: 4, title: '上周', allDay: false, startsAt: +dayDate('2026-12-27'), endsAt: +dayDate('2026-12-28') },
    { id: 5, title: '周末', allDay: true, startDate: '2027-01-03', endDate: '2027-01-04' },
  ];
  const week = weekAgenda('2027-01-03', events, table);
  assert.equal(week[0].day, '2026-12-28');
  assert.equal(week[6].day, '2027-01-03');
  assert.deepEqual(week.map(date => date.items.map(item => item.title)), [
    [], [], [], ['跨年'], ['元旦', '跨年', '数据库', '讨论'], ['元旦'], ['周末'],
  ]);
  assert.equal(week[4].items[2].start, '09:15');
  assert.equal(week[4].items[2].id, course.id);
  assert.equal(week[4].items[3], events[0]);
  const next = weekAgenda('2027-01-04', events, table);
  assert.equal(next[0].day, '2027-01-04');
  assert.deepEqual(next[0].items, [events[4]]);
  assert.equal(next[4].items[0].id, 2);
});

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

test('长列表只返回当前页，筛选后自动回到有效页码', () => {
  const { pageSlice } = require('../out/electron/shared/pages');
  const rows = Array.from({length: 111}, (_, i) => i + 1);
  assert.deepEqual(pageSlice(rows, 2).items, rows.slice(50, 100));
  assert.deepEqual(pageSlice(rows, 9), { items: rows.slice(100), page: 3, pages: 3 });
  assert.deepEqual(pageSlice([], 2), { items: [], page: 1, pages: 1 });
});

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

test('教学周从周一开始，单双周按学期编号，多时段冲突按实际日期判断', () => {
  const { weekNumber, lessonsOn, overlaps } = require('../out/electron/shared/timetable');
  const term = { id: 1, name: '秋季', start: '2026-12-28', weeks: 18 };
  const course = { id: 1, termId: 1, title: '数据库', teacher: '张老师', room: 'A101',
    weekday: 1, start: '08:00', end: '09:40', firstWeek: 1, lastWeek: 16, cycle: 'odd' };
  const even = { ...course, id: 2, cycle: 'even' };
  const both = { terms: [term], courses: [course, even] };
  assert.equal(weekNumber(term, '2027-01-03'), 1);
  assert.equal(weekNumber(term, '2027-01-04'), 2);
  assert.deepEqual(lessonsOn(both, '2026-12-28'), [course]);
  assert.deepEqual(lessonsOn(both, '2027-01-04'), [even]);
  assert.deepEqual(lessonsOn(both, '2026-12-21'), []);
  assert.deepEqual(lessonsOn(both, '2027-04-19'), []);
  assert.deepEqual(lessonsOn(both, '2027-01-01'), []);
  assert.equal(overlaps(both, course), undefined);
  assert.equal(overlaps(both, { ...course, id: null, start: '09:00' }).id, 1);
  assert.equal(overlaps(both, { ...course, id: null, start: '09:40', end:'10:00' }), undefined);
});

const bellTimes = [{ start:'08:00', end:'08:45' }, { start:'08:55', end:'09:40' }];
const autumn = { id:1, name:'秋季', start:'2026-09-07', weeks:16, schedules:[
  { from:1, periods:bellTimes }, { from:6, periods:[{start:'08:15',end:'08:50'}, bellTimes[1]] }
] };
const maths = { id:1, termId:1, title:'高等数学', teacher:'陈老师', room:'东楼 301', weekday:1,
  start:'08:00', end:'09:40', firstWeek:1, lastWeek:16, cycle:'all', weekSpec:'1–8、10–16', periodFrom:1, periodTo:2 };

test('按实际周选取作息，分段周次去重、单双周过滤，手调时间保持原值', () => {
  const { lessonsOn, parseWeeks } = require('../out/electron/shared/timetable');
  const fixed = {...maths, id:2, start:'08:05', periodFrom:null, periodTo:null, cycle:'even'};
  const table = { terms:[autumn], courses:[maths,fixed] };
  for (const [date, starts] of [['2026-09-07',['08:00']], ['2026-10-05',['08:00']],
    ['2026-10-12',['08:05','08:15']], ['2026-11-02',[]], ['2026-12-21',['08:05','08:15']], ['2026-12-28',[]]]) {
    const hits = lessonsOn(table,date);
    assert.deepEqual(hits.map(x=>x.start),starts,date);
    assert.ok(hits.every(x=>x.end==='09:40'));
  }
  assert.deepEqual(parseWeeks('第1-3、3~5，7周',16), [1,2,3,4,5,7]);
  for (const s of ['','1-17','4-1','0','2.5','1--3','周次待定']) assert.deepEqual(parseWeeks(s,16),[]);
});

test('待录时段独立对比，区分精确重复、手调、跨学期冲突和相接边界', () => {
  const { reviewCourses } = require('../out/electron/shared/timetable');
  assert.equal(typeof reviewCourses,'function');
  const other = {...autumn, id:2, start:'2026-10-12'};
  const manual = {...maths, termId:2, periodFrom:null, periodTo:null, start:'08:05', end:'08:15', weekSpec:'1-2'};
  const table = {terms:[autumn,other], courses:[manual]};
  const a = {...maths, id:null}, b = {...a, title:'数据库', weekSpec:'5-10',cycle:'odd'};
  const c = {...a, title:' 高等数学 ', teacher:'陈老师　', weekSpec:'1-4,5-8,10-16'};
  const d = {...b, title:'手调', start:'08:05', end:'08:17', periodFrom:null, periodTo:null, weekSpec:'6-7', cycle:'all'};
  const hits = reviewCourses(table,[a,b,c,d]);
  assert.deepEqual(hits[0].conflicts.map(x=>x.weeks), [[5,7],[6,7]]);
  assert.deepEqual(hits[1].conflicts.map(x=>x.weeks), [[5,7],[7]]);
  assert.equal(hits[2].duplicate,true);
  assert.deepEqual(hits[3].conflicts.map(x=>x.weeks), [[6,7],[6,7],[7]]);
  const stored = reviewCourses({terms:[autumn],courses:[maths]},[a, {...a,periodFrom:null,periodTo:null}]);
  assert.equal(stored[0].duplicate,true);
  assert.equal(stored[1].duplicate,false);
  assert.equal(stored[1].conflicts.length,1);
});

test('课表写入、修改、删除和恢复均按学期校验，拒绝不存在的单双周和损坏时间', async t => {
  const {root, mkdir, cleanups} = fixture(t);
  const work = new Workspaces(join(root,'prefs.json'), () => {});
  cleanups.push(() => work.close());
  work.choose(mkdir('school'));
  const school = work.service().school;
  const term = {id: null, name: '秋季学期', start:'2026-09-07', weeks:18};
  assert.ok(school);
  assert.throws(() => school.saveTerm({...term,start:'2026-09-08'}),/周一/);
  const saved = school.saveTerm(term);
  const draft = { id:null, termId:saved.id, title:'数据结构', teacher:'李老师', room:'东楼',
    weekday:3, start:'08:30', end:'10:00', firstWeek:1, lastWeek:16, cycle:'odd' };
  assert.throws(() => school.saveCourse({...draft, firstWeek:2, lastWeek:2}), /周/);
  assert.throws(() => school.saveCourse({...draft, end:'07:00'}), /时间/);
  assert.throws(() => school.saveCourse({...draft,lastWeek:19}),/周/);
  const course = school.saveCourse(draft);
  assert.throws(() => school.saveTerm({...saved, weeks:12}),/周/);
  assert.throws(() => school.deleteTerm(saved.id), /课程/);
  const edited = school.saveCourse({...course,room:'西楼'});
  const snapshot = school.read();
  assert.match(snapshot.stamp,/^[a-f0-9]{64}$/);
  assert.deepEqual(snapshot, {terms:[saved], courses:[edited], stamp:snapshot.stamp});
  const backup = await work.backup(join(root, 'class'));
  school.deleteCourse(course.id);
  school.deleteTerm(saved.id);
  assert.deepEqual(school.read(), {terms:[], courses:[], stamp:school.read().stamp});
  await work.restore(backup, 'new', mkdir('class-restored'));
  assert.deepEqual(work.service().school.read(), snapshot);
  const db = new DatabaseSync(backup);
  db.exec("UPDATE courses SET end='25:30'");
  db.close();
  await assert.rejects(work.restore(backup, 'replace'));
});

test('作息和同课时段原子保存，时段可拆组、整课改名，拒绝过期预览和缺节，备份可恢复', async t => {
  const {root,mkdir,cleanups} = fixture(t);
  const work = new Workspaces(join(root,'prefs.json'), () => {});
  cleanups.push(()=>work.close());
  work.choose(mkdir('multi'));
  const service = work.service(), school = service.school;
  school.saveTerm({...autumn,id:null});
  assert.equal(typeof school.saveSchedule,'function');
  const bells = (from, periods) => school.saveSchedule({termId:1,from,periods,stamp:school.read().stamp});
  const save = (rows,scope='single',stamp=school.read().stamp) => school.saveCourses({stamp,rows,scope});
  const row = {...maths,id:null};
  assert.throws(()=>save([row]),/节/);
  assert.throws(()=>bells(1,[...bellTimes,...bellTimes]),/时间|顺序/);
  bells(1,bellTimes);
  const stale = school.read().stamp;
  const wednesday = {...row,weekday:3,room:'B',weekSpec:'1-16',start:'14:10',end:'15:50',periodFrom:null,periodTo:null};
  service.db.exec("CREATE TEMP TRIGGER fail_second BEFORE INSERT ON courses WHEN NEW.weekday=3 BEGIN SELECT RAISE(ABORT,'write error'); END");
  assert.throws(()=>save([row,wednesday]),/write error/);
  assert.equal(school.read().courses.length,0);
  service.db.exec('DROP TRIGGER fail_second');
  const [a,b] = save([row,wednesday]).saved;
  assert.ok(a.groupId && a.groupId===b.groupId);
  assert.throws(()=>save([row],'import',stale),/重新预览/);
  assert.throws(()=>save([row],'import'),/重复/);
  assert.throws(()=>save([{...row,title:'另一门'}],'import'),/重叠/);
  save([{...b,room:'西楼'}]);
  assert.equal(school.read().courses[0].room,'东楼 301');
  save([{...a,title:'微积分'}],'group');
  assert.deepEqual(school.read().courses.map(c=>c.title),['微积分','微积分']);
  assert.throws(()=>bells(6,bellTimes.slice(0,1)),/微积分.*节/);
  assert.equal(school.read().terms[0].schedules.length,1);
  bells(6,autumn.schedules[1].periods);
  const table = school.read();
  const {lessonsOn} = require('../out/electron/shared/timetable');
  assert.equal(lessonsOn(table,'2026-10-12')[0].start,'08:15');
  assert.equal(lessonsOn(table,'2026-10-14')[0].start,'14:10');
  const file = await work.backup(join(root,'bound'));
  save([{...table.courses[0], teacher:'黄老师'}]);
  const [x,y] = school.read().courses;
  assert.notEqual(x.groupId,y.groupId);
  assert.equal(y.teacher,'陈老师');
  await work.restore(file,'replace');
  assert.deepEqual(work.service().school.read(),table);
  const db = new DatabaseSync(file);
  db.exec("UPDATE course_rules SET week_spec='1-18'");
  db.close();
  await assert.rejects(work.restore(file,'replace'));
});

test('粘贴 Excel 周表保留空列、引号内换行、一格多课、分段和未定周次', () => {
  const path = join(__dirname,'../out/electron/shared/timetablePaste.js');
  assert.ok(fs.existsSync(path),'缺少粘贴解析器');
  const { parseGrid, tsv } = require(path);
  const source = '节次\t周一\t周三\t周日\r\n1–2\t高等数学 · 陈老师 · 东楼 301 · 1–8、10–16 周\t"数据库 · 李老师 · 实验楼 207 · 单周 1–16\n操作系统 · 张老师 · 西楼 203 · 双周 1–16"\t\r\n5–6\t物理实验 · 周次待定 · 实验室 B\t高等数学 · 陈老师 · 北楼 405 · 1–16 周\t';
  const grid = parseGrid(tsv(source),autumn);
  assert.deepEqual(grid.days,[1,3,7]);
  assert.equal(grid.cells.length,4);
  assert.deepEqual(grid.cells.flatMap(cell=>cell.entries.map(e=>[e.title,e.teacher,e.room,e.periodFrom,e.periodTo,e.cycle,e.weekSpec])),[
    ['高等数学','陈老师','东楼 301',1,2,'all','1–8、10–16'],
    ['数据库','李老师','实验楼 207',1,2,'odd','1–16'],
    ['操作系统','张老师','西楼 203',1,2,'even','1–16'],
    ['物理实验','','实验室 B',5,6,'all',''],
    ['高等数学','陈老师','北楼 405',5,6,'all','1–16']]);
  const partial = parseGrid(tsv('高数 · 陈老师 · 东楼 301 · 第1-9周(单)\t\n'),autumn);
  assert.equal(partial.days[0],0);
  assert.equal(partial.cells[0].entries[0].periodFrom,0);
  assert.equal(partial.cells[0].entries[0].cycle,'odd');
  const merged = parseGrid([[{text:'节次'},{text:'星期一'},{text:'星期二'}],
    [{text:'1'},{text:'实验\n王老师\n实验楼\n1-8周',rowSpan:2},{text:''}],
    [{text:'2'},{text:'讨论 · 李老师 · 东楼 · 第2周'}],
    [{text:'3'},{text:'待确认',colSpan:2}]],autumn);
  assert.equal(merged.cells[0].entries[0].periodTo,2);
  assert.equal(merged.cells[0].entries[0].teacher,'王老师');
  assert.equal(merged.cells[1].entries[0].weekday,2);
  assert.equal(merged.cells[2].entries[0].weekday,0);
  assert.throws(()=>parseGrid([[{text:'x',rowSpan:9999999}]],autumn),/过大/);
});

test('同一格单双周分别指定范围或节次不连续时不补齐，整行表头不丢掉原始内容', () => {
  const {parseGrid,tsv} = require('../out/electron/shared/timetablePaste');
  const rows = parseGrid(tsv('节次\t周三\n1-2\t讨论 · 陈老师 · 东楼 · 1–7周(单)、8–16周(双)\n3-4\t高数 · 张老师 · 301 · 1–8周 · 10–16周'),autumn);
  assert.equal(rows.cells[0].entries[0].weekSpec,'');
  assert.equal(rows.cells[1].entries[0].weekSpec,'');
  const partial = parseGrid(tsv('1\t高数 · 赵老师 · 101 · 1–4 周\n3\t周二'),autumn);
  assert.ok(partial.cells.some(c=>c.text.startsWith('高数')));
  const discontinuous = parseGrid([[{text:'节次'},{text:'周一'}],[{text:'1'},{text:'测试',rowSpan:2}],[{text:'3'}]],autumn);
  assert.equal(discontinuous.cells[0].entries[0].periodFrom,0);
});

test('笔记目录、中文正文搜索、保留 Markdown 空白、版本冲突和备份恢复', async t => {
  const { root, mkdir, cleanups } = fixture(t);
  const work = new Workspaces(join(root, 'prefs.json'), () => {});
  cleanups.push(() => work.close());
  work.choose(mkdir('writing'));
  const notes = work.service().notes;
  assert.ok(notes);
  const folder = notes.folder({id:null,name:'课程'});
  assert.throws(() => notes.folder({id:null,name:'课程'}), /存在/);
  notes.folder({id:folder.id, name:'专业课'});
  assert.equal(notes.list({folderId:'all',query:''}).folders[0].name,'专业课');
  const draft = { id:null, revision:null, folderId:folder.id, title:'课堂记录', body:'    code  \n\n链路层 🛰️\n' };
  const entry = notes.save(draft);
  assert.equal(entry.body,draft.body);
  const newer = notes.save({...entry, title:'网络基础'});
  const markdown = work.exportMarkdown(work.settings().session, entry.id, join(root,'class-notes'));
  assert.equal(fs.readFileSync(markdown,'utf8'),draft.body);
  assert.throws(() => work.exportMarkdown('stale',entry.id,markdown),/工作区/);
  assert.throws(() => notes.save(entry), /更新/);
  assert.throws(() => notes.remove({id:entry.id, revision:entry.revision}), /更新/);
  assert.equal(notes.list({folderId:folder.id,query:'链路层'}).items.length,1);
  assert.equal(notes.list({folderId:'all',query:'网络'}).items[0].body,undefined);
  assert.equal(notes.list({folderId:null,query:''}).items.length,0);
  const backup = await work.backup(join(root, 'written'));
  notes.deleteFolder(folder.id);
  const loose = notes.get(entry.id);
  assert.equal(loose.folderId,null);
  assert.throws(() => notes.save(newer), /更新/);
  notes.remove(loose);
  assert.throws(() => notes.get(loose.id), /不存在/);
  await work.restore(backup,'replace');
  assert.deepEqual(work.service().notes.get(entry.id),newer);
  const invalid = new DatabaseSync(backup);
  invalid.exec("UPDATE notes SET title='  '");
  invalid.close();
  await assert.rejects(work.restore(backup,'replace'));
});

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

const dropIdeas = 'DROP TABLE ideas; ALTER TABLE reminders DROP COLUMN standalone_details;';
const dropProjects = dropIdeas+'DROP TABLE repeat_rules; DROP TABLE project_tasks; DROP TABLE project_notes; DROP TABLE project_events; DROP TABLE projects;';
test('旧工作区升级前生成可读的 v1 副本，升级后保留待办且不反复迁移', (t) => {
  const { root } = fixture(t);
  const file = join(root, DATABASE_NAME);
  const old = new WorkspaceService(openDatabase(file, true));
  old.writeTask(null, baseTask);
  old.db.exec(dropProjects);
  old.db.exec('DROP TABLE journal; DROP TABLE IF EXISTS course_rules; DROP TABLE IF EXISTS schedules; DROP TABLE IF EXISTS courses; DROP TABLE IF EXISTS terms; DROP TABLE IF EXISTS notes; DROP TABLE IF EXISTS folders; PRAGMA user_version=1');
  old.close();
  const next = new WorkspaceService(openDatabase(file, false));
  try {
    assert.equal(next.task(1).title, baseTask.title);
    assert.equal(next.db.prepare('PRAGMA user_version').get().user_version, 7);
    for (const table of ['courses','terms','folders','notes','schedules','course_rules']) {
      assert.equal(next.db.prepare('SELECT count(*) AS n FROM '+table).get().n, 0);
    }
  } finally { next.close(); }
  openDatabase(file, false).close();
  const folder = join(root, 'protection');
  const files = fs.readdirSync(folder);
  assert.equal(files.length, 1);
  const prior = require('../out/electron/main/database').validateBackup(join(folder, files[0]));
  try {
    assert.equal(prior.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(prior.prepare('SELECT title FROM tasks').get().title, baseTask.title);
  } finally { prior.close(); }
});

test('v2 旧库和保护副本按原结构读取，升级后同名不同组且手动时间、笔记修订号不变', t => {
  const {root} = fixture(t);
  const file = join(root,DATABASE_NAME);
  const old = openDatabase(file,true);
  old.exec(dropProjects);
  old.exec(`
    DROP TABLE journal;
    DROP TABLE IF EXISTS course_rules;
    DROP TABLE IF EXISTS schedules;
    PRAGMA user_version=2;
    INSERT INTO terms VALUES(1,'秋季','2026-09-07',16);
    INSERT INTO courses VALUES(9,1,'高数','陈老师','A',1,'08:00','09:40',1,16,'odd'),
      (15,1,'高数','陈老师','B',3,'14:10','15:50',2,14,'even');
    INSERT INTO notes VALUES(7,NULL,'历史','  正文  ',123456,4);
  `);
  old.close();
  const service = new WorkspaceService(openDatabase(file,false));
  try {
    const [a,b] = service.school.read().courses;
    assert.notEqual(a.groupId,b.groupId);
    assert.deepEqual([a.id,a.start,a.end,a.periodFrom,a.cycle,a.room],[9,'08:00','09:40',null,'odd','A']);
    assert.deepEqual([b.id,b.start,b.end,b.periodFrom,b.cycle,b.room],[15,'14:10','15:50',null,'even','B']);
    assert.equal(service.notes.get(7).revision,4);
    assert.equal(service.notes.get(7).body,'  正文  ');
    const dir = join(root,'protection');
    const prior = require('../out/electron/main/database').validateBackup(join(dir,fs.readdirSync(dir)[0]));
    try { assert.equal(prior.prepare('PRAGMA user_version').get().user_version,2); } finally { prior.close(); }
  } finally { service.close(); }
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
  const originalSession = workspaces.settings().session;
  const replace = await workspaces.restore(backup, 'replace');
  assert.notEqual(workspaces.settings().session, originalSession);
  assert.throws(() => workspaces.forSession(originalSession).deleteTask(1), /工作区已变更/);
  assert.throws(() => workspaces.forSession(undefined), /工作区已变更/);
  assert.equal(workspaces.forSession(workspaces.settings().session).task(1).title, baseTask.title);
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
  const reminder = workspaces.service().writeReminder({ kind: 'task', id: 1 }, now);
  assert.equal(workspaces.service().claim(now, now).id, reminder.id);
  const patch = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === join(source, DATABASE_NAME)) throw Object.assign(new Error('simulated lock'), { code: 'EPERM' });
    actualRename(from, to);
  });
  await assert.rejects(workspaces.restore(backup, 'replace'), /恢复中断，已继续使用/);
  patch.mock.restore();
  assert.equal(workspaces.service().snapshot().tasks.length, 2);
  assert.equal(workspaces.service().snapshot().reminders[0].status, 'uncertain');
  assert.equal(workspaces.service().claim(now, now), undefined);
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

test('每日心得按本地日期保存 Markdown，校验版本，跨年回顾只返回范围内的摘要', t => {
  const {root,cleanups} = fixture(t);
  const path = join(root,DATABASE_NAME);
  let s = new WorkspaceService(openDatabase(path,true));
  cleanups.push(()=>s.close());
  const day = '2026-12-31';
  assert.equal(typeof s.notes.journal, 'function');
  const blank = s.notes.journal(day);
  assert.deepEqual(blank,{day,body:'',revision:0});
  const draft = {...blank,body:'## 笔记\n\n今天的回顾  '};
  const saved = s.notes.saveJournal(draft);
  assert.equal(saved.revision,1);
  assert.throws(()=>s.notes.saveJournal(draft), /更新/);
  assert.throws(()=>s.notes.saveJournal({...saved,day:'2026-02-29'}), /日期/);
  s.notes.saveJournal({...saved,body:'新的内容'});
  s.notes.saveJournal({day:'2027-01-01',body:'开始',revision:0});
  s.close();
  s = new WorkspaceService(openDatabase(path,false));
  assert.equal(s.notes.journal(day).body,'新的内容');
  assert.deepEqual(s.notes.review({from:day,to:'2027-01-01'}),[
    {day:'2027-01-01',excerpt:'开始'},{day,excerpt:'新的内容'}]);
  assert.deepEqual(s.notes.review({from:day,to:day}),[{day,excerpt:'新的内容'}]);
});

function dailyService(t, clock=()=>now) {
  const { root, cleanups } = fixture(t);
  const service = new WorkspaceService(openDatabase(join(root,DATABASE_NAME),true),clock);
  cleanups.push(()=>service.close());
  return service;
}

test('灵感独立保存，转为待办时仅成功提交一次并保留可选提醒', t=>{
  const s=dailyService(t);
  assert.deepEqual(s.snapshot().ideas,[]);
  const idea=s.saveIdea({id:null,title:'脑图构想',details:'列出三个方向'});
  const updated=s.saveIdea({...idea,title:'改进脑图'});
  assert.deepEqual(s.snapshot().ideas,[updated]);
  assert.equal(s.snapshot().tasks.length,0);
  assert.equal('ideas' in new AgentWorkspaceV1(s).query({read:true}),false);
  const input={id:null,task:{...baseTask,title:updated.title,details:updated.details},
    source:{kind:'idea',id:idea.id},reminderAt:now+60000};
  assert.throws(()=>s.saveTask({...input,reminderAt:'错误时间'}),/时间/);
  assert.deepEqual(s.snapshot().ideas,[updated]);
  assert.equal(s.snapshot().tasks.length,0);
  const task=s.saveTask(input);
  assert.equal(task.details,idea.details);
  assert.deepEqual(s.snapshot().ideas,[]);
  assert.deepEqual(s.snapshot().reminders[0].entity,{kind:'task',id:task.id});
  assert.throws(()=>s.saveTask(input),/不存在|已转换/);
  assert.equal(s.snapshot().tasks.length,1);
});

test('灵感转为独立提醒后可恢复，再转为待办沿用原提醒、完成与撤销规则', async t=>{
  const {root,mkdir,cleanups}=fixture(t);
  const work=new Workspaces(join(root,'profile.json'),err=>{throw err});
  cleanups.push(()=>work.close());
  work.choose(mkdir('original'));
  const s=work.service();
  const idea=s.saveIdea({id:null,title:'讲座',details:'准备提问'});
  const spare=s.saveIdea({id:null,title:'保留灵感',details:''});
  const input={ideaId:idea.id,title:idea.title,details:idea.details,fireAt:Date.now()+86400000};
  assert.equal(typeof s.saveStandalone,'function');
  const r=s.saveStandalone(input);
  assert.equal(r.entity,null);
  assert.equal(r.standaloneDetails,idea.details);
  assert.throws(()=>s.saveStandalone(input),/已转换/);
  assert.deepEqual(s.snapshot().ideas,[spare]);
  assert.deepEqual(s.snapshot().tasks,[]);
  assert.deepEqual(new AgentWorkspaceV1(s).query({read:true}).reminders,[]);
  const backup=join(root,'copy.pwsbackup');
  await work.backup(backup);
  await work.restore(backup,'new',mkdir('restored'));
  const next=work.service();
  assert.deepEqual(next.snapshot().ideas,[spare]);
  assert.deepEqual(next.snapshot().reminders,[r]);
  const convert={id:null,task:{...baseTask,title:'参加讲座',details:r.standaloneDetails},
    reminderAt:null,source:{kind:'reminder',id:r.id}};
  assert.throws(()=>next.saveTask({...convert,task:{...baseTask,status:'done'}}));
  assert.deepEqual(next.snapshot().reminders,[r]);
  const task=next.saveTask(convert);
  assert.throws(()=>next.saveTask(convert));
  assert.equal(next.snapshot().tasks.length,1);
  const linked=next.snapshot().reminders;
  assert.equal(linked.length,1);
  assert.equal(linked[0].id,r.id);
  assert.equal(linked[0].fireAt,r.fireAt);
  assert.equal(linked[0].title,task.title);
  assert.deepEqual(linked[0].entity,{kind:'task',id:task.id});
  const key=next.completeTask(task.id);
  assert.equal(next.snapshot().reminders[0].status,'cancelled');
  next.undoTask(key);
  assert.deepEqual(next.snapshot().reminders,linked);
});

test('独立提醒发送中拒绝转换，历史转待办保留已读、原题和时间且不重发', t=>{
  const s=dailyService(t);
  const r=s.saveStandalone({ideaId:null,title:'课后复盘',details:'',fireAt:now});
  const input={id:null,source:{kind:'reminder',id:r.id},task:baseTask,reminderAt:null};
  const claimed=s.claim(now,now);
  assert.equal(claimed.standaloneDetails,'');
  assert.throws(()=>s.saveTask(input),/正在发送/);
  assert.equal(s.snapshot().tasks.length,0);
  s.finish(r.id,'sent');
  s.markRead(r.id,true);
  const task=s.saveTask(input);
  assert.equal(s.claim(now+5000,now),undefined);
  const history=s.snapshot().reminders[0];
  assert.deepEqual([history.title,history.fireAt,history.readAt,history.status],[r.title,now,now,'sent']);
  s.deleteTask(task.id);
  assert.equal(s.snapshot().reminders[0].entity,null);
  assert.throws(()=>s.saveTask(input),/已转换/);
});

test('就地改期只改计划日，保留截止日、提醒和独立日程', t=>{
  const s = dailyService(t);
  const task = s.writeTask(null,baseTask);
  s.writeReminder({kind:'task',id:task.id},now+100);
  s.writeEvent(null,{title:'实验',details:'',taskId:task.id,allDay:true,startDate:baseTask.planDate,endDate:baseTask.planDate});
  const snapshot = s.snapshot();
  assert.equal(typeof s.planTask,'function');
  assert.deepEqual(s.planTask({id:task.id,day:'2027-01-01'}),{...task,planDate:'2027-01-01'});
  assert.throws(()=>s.planTask({id:task.id,day:'2027-02-29'}),/日期/);
  s.planTask({id:task.id,day:null});
  assert.deepEqual(s.snapshot(),{...snapshot,tasks:[{...task,planDate:null}]});
});

test('撤销完成只恢复当次取消且未来的提醒，拒绝重复、过期、跨会话和被修改的撤销', t=>{
  let tick = now;
  const s = dailyService(t,()=>tick);
  const task = s.writeTask(null,{...baseTask,status:'doing'});
  const ref = {kind:'task',id:task.id};
  const reminders = [1,2,3,4,5,6].map(n=>s.writeReminder(ref,now+n));
  s.cancelReminder(reminders[4].id);
  s.db.exec("UPDATE reminders SET status=CASE id WHEN 1 THEN 'sent' WHEN 2 THEN 'sending' WHEN 3 THEN 'uncertain' END WHERE id<=3");
  const event = s.writeEvent(null,{allDay:true,startDate:baseTask.planDate,endDate:baseTask.planDate,title:'讨论',details:'',taskId:task.id});
  s.writeReminder({kind:'event',id:event.id},now+9);
  const states=()=>s.snapshot().reminders.sort((a,b)=>a.id-b.id).map(r=>r.status);
  assert.equal(typeof s.completeTask,'function');
  const key=s.completeTask(task.id);
  assert.throws(()=>s.completeTask(task.id));
  assert.deepEqual(states(),['sent','sending','uncertain','cancelled','cancelled','cancelled','pending']);
  tick+=4;
  assert.throws(()=>dailyService(t).undoTask(key));
  assert.equal(s.undoTask(key).status,'doing');
  assert.deepEqual(states(),['sent','sending','uncertain','cancelled','cancelled','pending','pending']);
  assert.throws(()=>s.undoTask(key));
  const changed=s.completeTask(task.id);
  s.planTask({id:task.id, day:null});
  assert.throws(()=>s.undoTask(changed));
  const other = s.writeTask(null,baseTask);
  const key2=s.completeTask(other.id);
  assert.equal(s.undoTask(key2).status,'todo');
  const late=s.completeTask(other.id);
  tick+=3600000;
  assert.throws(()=>s.undoTask(late));
  const gone=s.completeTask(s.writeTask(null,baseTask).id);
  s.deleteTask(3);
  assert.throws(()=>s.undoTask(gone));
});

test('项目归属唯一，进度随任务变化，解除和删除项目均保留资料', t=>{
  const s = dailyService(t);
  const task = s.writeTask(null,baseTask);
  const done = s.writeTask(null,{...baseTask,status:'done'});
  const cancelled = s.writeTask(null,{...baseTask,status:'cancelled'});
  const event=s.writeEvent(null,{title:'项目例会',details:'',allDay:true,startDate:'2027-01-01',endDate:'2027-01-01',taskId:null});
  const note=s.notes.save({id:null,folderId:null,title:'计划',body:'内容'});
  assert.ok(s.projects);
  const id = s.projects.save({id:null,title:'课程项目',details:'提交作品'});
  const link=(kind,target,attach=true,project=id)=>s.projects.link({project,kind,id:target.id,attach});
  link('task',task); link('task',done); link('task',cancelled);
  link('event',event); link('note',note); link('note',note);
  const current=()=>s.projects.list().find(p=>p.id===id);
  assert.deepEqual(current().progress,{done:1,total:2});
  assert.deepEqual(current().notes,[1]);
  assert.deepEqual(current().events,[1]);
  s.setTaskStatus(task.id,'done');
  assert.deepEqual(current().progress,{done:2,total:2});
  const other=s.projects.save({id:null,title:'其他',details:''});
  assert.throws(()=>link('task',task,true,other),/归属/);
  link('task',task,false);
  link('task',task,true,other);
  assert.throws(()=>link('invalid',event));
  s.projects.remove(id);
  assert.ok(!current());
  assert.equal(s.task(done.id).title,baseTask.title);
  assert.equal(s.notes.get(note.id).body,'内容');
  assert.equal(s.event(event.id).title,event.title);
  s.deleteTask(task.id);
  assert.deepEqual(s.projects.list()[0].tasks,[]);
});

test('工作区分组检索中文正文、四类同号、重复标题、第 51 条及有效教学周', t=>{
  const s=dailyService(t);
  s.writeTask(null,{...baseTask,title:'网络'});
  for(let i=0;i<50;i++) s.writeTask(null,{...baseTask,title:'网络工具'});
  const term=s.school.saveTerm({id:null,name:'秋季',start:'2026-09-07',weeks:16});
  s.school.saveCourse({...maths,id:null,termId:term.id,cycle:'even',weekSpec:'3-6',title:'网络',periodFrom:null,periodTo:null});
  s.notes.save({id:null,folderId:null,title:'练习',body:'复习网络协议'+'文'.repeat(5000)});
  s.writeEvent(null,{title:'网络',allDay:true,taskId:null,details:'',startDate:'2026-12-30',endDate:'2027-01-02'});
  assert.equal(typeof s.search,'function');
  const hits = s.search({query:'网络',limit:8});
  assert.equal(hits.filter(h=>h.kind==='task').length,8);
  const all = s.search({query:'网络',limit:56});
  assert.equal(all.filter(h=>h.id===1).length,4);
  assert.equal(all.find(h=>h.kind==='course').day,'2026-09-28');
  assert.equal(all.find(h=>h.kind==='event').day,'2026-12-30');
  const [note]=s.search({query:'网络协议',limit:8});
  assert.equal(note.kind,'note');
  assert.ok(note.detail.includes('网络协议') && note.detail.length<120);
  assert.ok(!('body' in note));
  assert.deepEqual(s.search({query:'%',limit:8}),[]);
  assert.throws(()=>s.search({query:'网络',limit:0}));
});

test('统计按截止日计算完成率，按实际完成日计入趋势，取消与零分母单独处理', ()=>{
  const {statistics}=require('../out/electron/shared/dates');
  assert.equal(typeof statistics,'function');
  const from='2026-12-31',to='2027-01-01';
  const finished = (dueDate,day)=>({...baseTask,status:'done',dueDate,completedAt:+dayDate(day)});
  const chart=statistics([
    finished(from,to),finished(to,from),finished(null,to),finished('2027-01-02',to),
    finished(from,'2027-01-04'),{...baseTask,dueDate:to,status:'cancelled',completedAt:null},
    {...baseTask,dueDate:to,status:'doing',completedAt:null},
  ],from,to);
  assert.deepEqual(chart.totals,{due:4,done:3,onTime:1,completed:4,cancelled:1,rate:75});
  assert.deepEqual(chart.days.map(d=>[d.day,d.due,d.completed]),[[from,2,1],[to,2,3]]);
  assert.equal(statistics([],from,from).totals.rate,null);
  assert.equal(statistics([],'2024-02-28','2024-03-01').days.length,3);
  assert.throws(()=>statistics([],to,from));
  assert.throws(()=>statistics([],'2025-02-29',to));
  assert.throws(()=>statistics([],'2025-01-01',to));
});

test('重复任务从起始日推算月末，回拨、删除单次和恢复备份都不重复生成',async t=>{
  const {root,mkdir,cleanups}=fixture(t);
  const work=new Workspaces(join(root,'prefs.json'),()=>{});
  cleanups.push(()=>work.close());
  work.choose(mkdir('initial'));
  let s=work.service();
  assert.ok(s.recurring);
  const rule={title:'月度总结',details:'每月底',frequency:'monthly',start:'2027-01-31',end:'2027-03-31',due:true};
  s.recurring.add(rule,'2027-01-30');
  assert.equal(s.recurring.generate('2027-03-30'),2);
  assert.deepEqual(s.snapshot().tasks.map(x=>x.planDate),['2027-02-28','2027-01-31']);
  s.deleteTask(1);
  assert.equal(s.recurring.generate('2027-03-30'),0);
  const backup=await work.backup(join(root,'daily'));
  await work.restore(backup,'new',mkdir('restore'));
  s=work.service();
  assert.equal(s.recurring.generate('2027-04-30'),1);
  assert.equal(s.recurring.generate('2027-02-01'),0);
  assert.equal(s.recurring.list()[0].next,null);
  assert.deepEqual(s.snapshot().tasks.map(x=>x.dueDate),['2027-03-31','2027-02-28']);
  const start='2028-02-28';
  for (const frequency of ['daily','weekly']) {
    s.recurring.add({...rule,frequency,start,end:null,due:false},start);
  }
  assert.equal(s.recurring.generate('2028-03-06'),8);
  assert.equal(s.recurring.generate('2028-03-06'),0);
  assert.equal(s.snapshot().tasks[0].dueDate,null);
  for (const item of s.recurring.list()) s.recurring.stop(item.id);
  assert.equal(s.recurring.generate('2029-01-01'),0);
  assert.equal(s.snapshot().tasks.length,12);
  assert.throws(()=>s.recurring.add({...rule,end:'2027-01-01'},start));
});

test('每日自动备份按工作区启用，同一天不覆盖，重新启动保留开关且能恢复',async t=>{
  const {root,mkdir,cleanups}=fixture(t);
  const prefs=join(root,'prefs.json');
  let w=new Workspaces(prefs,()=>{});
  cleanups.push(()=>w.close());
  const dir=mkdir('live');
  w.choose(dir);
  const day='2026-12-17';
  assert.equal(typeof w.automaticBackup,'function');
  assert.equal(w.automaticBackup(day),null);
  w.service().writeTask(null,baseTask);
  w.service().notes.saveJournal({day,body:'记录',revision:0});
  w.setAutoBackup(true);
  const file=w.automaticBackup(day);
  assert.ok(fs.existsSync(file));
  w.service().writeTask(null,baseTask);
  assert.equal(w.automaticBackup(day),file);
  w.close();
  w=new Workspaces(prefs,()=>{});
  w.start();
  assert.equal(w.settings().autoBackup,true);
  assert.equal(w.automaticBackup(day),file);
  assert.notEqual(w.automaticBackup('2026-12-18'),file);
  await w.restore(file,'new',mkdir('restored'));
  assert.equal(w.service().snapshot().tasks.length,1);
  assert.equal(w.service().notes.journal(day).body,'记录');
  assert.equal(w.automaticBackup('2026-12-19'),null);
  w.choose(dir);
  assert.equal(w.settings().autoBackup,true);
  w.setAutoBackup(false);
  assert.equal(w.automaticBackup('2026-12-19'),null);
  assert.ok(fs.existsSync(file));
});

test('模式 3 至 6 可升级到模式 7，保留心得、项目、待发提醒和旧备份', t=>{
  const {root,mkdir}=fixture(t);
  const {validateBackup}=require('../out/electron/main/database');
  for (const version of [3,4,5,6]) {
    const folder=mkdir('v'+version);
    const file=join(folder,DATABASE_NAME);
    const old=new WorkspaceService(openDatabase(file,true));
    try {
      old.writeTask(null,baseTask);
      if(version>=4) old.notes.saveJournal({day:'2026-12-10',body:'旧心得',revision:0});
      old.writeReminder({kind:'task',id:1},now+60000);
      if(version>=5){
        const id=old.projects.save({id:null,title:'作业',details:''});
        old.projects.link({kind:'task',id:1,project:id,attach:true});
        old.db.exec(dropIdeas);
        if(version===5) old.db.exec('DROP TABLE repeat_rules');
      } else old.db.exec(dropProjects);
      if(version<4) old.db.exec('DROP TABLE journal');
      old.db.exec('PRAGMA user_version='+version);
    } finally {old.close();}
    const current=new WorkspaceService(openDatabase(file,false));
    try {
      assert.equal(current.db.prepare('PRAGMA user_version').get().user_version,7);
      assert.deepEqual(current.snapshot().ideas,[]);
      assert.deepEqual(current.snapshot().reminders[0].entity,{kind:'task',id:1});
      assert.equal(current.snapshot().reminders[0].standaloneDetails,undefined);
      assert.equal(current.task(1).title,baseTask.title);
      if(version>=4) assert.equal(current.notes.journal('2026-12-10').body,'旧心得');
      if(version>=5) assert.deepEqual(current.projects.list()[0].tasks,[1]);
      const protectedDir=join(folder,'protection');
      const backup=validateBackup(join(protectedDir,fs.readdirSync(protectedDir)[0]));
      try {assert.equal(backup.prepare('PRAGMA user_version').get().user_version,version);}
      finally {backup.close();}
      current.db.exec("INSERT INTO repeat_rules VALUES(1,'坏规则','','2026-02-30',NULL,'weekly',0,'2027-01-01')");
    } finally {current.close();}
    assert.throws(()=>validateBackup(file),/日期/);
  }
});

test('重复生成中断时回滚整批和进度，恢复后只补一次', t=>{
  const s=dailyService(t);
  const start='2027-01-01';
  s.recurring.add({title:'每日复习',frequency:'daily',start,end:null,due:false,details:''},'2026-12-31');
  s.db.exec("CREATE TEMP TRIGGER fail_second BEFORE INSERT ON tasks WHEN NEW.plan_date='2027-01-02' BEGIN SELECT RAISE(ABORT,'stopped'); END");
  assert.throws(()=>s.recurring.generate('2027-01-03'),/stopped/);
  assert.equal(s.snapshot().tasks.length,0);
  assert.equal(s.recurring.list()[0].next,start);
  s.db.exec('DROP TRIGGER fail_second');
  assert.equal(s.recurring.generate('2027-01-03'),3);
  assert.equal(s.recurring.generate('2027-01-03'),0);
});
