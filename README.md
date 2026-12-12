# Personal Workspace 0.2.0

适用于 Windows x64 的离线个人工作台。管理收集箱、待办、日程与提醒，按教学周查看课表，按目录整理 Markdown 笔记。无需登录，工作区保存在本机。

[课表预览](docs/screenshots/0.2.0/timetable.png) · [笔记分屏](docs/screenshots/0.2.0/notes.png) · [试用说明和验证记录](docs/0.2.0.md) · [开发计划](docs/ROADMAP.md)

## 安装与使用

1. 如果拿到 Windows 交付包，请将 ZIP 解压到普通用户目录，打开 `release/Personal-Workspace-Setup-0.2.0-x64.exe`。安装包未签名。GitHub 源码不含安装包，自行构建见下文。
2. 第一次打开时选择空目录，或选择已有 Personal Workspace 数据的目录。也可以从一份 `.pwsbackup` 恢复。
3. 在工作台安排今天要做的事。计划日和截止日可以不同。昨天安排过但没完成的任务会显示「错过计划」，点击标签打开待办并重新安排。
4. 在任务或日程表单中主动添加提醒。关闭窗口后可在任务栏托盘打开工作台或完全退出。Windows 登录启动可在设置中关闭。
5. 在设置中保存备份。可恢复到新目录，也可先保护当前数据再替换。每次替换的保护备份放在原工作区的 `protection` 目录。

新工作区默认显示米白绿色主题。旧版如果保留了深色，可点击右上角太阳图标切换。数据以未加密的 SQLite 文件保存在自选目录中。

升级前建议保留一份手动备份。首次打开 0.1.x 工作区时会先保存 `protection/before-upgrade-*.pwsbackup`，再升级数据库。旧版无法打开升级后的文件。如需使用旧版，请在旧版中将升级前的备份恢复到另一个空目录。

## 课表与笔记

在「课表」中新建学期，选择第一教学周的周一并填写总周数。添加课程时可以填写教师、地点、星期、时间和上课周次。支持每周、单周、双周，时间重叠会提示。课程自动显示在工作台和月历。修改一条安排会影响该时段的所有教学周。

在「笔记」中新建目录或直接记录。标题和正文支持中文搜索，输入停止约半秒后自动保存，也可以按 Ctrl+S。切到分屏可查看公式和代码高亮。点击下载图标可将当前笔记导出为 UTF-8 Markdown。删除目录时保留笔记。

## 开发与发行

需要 Windows x64 和 Node.js 24.11 或更新版本。首次拉取构建依赖及生成安装包时需要联网。程序随包包含运行时。开发与构建所用版本见锁文件，实际验证环境见复审记录。

```powershell
npm ci
npm run setup:electron
npm run typecheck
npm test
npm start
npm run build
npm run test:desktop
npm run dist
```

桌面测试用独立的临时用户配置和工作区，替换原生文件对话框的返回路径以便自动执行。可以将 `PWS_EXECUTABLE` 设置为已安装的程序路径，使用同一套测试验证安装后的版本。`PWS_SCREENSHOTS` 可指定测试截图输出目录。

本机项目目录的可执行文件继承低完整性标签，直接从该目录启动 Electron 曾失败。建议在普通用户目录解压交付包后安装。正式安装包保留沙箱。如需重新生成 Windows 图标，运行 `./scripts/build-icon.ps1`。

运行日志在 Electron 用户资料目录的 `workspace.log`，记录时间和错误类型。业务数据在自己选择的工作区，项目本身不含用户数据。

## 设计与验收

- [0.2.0 验收结果](docs/0.2.0.md)
- [0.1.1 历史记录](docs/REVIEW.md)
- [需求问答](docs/QA.md)
- [领域用语](CONTEXT.md)
- [架构决策](docs/ARCHITECTURE.md#关键决策)
- [产品需求](docs/PRD.md)
- [界面与交互](docs/DESIGN_SYSTEM.md)
- [架构与助手契约](docs/ARCHITECTURE.md)
- [数据库与恢复](docs/DATABASE.md)
- [分阶段交付与验收](docs/ACCEPTANCE.md)
