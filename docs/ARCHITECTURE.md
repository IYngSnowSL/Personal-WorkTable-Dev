# 架构与接口

Electron 主进程持有 SQLite 连接、主窗口、托盘、提醒调度和文件选择。Vue 3 页面经沙箱 preload 调用指定 IPC 通道。IPC 校验来源、载荷和记录状态，通过结构化结果返回可展示的错误。页面禁用 Node 集成，启用上下文隔离和沙箱。CSP 和窗口策略限制远程资源、页面跳转和新窗口。

SQLite 使用 Electron 自带的 `node:sqlite`，Windows 包与当前 Electron 一起提供运行时，开发与发行使用锁定依赖。界面和助手契约调用同一工作区服务，主程序不启用远程服务或遥测。

## 进程内接口

- 请求集中在 `workspace.request`，只接受约定的操作键。`settings`、`choose` 和 `login` 管理目录和登录启动。
- `snapshot` 查询任务、日程、提醒。`saveTask`、`saveEvent` 和 `saveReminder` 保存记录。任务可设置状态，日程和任务可删除，提醒可取消、切换已读。
- `backup` 和 `restore` 经原生文件对话框获取路径。恢复会暂停调度，数据编辑与恢复互斥。
- `workspace.changed` 通知窗口刷新。`workspace.open-entity` 打开系统通知关联的事项。

## 助手契约 V1

[`AgentWorkspaceV1`](../src/main/agent.ts) 在主进程中提供查询、任务和日程的新增/修改及事务批量写入。调用者传入受信任的授权范围，服务层逐条核对读、新增、修改资格，批量中任一操作失败时整体回滚。模型和外部调用者未来不能自行声明授权。正式接入时由适配器负责鉴权、授权管理、变更审计和协议版本协商。删除与整库替换走独立的人工确认流程。单次批量 1 到 500 项。V1 测试直接调用契约，首版安装包不注册外部端点。

## 关键决策

[工作区与快照](adr/0001-workspace-storage.md) · [计划与日程](adr/0002-planning-and-events.md) · [提醒送达语义](adr/0003-reminder-delivery.md) · [助手授权](adr/0004-agent-contract.md)

[主进程请求类型](../src/shared/model.ts)定义参数与返回值。[预加载脚本](../src/preload/index.ts)只暴露约定的请求、刷新和打开事项三个入口。[工作区管理](../src/main/workspaces.ts)持有活动连接，数据库以外的文件操作统一在主进程完成。
