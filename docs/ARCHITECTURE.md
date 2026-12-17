# 架构与接口

Electron 主进程持有 SQLite 连接、主窗口、托盘、提醒调度和文件选择。Vue 3 页面经沙箱 preload 调用指定 IPC 通道。IPC 校验来源、载荷和记录状态，通过结构化结果返回可展示的错误。页面禁用 Node 集成，启用上下文隔离和沙箱。CSP 和窗口策略限制远程资源、页面跳转和新窗口。

SQLite 使用 Electron 自带的 `node:sqlite`，Windows 包与当前 Electron 一起提供运行时，开发与发行使用锁定依赖。界面和助手契约调用同一工作区服务，主程序不启用远程服务或遥测。

## 进程内接口

- 请求集中在 `workspace.request`，只接受约定的操作键。`settings`、`choose` 和 `login` 管理目录和登录启动。
- `snapshot` 查询任务、日程、提醒。`saveTask`、`saveEvent` 和 `saveReminder` 保存记录。任务可设置状态，日程和任务可删除，提醒可取消、切换已读。
- `backup` 和 `restore` 经原生文件对话框获取路径。恢复会暂停调度，数据编辑与恢复互斥。
- `workspace.changed` 通知窗口刷新。`workspace.open-entity` 打开系统通知关联的事项。
- 每个活动数据库连接持有独立的会话标识。写入请求在主进程核对该标识，同目录替换和失败重开都会使旧标识失效。表单打开时保存当时的标识，恢复期间界面暂停交互。
- `timetable` 按需读取学期和排课规则。课表、工作台和月历共用[教学周计算](../src/shared/timetable.ts)，不批量创建日程。编辑后的课表独立刷新。
- `notes` 列出目录和笔记摘要，`note` 按需取正文，`saveNote` 用修订号防止旧草稿覆盖。主进程在退出时通过 `workspace.flush` 要求保存待写内容，收到成功回执后继续退出。Markdown 预览按需加载，禁用原始 HTML 和远程图片，公式和高亮资源随应用提供。
- 心得和笔记共用 [useDraft](../src/renderer/useDraft.ts)，先确认当前修订保存成功再切换。笔记定位信息仅保存在当前会话，恢复或切换工作区时清空。
- [项目](../src/main/projects.ts)管理资料关联。工作区[搜索](../src/main/search.ts)按分类返回摘要和目标编号，跳转时核对会话和记录。统计页从已有待办派生数值。
- [重复规则](../src/main/recurring.ts)与自动备份由主进程在应用启动、切换工作区、恢复、唤醒和每分钟检查。全局快捷键默认关闭，注册成功后通过 `workspace.capture` 打开收集框，关闭快捷键或退出应用时注销。

## 助手契约 V1

[`AgentWorkspaceV1`](../src/main/agent.ts) 在主进程中提供查询、任务和日程的新增/修改及事务批量写入。调用者传入受信任的授权范围，服务层逐条核对读、新增、修改资格，批量中任一操作失败时整体回滚。模型和外部调用者未来不能自行声明授权。正式接入时由适配器负责鉴权、授权管理、变更审计和协议版本协商。删除与整库替换走独立的人工确认流程。单次批量 1 到 500 项。V1 测试直接调用契约，首版安装包不注册外部端点。

## 关键决策

[工作区与快照](adr/0001-workspace-storage.md) · [计划与日程](adr/0002-planning-and-events.md) · [提醒送达语义](adr/0003-reminder-delivery.md) · [助手授权](adr/0004-agent-contract.md)

[主进程请求类型](../src/shared/model.ts)定义参数与返回值。[预加载脚本](../src/preload/index.ts)只暴露约定的请求、刷新、退出前保存和打开事项入口。[工作区管理](../src/main/workspaces.ts)持有活动连接，数据库以外的文件操作统一在主进程完成。助手 V1 的查询范围保持为待办、日程和提醒，未加入笔记或课表。
