# 开发阶段与验收

当前正式版见 [0.8.0 验收记录](0.8.0.md)，发布前的开发快照见[实现和复核结果](../.hermes/plans/2026-12-20_020118-workspace-audit-imports.md#verification)。历史资料见 [0.7.0](0.7.0.md)、[0.6.0](0.6.0.md)、[0.2.1](0.2.1.md)和[首版复审](REVIEW.md)。

## 交付阶段

1. 首版打通 Windows x64 安装、SQLite 工作区、工作台、收集箱、待办、月历和提醒，交付两种备份恢复方式及进程内助手 V1 契约。
2. 0.1.2 优先修复恢复互斥与中断提醒，改善大列表和月历性能。
3. 0.2.0 同期交付 Markdown 笔记和课表，核对中文搜索、导出、教学周与单双周、首页和月历联动以及旧版升级恢复。
4. 0.2.1 支持学期作息、同课多时段和周表粘贴。按[示例](0.2.1.md#试用周表粘贴)核对新增、重复、跳过和分段周次。
5. 0.6.0 包含每日心得、续写、侧栏、改期和撤销、项目、搜索、统计和自动化。详见[开发计划](ROADMAP.md)。
6. 0.7.0 加入主动检查更新、签名与保护副本验证、登录启动状态回读。模拟回调与实际安装器试验分开记录。
7. 0.8.0 增加首页周视图和月历周期，灵感可转待办或独立提醒，独立提醒可转待办。核对默认待办、取消转换、重复点击、提醒已发送与发送中、旧会话及原处替换。

## 验证 0.7.0 升级到 0.8.0

准备两版主程序及各自的完整运行目录，在同一 PowerShell 会话依次执行以下步骤。先用 0.7.0 写入测试数据，再用 0.8.0 打开同一工作区，核对模式 6 保护副本与模式 7 新库。单独验证旧发行版本时使用匹配该版本的测试代码。

```powershell
npm run build
$env:PWS_TRIAL = Join-Path ([IO.Path]::GetTempPath()) ('Personal-Workspace-Validation-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $env:PWS_TRIAL
$env:PWS_INITIAL_VERSION = '0.7.0'
$env:PWS_EXECUTABLE = 'C:\path\to\0.7.0\Personal Workspace.exe'
node --test tests/upgrade.test.cjs
if ($LASTEXITCODE) { throw '0.7.0 写入失败' }
$env:PWS_EXECUTABLE = 'C:\path\to\0.8.0\Personal Workspace.exe'
$env:PWS_EXPECT_VERSION = '0.8.0'
node --test tests/upgrade.test.cjs
```

两段均成功才算通过。若第二段改用源码，清空 `PWS_EXECUTABLE`、设置 `PWS_EXPECT_VERSION=development` 并运行 `node --require ./scripts/electron-dev.cjs --test tests/upgrade.test.cjs`。升级测试只验证应用打开已有资料。整机断网安装、覆盖安装、卸载和实际 Windows 会话行为按下文另验。

## 首版验收方法

- `npm run typecheck` 检查主进程、preload 和界面类型。`npm test` 覆盖关系、计划日和截止日、提醒边界、持久化、备份损坏、替换失败和助手授权回滚。
- `npm run test:desktop` 用 Electron 启动实际应用。文件对话框按测试路径自动选择，从空目录开始完成待办、月历、通知中心、关窗到托盘、两种恢复和重启。可对正式安装的程序运行同一测试。
- 手工按下面的步骤检查依赖 Windows 会话与系统设置的行为。记录安装包版本、Windows 版本、结果和遇到的异常。

## Windows 手工验证

1. 用空测试目录安装并启动。保持登录启动开关打开。登录 Windows 后，确认托盘有图标且应用没有主动展示主窗口。关闭设置中的登录启动开关后重复确认。
2. 创建今天计划、下一个周五截止的任务，设置一分钟后的提醒。关闭窗口，等待系统通知。点击通知应打开关联待办。完成任务后确认其另一条未触发提醒已取消。
3. 创建临近提醒后让设备休眠，唤醒时核对补发顺序。再用托盘菜单完全退出，错过一条提醒后重开。核对历史和未读状态。用同一安装版本重新打开，确认已发送条目没有再次弹出。
4. 在与现有工作区不同的目录恢复一份测试备份，再测试替换。确认保护备份可打开，旧目录可重新选择。用截断的备份复测，现有内容应继续可用。
5. 保留测试工作区后重装或升级，确认目录和任务数据仍可打开。卸载测试安装时确认工作区文件保留。

## 在隔离环境复测

普通桌面回归使用已构建程序。下面的 PowerShell 示例使用安装目录下的可执行文件，文件路径按实际安装位置填写。`PWS_TEST_NOTIFICATION` 为可选项，启用后会请求一次真实的本机系统通知。

```powershell
$env:PWS_EXECUTABLE = 'C:\path\to\Personal Workspace.exe'
$env:PWS_SCREENSHOTS = Join-Path $PWD 'test-results/screenshots'
$env:PWS_TEST_NOTIFICATION = '1'
npm run test:desktop
```

工作区升级测试使用 [tests/upgrade.test.cjs](../tests/upgrade.test.cjs)。新建 `Personal-Workspace-Validation-<32位小写十六进制编号>` 临时目录，把绝对路径赋给 `PWS_TRIAL`。设置 `PWS_INITIAL_VERSION=0.1.2` 并让 `PWS_EXECUTABLE` 指向对应的程序，运行 `node --test tests/upgrade.test.cjs` 创建数据。将 `PWS_EXECUTABLE` 指向 0.2.0 程序，再运行一次核对计划、截止和升级前保护副本。安装器原位升级和卸载需另测。

0.2.0 的 [课表与笔记桌面回归](../tests/study.test.cjs) 已并入 `npm run test:desktop`。测试包含单双周、时间冲突提示、月历改课、公式与代码预览、Markdown 导出、删除目录、切页与退出前保存、同路径备份还原和最小窗口宽度。

从 0.2.0 验证 0.2.1 时，先指定全新的隔离目录，设置 `PWS_INITIAL_VERSION=0.2.0` 并使用旧程序运行升级测试。第二次使用同一目录，设置 `PWS_EXPECT_VERSION=0.2.1` 并切到新版主程序。核对旧同名课程仍独立、笔记修订号保留、保护副本可读。对比长列表用时可针对两个版本分别指定 `PWS_EXECUTABLE` 并运行 `node --test tests/performance.test.cjs`。

桌面回归通过 `--user-data-dir` 隔离配置，不写用户的登录启动项。测试将页面网络设置为离线，没有断开整台电脑的网络连接。模拟二次启动和调度器唤醒仍须配合真实登录与休眠手工检查。

从 0.2.1 验证 0.6.0 时，使用新的隔离目录，先设置 `PWS_INITIAL_VERSION=0.2.1` 并指定旧程序，运行 `node --test tests/upgrade.test.cjs`。然后在同一目录设置 `PWS_EXPECT_VERSION=0.6.0` 并指定新程序，重复运行。检查迁移前模式 3、迁移后模式 6、外键、课程、笔记与任务日期。桌面回归会短暂注册并注销 Ctrl+Shift+Space，模拟一次注册冲突并调用注册的回调。真实键盘跨应用唤起需在桌面会话另测。
