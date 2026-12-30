# API 接入

设置 → 模型服务 → API 接入。服务商列表、连接配置、模型目录与模型管理独立放在此模块；设置宿主只负责导航与懒加载。界面沿用画布的下拉列表与自定义模型编辑器。

- `providerConfig.ts`：服务商类型、旧模型归组、连接继承、启停与模型模板，纯数据规则。
- `providerService.ts`：通过现有 `apiConfigManager` 提交模型变化，使用原有缓存目录 localStorage 镜像和 API 设置快照，不另建生成调度器。
- `modelDiscovery.ts`：通过现有 Tauri 网络代理 GET 模型目录，归一化响应。页面取消离开的请求并拒绝过期结果。
- `ApiAccessPane.tsx`：服务商搜索、新建、编辑、启停、删除；目录检测、批量添加、手动添加与模型编辑。
- `AddProviderDialog.tsx` / `providerCatalog.ts`：搜索预设、创建独立服务商实例、选择本地品牌图标或上传头像。

## 配置与兼容

服务商保存名称、默认协议、地址、密钥和目录路径。新模型默认继承服务商连接；模型编辑中取消勾选可设置独立地址和 Key。修改默认协议只影响新建对话模型，不改已有模型的协议或媒体模板。服务商停用时暂停其模型，恢复时保留模型原先的启用状态。

首次打开模块时，旧自定义模型按相同 URL / Key / 已保存 Key / 全局继承规则归组。保留模型 ID、协议、画布引用和凭据，并保持独立连接。已有内置模型仍由原分类页管理；自定义模型在本模块管理，画布模型菜单单独显示“自定义”页签，并按服务商筛选；默认 API 页签只显示原内置模型。

目录默认为 `/v1/models`，支持修改相对路径，地址末尾已有 `/v1` 时避免重复。检测成功仅代表模型目录可读取，不代表生成能力已验证。目录在独立窗口中搜索、按类型筛选和按厂商分组。文本模型可以批量添加；图片、视频与待分类模型进入原编辑器确认参数，不根据模型名字猜测提交协议。类别优先使用服务商元数据，缺失时按常见模型命名归类，其余列为待分类。Chat Completions / Responses、GPT Image、Sora 网关和通用 HTTP 均复用已有适配器。通用 HTTP 的字段与查询方式仍在模型编辑器中配置。

设计参考用户提供的 SoulLens 分析资料中“服务商实例 → 连接配置 → 模型”的组织方式。本模块不加载 Python 插件、不引入另一套代理进程，也不承诺支持参考项目全部供应商原生协议。密钥和缓存继续使用本项目现有存储机制。

## 服务商预设与 HTTP 原有交互

“添加服务商”左侧只显示五个入口：自定义服务商、自定义 HTTP、本地 ComfyUI、本地 Qwen 模型包、已有本地对话服务。ComfyUI、OpenAI、Anthropic 等预设服务商不再出现在这个列表里。预设资料仍留在 `providerPresets.json`，已经添加过的服务商不受影响。选择预设填入名称、连接地址、对话默认协议和 Logo；复制的是独立实例，不带凭据，也不自动导入参考模型或发送请求。对话连接优先使用预设 `operationDefaults.chat` 和对应 `endpointConfigs`，例如百炼的 compatible-mode 地址。特殊版本根路径通过已有 Chat/Agent URL 解析函数统一处理。

“自定义 HTTP”直接打开已有 `CustomModelDialog` / `CustomMediaFields`，可先粘贴 cURL/JSON，再填写提交参数、轮询和结果字段。保存模型后才创建服务商，取消不会留下空配置。在已有服务商内导入带独立地址或密钥的示例时，该模型切为独立连接，避免被服务商继承覆盖。

54 个预设中，51 个可创建连接，包括本次接入的 Gemini、Anthropic、Azure OpenAI。ComfyUI、即梦和小云雀保留资料与限制说明，专用账号/工作流不冒充通用 HTTP 接口。预设地址和 Logo 来自本地参考快照；创建连接不代表该服务商所有媒体模型已适配。

## 原生对话

`nativeChatTransport.ts` 在已有 Chat 请求入口转换原生请求和 JSON/SSE 响应。普通聊天、画布 Agent、Local Skill、Skill 创建、文本和 Agent 节点等仍使用已有工具执行、权限、任务与历史记录，不增加另一套 Agent。

- Gemini：`generateContent` / `streamGenerateContent`，`x-goog-api-key`，systemInstruction、多模态内容、函数调用与结果；通过工具调用标识保留 Gemini thoughtSignature，下一轮原样回传。
- Anthropic：`/v1/messages`，`x-api-key` 与版本头，system、多模态图片、tool_use / tool_result；SSE 映射为已有 Chat 增量。
- Azure OpenAI：默认 `/openai/v1/chat/completions`，`api-key`，模型 ID 填部署名称；也支持日期 API 版本的 `/openai/deployments/{deployment}/chat/completions`。
- 每个模型保存自己的原生协议。服务商类型是新模型默认值；修改它不自动改写已有模型。
- 保留取消信号、HTTP 错误与流中错误；未正常结束的 SSE 不作为完整成功。用量仅来自响应，不估算缓存命中。
- 原生模型不套用 OpenAI Responses 的内置联网工具。未配置原生扩展思考/grounding、账号登录或特殊音频协议；普通函数工具继续由原有 Agent 处理。
- 模型目录按协议鉴权，Gemini/Anthropic 自动读取分页；检测只验证目录，不发送收费生成请求。Azure 目录型号可能与实际部署名不同，添加后须确认部署名称。

依据：[Gemini API](https://ai.google.dev/api/generate-content)、[Anthropic 流式协议](https://platform.claude.com/docs/en/build-with-claude/streaming)、[Azure Chat API](https://learn.microsoft.com/en-us/rest/api/microsoft-foundry/azureopenai/chat)。

验证覆盖纯协议测试、实际 useChat 模拟流式请求、Canvas Agent 只读工具往返、浏览器模型菜单与目录窗口；未使用用户真实密钥调用服务商，未声称通过桌面网络环境实测。

### 参考数据来源（2026-09-21 导入的本地快照）

- `providerPresets.json`：用户提供的 `SoulLens-API接入-逆向分析/src/presets/provider-presets.json` 和 `provider-websites.json`。保留原始端点、区域、媒体路由等配置数据供对照，不运行参考脚本。
- `providerLogoFiles.json` / `logos/`：该资料的 `data/_scratch/_provider-avatar-map.json` 映射，与同目录下 `SoulLens-API-逆向/_extract/app/dist/assets/` 的品牌图标；内联图标解码为本地文件。当前保留的 58 个本地图标映射覆盖所有预设，未引入远程 favicon 请求。品牌图标归其各自权利人所有。
- 服务商地址与能力可能随提供方变化；快照不能替代其最新接口文档或真实请求验证。

## 模型目录参数与画布映射

目录仍使用服务商配置的 modelsPath，只做 GET。支持 supported_parameters、supported_endpoints / supported_endpoint_types、protocol / api_format，以及 input_schema / inputSchema / request_schema / parameters.properties。媒体接口可返回 endpoint、request.path / schema / body / format、request_example（JSON 或 cURL）、request_format、reference_mode、result_paths、poll。字段是可选扩展，不假设所有服务商都提供。

目录的 JSON Schema 对象可导入嵌套 properties、标量 enum、default / const 和 required；不展开远程 $ref、组合 Schema 或外部目录链接。无法确认的格式显示说明，缺失提交路径需要补充；cURL 仅本机解析，同源才自动使用路径，示例 Key 不进入模型凭据。

canvasUiTemplateId 独立于 templateId / customProtocol，只复用同类别模型的比例、分辨率、时长和画质控件。相近名称建议 UI，但不据此改变请求协议。customProtocol.body 决定实际字段，支持 quality / background / outputFormat 画布值；Schema 枚举用于校验及保留服务商参数大小写。真实 modelName、服务商 URL / Key 和生成写回流程保持现有路径。

目录只返回模型 ID 时，不可能从名称得到完整的提交、轮询与返回字段。使用现有 cURL / JSON 导入或手动映射补充。

回归：`npx vitest run src/features/apiAccess/modelMetadata.test.ts src/features/apiAccess/modelDiscovery.test.ts src/hooks/useGeneration/customMediaRequest.test.ts`

## 接入引导与目录容错

- 添加服务商前预览实际模型目录地址；常见完整 `/v1/chat/completions`、`/v1/responses`、`/v1/images/generations`、`/v1/images/edits`、`/v1/models` 地址整理为基础地址，保留网关前缀。地址不接受凭据、查询参数或片段。添加后直接打开模型目录，也可选择类别后手动添加。
- 主目录和分页返回即显示，不等待补充目录。补充请求单独限时 8 秒，分页最多三条并发；取消、超时、部分分页失败不会清空已显示的列表。部分原生代理无法中断底层请求时，仅结束页面等待并丢弃迟到结果。
- 标准目录 404/405 时尝试同源的版本路径变体，New API 还可使用已知的同源备用目录。401/403/429 明确显示错误，不通过其他路径掩盖认证或限流问题。公开目录不携带密钥，独立基础地址不继承全局 Key。
- 模型标注主目录、补充目录、公开目录来源，不再推断“Key 已开通”或“调用会 401”。目录来源不代表生成权限。优先识别明确输出能力，不把图片输入当成绘画输出；模型类别可在添加前修正，已保存模型显示实际配置类别。
- 对话模型可批量添加；图片和视频仍进入原有配置编辑器。保存后提示画布“自定义 → 服务商”的入口，不创建节点或调用生成接口。仅声明 Responses 的图像模型不得自动套用 Images 请求；完整 Responses 流式生图适配不属于本模块。
- 本模块不展示、估算或验证价格。补充目录中已有的定价表入口只提取模型 ID 与接口信息，不作为计费依据。
