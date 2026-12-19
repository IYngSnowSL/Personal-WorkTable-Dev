# Personal Workspace 个人工作台

在 Windows 上用一个本地工作区管理待办、课表、日程和 Markdown 笔记。打开首页就能看到本周的课程和日程、今天的任务以及未来七天的截止日期。无需账号，离线可用。

**[下载 Windows x64 安装包 · v0.8.0](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/download/v0.8.0/Personal-Workspace-Setup-0.8.0-x64.exe)**　[发行说明](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/tag/v0.8.0)　[文件校验与签名](docs/signing/README.md)　[使用指南](docs/GUIDE.md)　[MIT](LICENSE)

![月历中从计划日延续到截止日的待办，以及选中日期的事项](docs/screenshots/0.8.0/task-period.png)

## 开始使用

1. **已有工作区请先备份。** 在旧版「设置 → 保存备份」把文件另存到其他磁盘。0.8.0 首次打开旧库会先生成保护副本，再升级为模式 7。0.7.0 无法直接打开升级后的数据库。[查看回退步骤](docs/GUIDE.md#备份与升级)
2. 0.7.0 可在设置里检查更新。手动安装时请从托盘完全退出旧版，下载并[校验安装包](docs/0.8.0.md#文件校验)，沿用原安装位置。程序使用项目自签名证书，Windows 可能提示未知发布者。安装版自带运行环境。
3. 从开始菜单打开 **Personal Workspace**。首次使用可选一个空目录，继续使用时选含有 `workspace.sqlite` 的原目录。从备份恢复时请另选空目录。

工作区和备份均未加密。每日自动备份默认关闭，开启后保存在工作区内。请定期向其他磁盘另存一份手动备份。

## 更新与开机自启动

在 **设置 → 软件更新** 点击 **检查更新**。发现正式新版后点 **一键升级**，工作台会验证安装包、备份当前工作区、安装并重新打开。检查和下载由你发起，日常使用无需网络。

在 **设置 → 工作区 → 开机自启动** 控制 Windows 登录后是否进入托盘。双击桌面快捷方式可随时打开窗口。

0.6.0 及更早版本首次升级请使用上方安装包。[查看升级与备份说明](docs/0.8.0.md)

## 从上课到交作业

| 要做的事 | 在工作台里怎么做 |
| --- | --- |
| 安排这周 | 首页「本周日程」汇总每天的课程与日程。点「＋」按日新建，点日期在月历查看全部安排 |
| 随手记下一个想法 | 快速记录默认新增待办，也可选「灵感」。在[收集箱](docs/screenshots/0.8.0/ideas.png)将灵感转成待办或独立提醒。提醒再转待办时保留提醒时间和发送状态 |
| 排好一学期的课 | 建立学期，设置每节课的时间。复制 Excel 或网页上的周表，粘贴后逐项核对教师、单双周和地点。[试用示例课表](docs/examples/timetable-sample.tsv) |
| 今天动笔，周五提交 | 待办的计划日选今天，截止日选周五。月历把这段时间连成一条色带，点其中任一天都能找到原任务。只填一个日期时显示在当天。[查看联动操作](docs/GUIDE.md#ideas) |
| 边听课边记笔记 | 用 Markdown 分屏预览代码和公式。切去看课表再回来，可以从原位置继续写。按 `Ctrl+S` 保存 |
| 管理小组项目 | 把任务、笔记和讨论日程关联到同一项目，按待办完成情况查看进度。解除关联后保留原资料 |
| 回顾一周进度 | 在「每日心得」对照当天的课程和任务写下收获。在「统计」点选一天，分别核对当日截止和实际完成的事项 |

| 跨模块搜索与命令 | 每日心得与回顾 |
| --- | --- |
| [![按 Ctrl+K 查找任务和笔记](docs/screenshots/0.6.0/search.png)](docs/screenshots/0.6.0/search.png) | [![每日心得和日期关联](docs/screenshots/0.6.0/journal.png)](docs/screenshots/0.6.0/journal.png) |

按 `Ctrl+K` 搜索待办、笔记、课程和日程，输入 `>` 选择命令。想在其他应用里随手记一件事，可以在设置中启用 `Ctrl+Shift+Space`，工作台在托盘运行时也能收集。

[查看项目](docs/screenshots/0.6.0/project.png) · [深色统计页](docs/screenshots/0.6.0/statistics-dark.png) · [更多快捷键](docs/GUIDE.md#常用按键) · [常见问题](docs/GUIDE.md#常见问题)

## 从源码运行

试用源码时建议[用独立配置启动](docs/GUIDE.md#首次从源码启动)，将备份恢复到新目录，保留正式版的工作区。

使用 Windows x64、Git、Node.js 24.11.0 或更高版本及 npm。首次安装依赖和下载 Electron 需要网络。

```powershell
git clone https://github.com/IYngSnowSL/Personal-WorkTable-Dev.git
Set-Location -LiteralPath '.\Personal-WorkTable-Dev'
npm ci
npm run setup:electron
npm start
```

主进程使用 Electron 和内置的 `node:sqlite`，界面由 Vue 3、TypeScript 和 Vite 构建。无需另行部署数据库或服务器。

```powershell
npm run typecheck
npm test
npm run build
npm run test:desktop
npm run dist
```

`npm run dist` 在 `release/` 生成本地安装包。[签名构建](docs/signing/README.md#签名构建)需要开发者自己的证书。

## 项目资料

- [开发路线图](docs/ROADMAP.md) · [开发复核和资料导入计划](.hermes/plans/2026-12-20_020118-workspace-audit-imports.md) · [产品需求](docs/PRD.md) · [术语](CONTEXT.md) · [界面规范](docs/DESIGN_SYSTEM.md)
- [应用架构](docs/ARCHITECTURE.md) · [数据库与恢复](docs/DATABASE.md) · [开发与测试](docs/GUIDE.md#开发与测试)
- [0.8.0 联动与升级](docs/0.8.0.md) · [0.7.0 更新与实测](docs/0.7.0.md) · [0.6.0 使用说明](docs/0.6.0.md) · [验收步骤](docs/ACCEPTANCE.md) · [历史版本](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases)

## 许可

项目代码采用 [MIT 许可证](LICENSE)。分发时请保留版权和许可声明。第三方库沿用各自的许可证，见[第三方声明](THIRD_PARTY_NOTICES.txt)及程序目录中的 Electron 与 Chromium 许可文件。
