# 图片输入节点媒体命令

从 InputImageNode 拆出的第一阶段。保留节点现有 props 接口和 React 文档状态，不另建媒体文档 store。

## 边界

- mediaChangePlan：原图 / 缩略图 / 本地 asset / OSS 字段切换规则；延续 undefined 清理契约和音频条尺寸策略。
- mediaDocument：源媒体更新和下游参考顺序在同一个 functional setNodes 中提交；复用 upstreamInputImageMedia 的纯重映射函数。
- mediaSession：挂载生命周期、项目租约、最后一次操作和允许的媒体身份；不保存节点数组。坐标移动不使素材工作失效。
- createInputMediaCommands：普通媒体提交、本地即时预览 / 落盘回填、OSS 文件上传；失效结果不再触发旧操作的本地 fallback。
- localMediaPatch：本地缓存身份、预览、真实像素和尺寸规则；异步落盘期间手动调整的框尺寸不被覆盖。
- mediaPorts / defaultMediaIO：明确 IO 类型，复用既有上传和缓存实现，不复制缓存登记册。
- useInputImageMediaCommands：稳定命令对象，连接 React 生命周期和 App 的 GenerationDocumentSession。

文件上传清空 content 作占位时，单独保留原来的下游 URL 别名，直到有效结果或后续手动替换提交；否则上传完成后会找不到旧参考槽位。换项目 / 卸载时清空这些暂存身份。

## 兼容与限制

有 setNodes 时源媒体与下游引用原子更新；独立使用且未传 setNodes 时保留 updateNode 兼容路径。仅默认输入连线参与顺序替换，oref/sref 不改变。
保留 node.settings 合并与 OSS / 本地标记规则；没有重写文件格式、落盘协议或资源释放机制。

文件 / 历史 / 素材库拖入、浏览器文件选择、原生换图及文件 / 本地路径粘贴已接入同一媒体会话。handleEditImageUse 的结果发布已提取到相邻 editResult 模块，带文档和目标所有权校验；素材准备、模型执行与任务初始化已移至 app/generation/editImage，UI 参数采集与调用编排仍留在节点，不能声称全部图片工具的迟到请求已解决。
卸载 / 失效只拒绝 UI 与文档回填，不保证已经开始的网络上传或落盘物理终止。

动图识别完成后，上传入口再次校验当前操作身份；识别期间换图、切项目或卸载的旧操作不再创建占位或发起上传。上传占位、异步预览和失败状态在 React 真正执行更新时也校验所属操作，防止排队写入覆盖后来的素材。上传测试应等待模拟上传实际开始，再验证乱序完成或取消，不能假定调用后同步发起请求。

## 验证

16 项媒体命令单元测试：字段清理、本地 / OSS 转换、音频布局、默认参考槽位、并发写入、上传乱序 / 失败、占位别名保留、本地两阶段回填、手动尺寸、项目 / 卸载保护。
tests/browser/media-publication.html 使用生产 Hook 和真实 CanvasInputImageThumb / CanvasGenMediaThumb；IO 隔离，不写用户文件或发送模型请求。
## 文件导入

文件拖入和浏览器文件选择已接入 `createFileImportCommand`：入口只采集 File，描述 / 上传 / 读取 / 解码共享媒体操作身份；内容、自动尺寸和下游引用原子发布。`fileImportIO` 负责具体 IO，`fileImportEvents` 保留浏览器输入行为。`persistLocal` 可接收自动布局基准，避免慢缓存回填覆盖导入期间的手动尺寸。

## 历史、素材库与原生换图

- createTransferImportCommand：接收同步捕获的 JSON / File；解析、资源恢复与尺寸回填共享会话。已知历史尺寸直接提交缩略图；未知尺寸先显示，迟到探测仅在所属媒体仍有效时更新几何。
- transferMediaLayout：尺寸所有权独立于素材所有权。纯尺寸更新不重写或克隆下游参考节点。
- transferImportIO：既有历史解析器与图像 / 视频探测适配，探测成功、失败或超时都清理资源。
- nativeFileImport：对话框仅获取 checkpoint，不中断正在进行的上传；选定文件才开始替换操作。保留记忆目录、过滤器与文件路径，复用文件导入和本地缓存命令，不再用无会话保护的 500ms 延时写 node-id 缩略图。

原生换图目前以 IO 替身验证命令与 React 接线，未做 Tauri 原生对话框实机验收。最新报告：docs/ASSET-ENTRY-ARCHITECTURE-REVIEW-2026-09-06.md。

## 剪贴板入口

useInputMediaPaste 每个挂载节点只安装一次监听，从最新引用读取选中状态和命令；输入区和普通文本不被抢占。文件事件在任何异步处理前同步认领，避免多选节点重复导入。clipboardImport 同步捕获 File / 本地路径，路径读取与共享文件导入使用同一操作身份；不记录剪贴板原文。路径粘贴保留节点自定义名称；粘贴沿用现有不预先探测尺寸的规则，落盘回填仍有所有权与手动尺寸保护。

本轮追加 12 项剪贴板单测及真实 React/ClipboardEvent/FileReader 浏览器覆盖。完整验收与剩余边界见 docs/EDIT-PASTE-FOCUS-REVIEW-2026-09-06.md。
