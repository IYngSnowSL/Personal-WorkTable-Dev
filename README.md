# Personal Workspace 0.2.1

Windows x64 上的个人离线工作台。打开应用就能看今天要做的事、即将截止的任务和今天的课。用收集箱暂存想法，在月历排日程，用 Markdown 写笔记。无需登录，数据留在自己选的本地目录。

[下载 Windows x64 安装程序](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/download/v0.2.1/Personal-Workspace-Setup-0.2.1-x64.exe) · [更新说明](docs/0.2.1.md) · [快速启动](#快速启动) · [第一次打开](#第一次打开) · [课表和笔记](#课表和笔记) · [备份与升级](#备份与升级) · [常见问题](#常见问题) · [开发与测试](#开发与测试) · [开发计划](docs/ROADMAP.md)

![今日工作台，左侧按逾期、错过计划和今天分类，右侧显示今日日程及即将截止的待办](docs/screenshots/0.2.0/workspace.png)

## 快速启动

| 你手上有什么 | 从哪里开始 |
| --- | --- |
| 已经安装好的应用 | 从 Windows 开始菜单打开 **Personal Workspace**。已经在运行时，单击任务栏右下角的托盘图标 |
| 已装好依赖的本地仓库 | 在有 `package.json` 的目录打开 PowerShell，运行 `npm start` |
| 还未安装 | 在 [GitHub Releases](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/tag/v0.2.1) 下载 Windows x64 安装程序，详见[使用安装包](#使用安装包) |
| 第一次从 GitHub 获取源码 | 按[首次从源码启动](#首次从源码启动)安装一次开发依赖 |

### 已有源码和依赖

在文件资源管理器中进入项目根目录，右键选择「在终端中打开」，运行

```powershell
npm start
```

命令会先编译主进程和界面，再打开桌面窗口。看到 Vite 显示 `built in` 后等窗口出现即可。运行期间保留终端，结束时在托盘菜单点「完全退出」。日常启动只需要这一条命令。

### 使用安装包

1. 已有工作区时先用旧版保存备份，再从托盘完全退出。请阅读[备份与升级](#备份与升级)。
2. 下载 [Personal-Workspace-Setup-0.2.1-x64.exe](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/download/v0.2.1/Personal-Workspace-Setup-0.2.1-x64.exe)。安装包未签名，请核对来源和 [SHA-256](docs/0.2.1.md#文件校验)。
3. 运行安装程序，按向导完成安装，从开始菜单打开应用。安装版自带运行环境，无需另装 Node.js 或数据库服务。

```powershell
# 在下载目录运行
Get-FileHash -LiteralPath '.\Personal-Workspace-Setup-0.2.1-x64.exe' -Algorithm SHA256
```

本地发行目录中的安装程序位于 `release\0.2.1\`。GitHub 的「Download ZIP」和「Source code」提供源码快照，安装程序请从 Release 的 Assets 下载。

### 首次从源码启动

使用 Windows x64、Node.js 24.11.0 或更高版本及 npm。下面的克隆命令还需要 Git。首次下载依赖、Electron 运行时和打包工具需要网络。

```powershell
git clone https://github.com/IYngSnowSL/Personal-WorkTable-Dev.git
Set-Location -LiteralPath '.\Personal-WorkTable-Dev'
node --version
npm --version
npm ci
npm run setup:electron
npm start
```

已下载源码的用户直接在源码根目录从 `node --version` 开始。逐条执行，上一条成功后继续。`npm ci` 会根据锁文件重装依赖，首次准备或锁文件更新时再用。应用通过 Electron 的本地接口访问数据，单独在浏览器打开 HTML 无法使用工作区。

## 第一次打开

1. 在「选择你的工作区」页面选择一种方式。
   - **从空白开始**　新建一个空文件夹，例如 `D:\PersonalWorkspaceData`，点「选择工作区目录」并选中它。
   - **打开已有数据**　选择包含 `workspace.sqlite` 的文件夹。已有工作区不要求为空。
   - **从备份开始**　点「从备份恢复」，选本应用生成的 `.pwsbackup`，再选一个空目录。
2. 进入「设置 → 工作区」核对当前目录。建议把数据放在源码、程序安装目录和构建输出目录之外。以后点「选择目录」即可切换工作区。
3. 安装版默认在登录 Windows 后进入托盘。可在「设置 → 登录时启动」关闭。源码运行和隔离测试不会注册 Windows 登录启动项。
4. 右上角可切换浅色或深色。关闭主窗口通常会留在托盘，仍会检查提醒。托盘不可用时界面会提示关闭窗口的影响。

## 日常使用

| 想做的事 | 操作 |
| --- | --- |
| 先记下一件事 | 在「收集箱」输入标题，按 Enter 或点「收集」。快速录入默认不设计划日、截止日和提醒 |
| 今天开始做，周五前交 | 新建待办，把计划日设为今天，截止日期设为周五。今天在工作台处理，周五在月历看到截止项 |
| 找昨天没做完的任务 | 查看「错过计划」，点「重新安排」自行改日期。已过截止日的任务另标「已逾期」。同一任务在工作台只列一次 |
| 查一个月的安排 | 月历点日期看当天详情。格子最多展示两条，额外条目显示为加号和数量。可在选中日期新建日程 |
| 收到到点通知 | 编辑待办或日程时勾选「添加一条提醒」。还可从「提醒」页为同一事项增加其他时间的提醒 |
| 核对提醒去向 | 在「提醒」页筛选待提醒或历史记录，打开关联事项、取消待发提醒或标记已读 |

计划日表示打算何时处理，截止日期表示最迟何时完成。两者可分别留空。完成或取消待办会取消它直接关联的待发提醒，重新打开待办时需重新设置提醒。关联的独立日程及其提醒保留。

应用启动或电脑唤醒时，会补查过去 72 小时内仍有效的到期提醒。更早的记录留在应用内。显示「发送结果未知」的提醒需自行核对。Windows 通知设置会影响横幅显示。

## 课表和笔记

### 按节次安排一门课

1. 打开「课表 → 新建学期」，填写学期名称、第一教学周的周一和总周数。在「学期作息」核对每节起止时间，第一次建议从第 1 周生效。
2. 点击周一的空白课格，填写课名、教师和地点，选择起止节次。点「添加时段」再填周三的安排。教学周可写 `1–8、10–16`，重复规则可选单周或双周。
3. 修改地点、时间或周次只影响当前时段。改课名或教师时，可选择整门课，也可仅修改当前时段并让它独立。保存新作息后，绑定节次的课在生效区间内自动调整，手动时间保持不变。
4. 工作台和月历显示实际日期的课次。课程不自动生成日程或提醒。要安排课前提醒，可另建日程。

![按教学周查看节次、分段周次和同课多时段](docs/screenshots/0.2.1/timetable-bound.png)

### 粘贴一张周表

在 Excel 或网页复制含星期和节次的区域，点「粘贴课表」，在粘贴区按 Ctrl+V。点击「待核对」查看原文，校正星期、节次、教师和周次。可拆分或跳过单个时段。重复项自动跳过，冲突须核对后保留。同名同教师的时段只有勾选归组才会关联。确认前可随时取消。

可以在空学期试用[周表示例](docs/examples/timetable-sample.tsv)，按[导入说明](docs/0.2.1.md)核对单双周和第 9 周。粘贴只在本机解析，暂不读取学校账号、截图或原生 Excel 文件。

![粘贴预览，左侧查看来源，右侧核对课程](docs/screenshots/0.2.1/paste-preview.png)

### 写一篇可搜索的笔记

1. 进入「笔记」，按需新建目录，点「新建笔记」，填写标题和 Markdown 正文。
2. 停止输入约半秒会自动保存。看底栏确认结果，或按 Ctrl+S 立即保存。保存失败时先保留正文并重试。
3. 选择「分屏」或「预览」查看代码高亮和 KaTeX 公式。输入中文关键词可匹配标题和正文。
4. 点击下载图标导出 UTF-8 的 `.md` 文件。删除目录后，里面的笔记仍在「未分类」中。

当前支持单层目录，预览禁用原始 HTML 和远程图片。暂不管理附件。导出单篇笔记只包含该篇内容，完整迁移请使用工作区备份。

![Markdown 源文与公式、代码预览分屏](docs/screenshots/0.2.0/notes.png)

### 常用按键

| 按键 | 功能 |
| --- | --- |
| Ctrl+N | 按当前页面新建待办、日程、提醒、课程或笔记。课表没有学期时先新建学期 |
| Ctrl+S | 在笔记编辑区立即保存 |
| Enter | 在收集箱的快速输入框提交待办 |
| Esc | 关闭当前可取消的编辑对话框 |

## 备份与升级

**换电脑或升级前先去「设置 → 备份与恢复 → 保存备份」，把文件另存到其他磁盘。** 工作区数据库和备份均未加密，请妥善保存。

| 位置 | 保存的内容 |
| --- | --- |
| 工作区中的 `workspace.sqlite` | 待办、日程、提醒、学期、课程、目录和笔记 |
| 工作区中的 `protection\` | 数据结构升级或整库替换前的保护副本。与原库在同一磁盘 |
| 手动保存的 `.pwsbackup` | 当前业务数据的完整快照，不含主题和登录启动偏好 |
| Electron 用户资料目录 | 工作区路径、启动偏好、本机界面设置和诊断日志。发生异常时可查 `workspace.log` |

- **换机或验证备份**　优先用「恢复到新目录」。选择空目录，成功后会切到新工作区，原目录保留。抽查一条待办、一节课和一篇笔记。
- **覆盖现有数据**　「替换当前工作区」会用备份内容整体替换当前数据库。确认后先生成 `before-restore-*.pwsbackup`。恢复旧快照可能再次触发快照中仍为待发的提醒。
- **从 0.1.x 或 0.2.0 升级**　先保存手动备份，从托盘完全退出旧版。首次用 0.2.1 打开时，会在升级前生成并校验 `before-upgrade-*.pwsbackup`。旧版同名排课独立保留，默认使用原来的手动时间。旧版无法直接打开升级后的数据库。如需回退，请用旧版把升级前的备份恢复到另一个空目录，升级后新增的记录需另外保留。

## 常见问题

### 出现 `esbuild … Access is denied`

如果报错包含 `[vite:esbuild-transpile] remove` 和 `Temp\esbuild-…`，先看最后一行是否指向 Windows 临时目录。大文件转换时，Node.js 和 esbuild 需要共同读写、删除临时文件。工具所在目录与用户临时目录权限不一致时，可能在最后一步失败。

当前 [Vite 配置](vite.config.mts)在 Windows 构建进程内使用项目下的 `.build-cache\vite-temp`，不改变系统的 TEMP 或 TMP。请在可写的源码根目录重新运行 `npm start`。若旧副本仍指向系统 Temp，检查是否使用了含此修复的配置。无需清空整个系统临时目录。

### Vite 构建成功后没有窗口

1. 先看托盘，已有实例时选择「打开工作台」。如果要从另一份源码重新启动，先在托盘点「完全退出」。
2. 在项目根目录运行 `npm run setup:electron`，确认运行时安装完成。若缺少模块，先补做 `npm ci`。
3. 下列命令分别显示项目依赖中的 Electron 版本，以及本机开发启动器实际选用的文件。

```powershell
node -p "require('electron/package.json').version"
node --require ./scripts/electron-dev.cjs -p "require('electron')"
```

部分 Windows 目录带有低完整性标签，导致目录中的 Electron 无法启动沙箱。可将源码放到个人目录重新安装依赖，或使用已校验的同版本独立运行时。[开发启动器](scripts/electron-dev.cjs)和桌面测试依次采用以下位置。

1. 当前终端明确指定的 `ELECTRON_OVERRIDE_DIST_PATH`。它应指向含 `electron.exe` 的目录。
2. 本机开发目录下的匹配版本。以 45.7.0、Windows x64 为例，路径为 `%LOCALAPPDATA%\PersonalWorkspace-Dev\electron-v45.7.0-win32-x64\`，应保留完整运行时和匹配的 `version` 文件。
3. 项目默认的 `node_modules\electron\dist\`。

安装版使用自带的运行时。这两种启动路径均保留 Chromium 沙箱。

### 其他问题

| 现象 | 处理方式 |
| --- | --- |
| PowerShell 报找不到 `package.json` | 运行 `Get-Location` 和 `Test-Path -LiteralPath '.\package.json'`。进入项目根目录后重试 |
| 新建时提示目录非空 | 给新工作区另选空目录。若要继续使用旧数据，选择实际包含 `workspace.sqlite` 的目录 |
| 启动时找不到上次数据 | 检查原磁盘是否已连接，核对「设置 → 当前目录」。原目录不可用时，可把备份恢复到另一个空目录 |
| 某周看不到课程 | 检查学期首周周一、当前教学周、起止周和单双周，点「全部课程」核对原始排课 |
| 保存笔记失败 | 保留当前草稿，检查工作区磁盘是否可写，点「重试保存」。放弃修改前先另存正文 |
| 没有弹出提醒 | 检查是否主动添加提醒、应用是否在托盘运行、Windows 通知是否允许，再到「提醒」查看历史 |
| 粘贴后显示待核对 | 核对节次、作息、星期和教学周。没有教师时可主动确认留空。仍无法辨认的时段可跳过后手动补录 |

## 开发与测试

主进程使用 Electron 和内置的 `node:sqlite`，渲染端使用 Vue 3、TypeScript 和 Vite。预加载脚本暴露受限的工作区接口。无需单独启动数据库、后端服务或浏览器。

### 验证改动

在项目根目录按顺序执行。桌面测试使用编译结果，修改界面后记得先构建。

```powershell
npm run typecheck
npm test
npm run build
npm run test:desktop
```

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | 检查主进程、预加载脚本和 Vue 类型 |
| `npm test` | 编译主进程，验证计划与截止日期、课程规则、笔记、提醒、迁移、备份和授权 |
| `npm run build` | 编译主进程和界面，输出到 `out/` |
| `npm run test:desktop` | 用 Playwright 在隔离配置中启动 Electron，验证待办、月历、托盘、课表、笔记和恢复 |
| `npm run dist` | 构建 Windows x64 NSIS 安装程序，输出到 `release/`，不会自动上传发行文件 |

可通过 `PWS_EXECUTABLE` 指向已安装的应用主程序进行回归，通过 `PWS_SCREENSHOTS` 保存测试截图。安装升级、登录启动、休眠唤醒和真实通知的验证方法见[验收指引](docs/ACCEPTANCE.md)。为避免覆盖个人资料，升级测试使用独立的测试工作区。

### 目录与清理

| 路径 | 用途与处理建议 |
| --- | --- |
| `src/main/`、`src/preload/`、`src/renderer/`、`src/shared/` | 桌面主进程、预加载接口、界面和共享规则 |
| `assets/`、`scripts/` | 图标、图标构建脚本和开发启动器 |
| `tests/`、`docs/` | 回归测试、使用说明、设计、截图和验收证据 |
| `node_modules/` | 本地依赖。日常保留，删除后需要重新安装 |
| `out/`、`.build-cache/`、`test-results/` | 可重新生成的编译结果、构建缓存和临时测试文件。先退出应用和测试，确认没有个人文件或需要保留的截图再清理 |
| `release/` | 本地安装程序及交付包。打包中间文件可以重新生成，历史交付包应先确认已有存档 |
| `release/archive/` | 本机整理过的历史版本，源码仓库中不包含这些二进制文件 |

用户选择的数据目录独立于以上目录。清理开发环境时，请保留自己的 `workspace.sqlite`、`protection/`、`.pwsbackup` 和导出的文档。

## 版本与资料

0.2.1 已支持按节次录课、同课多时段和粘贴周表。0.3.0 计划加入每日心得、笔记续写和折叠侧栏。待办撤销和跨页搜索将按[开发计划](docs/ROADMAP.md)分期推进。

- **试用与验收**　[0.2.1 使用说明与验收记录](docs/0.2.1.md) · [0.2.0 试用说明、性能与校验值](docs/0.2.0.md) · [验收方法](docs/ACCEPTANCE.md) · [0.1.1 历史复审](docs/REVIEW.md)
- **产品设计**　[产品需求](docs/PRD.md) · [需求问答](docs/QA.md) · [领域用语](CONTEXT.md) · [界面规范](docs/DESIGN_SYSTEM.md) · [深色笔记预览](docs/screenshots/0.2.0/notes-dark.png)
- **技术实现**　[架构和助手接口](docs/ARCHITECTURE.md) · [架构决策](docs/ARCHITECTURE.md#关键决策) · [数据库、提醒与恢复](docs/DATABASE.md)
