# 自定义图片、视频与对话模型

入口：全局设置 → 绘画 / 视频 → 添加自定义模型 → 通用 HTTP。对话仍使用 Chat Completions 兼容模板；图片、视频也保留原有 GPT Image / Sora 模板。

## 最短使用路径

1. 粘贴服务商文档里的生成 cURL 示例，点击「识别并填入」。也可以只粘贴请求体 JSON，再填写 Base URL 和提交路径。
2. 填显示名称和 Key，核对模型 ID。常见 prompt、resolution、aspect_ratio、duration、images 等字段会建议对应画布值；quality、background 等其他参数保留为固定值。
3. 同步接口核对结果字段即可。异步接口展开「任务查询与返回结果」，勾选异步，填查询路径、任务 ID 和状态字段。可以粘贴响应 JSON 辅助识别。
4. 保存后从原有画布模型列表选用。比例、分辨率、时长仍在原有控件中选择；接口支持的选项可在高级设置调整。

示例 `/v1/image/generations` 会按原样保存，不会自动改成 `/v1/images/generations`。Base URL 与提交/查询路径直接拼接；不要在两处重复填写版本前缀。

## 参数与结果规则

- 使用下拉框绑定提示词、模型 ID、比例、分辨率、时长、参考图、首尾帧、蒙版、种子和数量；嵌套请求可在高级设置中编辑 JSON，例如 `{"input":{"text":"$prompt","images":"$images"}}`。
- 数量 `$count` 是每个画布任务 1 份，批量份数沿用画布现有任务分配，避免重复倍增。无参考图时省略参考图字段。
- `$duration` 是数字秒，`$durationText` 是秒数字符串；`$size` 按 K 分辨率与比例换算宽高，服务商要求特定尺寸时可使用固定值。
- JSON 参考图可选择 URL 或 Base64 Data URL。URL 模式对本地素材复用现有 OSS 上传；multipart 模式上传实际文件，文件字段应处于顶层。不会读取 cURL 中的本地文件路径。
- 查询支持 GET 或 POST。路径中的 `{id}` 会自动替换并编码；POST 请求体可用 `$taskId`。
- 返回路径支持点号、数字索引和 `*`，例如 `data.images.*.url`、`output.0.url`。只读取配置的媒体字段，不把计费等任意 URL 当结果。
- 图片支持 URL 和 Base64；视频使用 URL。异步成功但结果字段为空会明确报错，避免一直轮询。
- 截图中只有 `data.status` 和 `data.usage`，没有实际图片地址，因此仍需服务商完整成功响应来确定结果字段。

## 与画布的关系

配置、Key 选择、缓存设置沿用现有框架；不增加另一套配置数据库或任务调度。通用接口以独立配置 ID 识别，wire model 名称不会触发其他内置模型的专用协议。新任务历史记录提交时的协议快照，后续修改设置不会改写已提交任务的查询规则。图片/视频生成、图片参考图/蒙版、现有改图/扩图请求以及历史刷新使用这些映射；如果服务商的改图地址不同，可另建一个使用该地址的模型。

结果继续进入原有预览、历史和本地/OSS 保存流程。删除模型不删除画布或历史；再次生成前需选择现存配置。

「校验配置」只在本机检查格式，不发送可能收费的生成请求，不等同于连通性测试。实际服务商生成仍需正确的 Key 和完整响应字段。

## 范围

对话模型可选择 Chat Completions 或 Responses 兼容接口，各自保存模型 ID、Base URL 和 Key。普通对话、画布 Agent 和 Local Skill 发送时读取所选模型的协议；对话工具栏切换自定义模型的协议也会保存回该模型。旧模型未设置协议时继续沿用全局选择。Base URL 可带 `/v1`，请求会避免重复添加版本前缀。联网搜索等工具能力仍沿用已有协议选择规则。Claude / Gemini 原生协议不在此范围。

当前支持 REST POST 提交、JSON / multipart、Bearer / 自定义 Key Header / 无认证、GET / POST 轮询与声明式字段映射。不执行任意 JavaScript、cURL 命令、Shell 或供应商脚本；流式事件、专用签名和多阶段文件上传协议继续使用已有专用适配器。示例识别是建议，复杂格式可手动调整。

设计参考本地 Model-Integration 的配置与运行时分离，以及 [gpt_image_playground](https://github.com/CookSleep/gpt_image_playground) 的 submit/poll/result 声明式映射思路；没有引入其运行时或执行文档里的提示词。

## 验证

`npx vitest run src/config/customMediaProtocol.test.ts src/hooks/useGeneration/customMediaRequest.test.ts src/config/customModelTemplates.test.ts src/hooks/useGeneration/openAiImageRequestAdapter.test.ts src/hooks/useGeneration/soraGatewayRequestAdapter.test.ts`

浏览器使用隔离配置和模拟接口验证设置保存及真实生成 Hook。普通浏览器没有 Tauri/Rust 磁盘缓存能力，因此不能用它证明桌面落盘、真实 OSS 上传或真实服务商生成成功；这些需在桌面环境另测。
