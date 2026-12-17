# 本仓库的 PowerShell 约定

- Windows 上优先使用用户安装的 PowerShell 7。先检查 `$env:USERPROFILE\AppData\Local\Programs\PowerShell\7\pwsh.exe`。
- 优先把该路径设为命令解释器。若工具仍启动内置版本，可显式运行 `& "$env:USERPROFILE\AppData\Local\Programs\PowerShell\7\pwsh.exe" -NoLogo -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'`，并用相同方式执行项目命令。沙箱可能重定向 `LOCALAPPDATA`。
- 路径不存在时，使用 `Get-Command pwsh.exe -All` 查找可用的新版 PowerShell 7。没有独立安装时可使用随工具提供的版本。
- 用 `(Get-Process -Id $PID).Path` 和 `$PSVersionTable.PSVersion` 确认实际执行路径和版本。无需修改系统 PATH 或用户配置。
