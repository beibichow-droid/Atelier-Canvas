# Contributing to Atelier Canvas

感谢你关注并愿意参与 **Atelier Canvas** 的开源建设！

## 开发流程

1. Fork 本仓库并克隆到本地。
2. 安装依赖：
   ```bash
   npm install
   ```
3. 启动开发环境：
   ```bash
   # 完整桌面端（Tauri + Vite）
   npm run tauri dev

   # 仅前端预览
   npm run dev
   ```
4. 在提交 Pull Request 前，请确认以下检查通过：
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```

## 安全与隐私规范

- **严禁提交任何敏感信息**：包括但不限于 API Key、Bearer Token、图床 AccessKey/SecretKey、个人 Cookie、内网代理域名或本机绝对路径。
- `.env` 文件仅限本地使用，新增环境变量请同步更新 `.env.example`（只留空值与注释说明）。

## 第三方开源署名规范

如果你引入了新的第三方库、图标、字体、着色器、模型清单或提示词来源仓库，请在同一个 PR 中：

1. 保留原仓库的许可证与版权文件；
2. 在 `THIRD_PARTY_NOTICES.md` 与 `README.md` 的「第三方开源项目致谢与声明」表格中注明 `@作者`、原仓库链接及协议类型。

## 提交建议

- 尽量保持每个 PR 聚焦单一功能或修复；
- 涉及画布交互、节点状态、生成协议或 MCP 协议的改动，请补充对应的 Vitest 单元测试；
- 如有 UI 改动，欢迎在 PR 描述中附上深色与浅色主题对比截图。
