# 更新日志（Changelog）

本文件记录 **Atelier Canvas** 开源仓库的重要功能更新与社区贡献。

---

## 2026-12-30 — Google 官方全模态直连 & 内置谷歌礼金显示

### 新增功能

- **Google 官方渠道全模态 API 直连（`generativelanguage.googleapis.com`）**
  - **独立 Google 渠道分组**：在绘画、视频与对话模型选择器中新增独立 `Google` 官方渠道，一键筛选并统一管理官方模型，不与第三方聚合网关串用密钥。
  - **对话与推理（10 款官方模型）**：接入 Gemini 4 Carbon / Neon / Helium / Hydrogen、Gemini 3.8 Flash / 3.5 Flash / 3.1 Pro / 3.1 Flash Lite 及 Gemma 4 31B / 26B MoE；原生支持 `x-goog-api-key`、多档思考强度（`thinkingLevel`）、Search Grounding 联网搜索、JSON 输出、原图内联及视频输入（超限自动走 Google Files API 上传）。
  - **图像生成与精修**：Nano Banana 3 / Nano Banana 2 等官方绘画模型支持视频参考输入、硬蒙版局部重绘（`BASE_IMAGE` + `MASK`）、SVG 分层导出、思考档位与透明背景设置；智能图层拆分面板同步适配 Google 官方 Key。
  - **视频生成（Omni 1.2 Flash & Veo 3.1 系列）**：
    - **Omni 1.2 Flash**：支持 Interactions API 异步任务提交与轮询、多参考图与 4K 输出；
    - **Veo 3.1 / Veo 3.1 Fast / Veo 3.1 Lite**：支持首尾帧、全能参考（`r2v`）、视频延长（`extend`）及官方流式二进制下载。
  - **一键同组同步 API Key**：在「设置 → 画布功能 → Google」中填入 Google AI Studio Key，可一键同步至全部 Google 官方模型并支持在线连通性检测。
- **内置 Google 礼金 / 赠金余额显示与同步**
  - **顶栏实时余额徽标**：新增 `GoogleBalanceBadge`，在画布顶部栏直观显示 Google Cloud / AI Studio 剩余赠金余额，支持隐私开关一键隐藏。
  - **三种同步方式**：支持桌面端内置登录读取、配套 Chrome 扩展（[`browser-extensions/google-balance/`](browser-extensions/google-balance/)，仅回传本机画布，不读取 Cookie/密码/API Key）自动同步，以及账单 CSV 导入。

### 社区共建与优化

- 合并开源后首个社区 PR [#1](https://github.com/zhengxinlan1995-code/Atelier-Canvas/pull/1)（感谢 [@fkxianzhou](https://github.com/fkxianzhou)）：彻底移除未使用的服务商预设与 401 KiB 冗余 `soullens.svg` 资源，减小前端构建产物体积，并修正预设描述文案。
- 清理 `src/features/apiAccess/README.md` 与注释中残留的旧内部参考说明。

---

## 2026-12-29 — Atelier Canvas v1.4.0 首次正式开源

- 基于 MIT 协议正式开源 **Atelier Canvas v1.4.0** 跨平台桌面创作工作室（Tauri 2 + React 18 + TypeScript + Three.js）。
- 开放无限节点画布、84 项图像/电商/空间/游戏创作工具箱、内置 PhotoCraft WASM 编辑器、3D 地形编辑器、Spine 动画实验室、灵感库与 Canvas MCP Server。
- 补全第三方开源项目 `@作者` 署名与许可声明（[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)）、赞助商致谢与界面实机展示。
