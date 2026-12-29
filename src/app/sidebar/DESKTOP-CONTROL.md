# 桌面控制诊断（2026-09-05）

## 最新复测：能读窗口，交互仍未验收

- 本轮 `@oai/sky` 的 `list_apps` 成功返回正在运行的 `D:/简易版/jianyiban/src-tauri/target/debug/app.exe`，窗口标题「桥豆麻衣酱」。之前的 app-server 启动错误在本轮没有复现；本轮没有修改插件或运行时，不能把恢复归因于代码优化。
- 窗口最初处于最小化状态，按公开 API 激活并重新取得窗口后，`get_window_state({ include_screenshot: false, include_text: true })` 能读取真实画布、项目管理按钮和现有项目列表入口。
- 开启截图时报 `SetIsBorderRequired failed: 不支持此接口 (0x80004002)`。对观测到的「项目管理」按钮执行索引点击，报 `coordinate input geometry is unavailable`。
- 尝试公开键盘 Tab API 后，辅助功能焦点仍停留在窗口窗格，没有验证到按钮焦点或面板打开。因此只算**窗口发现和内容读取成功**，不能算桌面按钮、保存或生成测试成功。
- 按 computer-use 技能的可观测验证要求停止盲目输入。没有绕过工具自建 UIAutomation/helper，没有改 PATH、权限、令牌或插件二进制；项目管理的实际点击与回调在浏览器和隔离 React fixture 验证，详见 [项目面板报告](../projectPanel/README.md)。
- 后续应先修复托管截图/窗口几何兼容性，再重试同一个 Tauri 窗口的截图及可验证输入。本轮没有提交付费生成，也没有删除或覆盖真实项目。

## 前一轮历史诊断：托管启动失败

- Computer Use 插件目录存在，版本 26.901.41123；其公开 JS 入口 `@oai/sky` 可导入。
- `sky.list_apps()` 报 `failed to launch codex app-server: program not found`。重置 JavaScript 会话、重新导入并复测后错误相同。
- 本机 PowerShell 能找到 `C:/Users/zxyew/AppData/Local/OpenAI/Codex/bin/2d468d2a6f48dd72/codex.exe`；`codex --version` 返回 `codex-cli 0.153.3`，`codex app-server --help` 也成功。
- 插件依赖元数据查询没有找到这一 bundled 插件的公开发布记录。这不能证明本地插件未安装，磁盘目录和可导入入口已经证实它存在。
- 结论：此前“本机缺少运行程序”过于笼统。已排除本机完全没有 Codex CLI；故障仍在 Computer Use 托管启动链路。路径解析、宿主环境或版本衔接异常是待确认假设，不能当作已定位的根因。

官方将 app-server 定义为支持客户端集成的接口；普通 CLI 命令成功并不等于桌面控制的托管调用已成功。[App Server 文档](https://learn.chatgpt.com/docs/app-server)。官方也提醒桌面与 CLI 可能使用不同版本。[故障排查文档](https://learn.chatgpt.com/docs/reference/troubleshooting)。

## 前一轮建议（保留历史，当前阻点见上文）

1. 等本轮代码工作结束，保存其它进行中的工作，再完全退出并重新打开 Codex。此步骤用于重建托管运行时，尚不能保证修复。
2. 新会话用技能规定入口导入 `@oai/sky`，先只执行 `list_apps`。只有成功返回目标 Tauri 窗口后，才进行截图、按钮和画布交互验证。
3. 若仍是同一启动错误，通过应用反馈提交上面的版本、路径及错误摘要；不要附模型令牌、完整配置或未脱敏会话日志。进一步修复需要可用的托管运行时配置入口或应用更新，当前工具没有提供对应修改能力。

本轮没有改全局 PATH、权限、模型令牌、安全设置或插件二进制，没有自行构造桌面 helper 协议。按照 computer-use 技能的边界停止无效桌面输入，继续完成浏览器与代码回归。Tauri 原生实测仍未完成，未提交付费生成。
