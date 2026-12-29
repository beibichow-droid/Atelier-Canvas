# 改图执行边界

editImageExecution 是无 React 运行时依赖的异步执行器：解析原图和有序参考图、调用既有区域准备器、派发既有模型适配函数、探测首个结果、解析 OSS/本地结果。接收请求快照和 IO 端口，不接收节点数组或 React setter，不新建媒体缓存。

defaultEditImageExecutionIO 复用已有区域、尺寸探测及结果解析实现。模型选择、GPT Image 2 比例/分辨率优先级、输入框实时读取和 @引用展开继续由 UI 提交入口负责；没有复制一套模型路由。

editImageTaskOwnership 通过 WeakMap 缓存每份文档的 editImageTaskStore。该 store 只存进行中任务身份、忙碌状态、进度和不可变生成选区；不存节点数组、媒体或可持久化任务记录。useEditImageTask 通过 useSyncExternalStore 按节点 ID 订阅；相同进度不重复通知，不通知无关节点。节点虚拟化重挂载不会解除任务占用，且能同步读到当前任务快照；换项目立即清理旧任务，同 ID 旧任务的 finally 不会解除新任务占用。释放不作废已排队的成功发布。

每份文档只建立一个生命周期订阅，随文档对象存活；节点组件卸载仅清理自己的节点级监听，不取消任务。未提供文档会话的独立节点使用组件内隔离 store，不承诺跨重挂载恢复。

editImageStart 在发布之前构造历史、预览节点和连线计划，ID 与节点工厂不在 functional updater 内执行。所有 updater 再次验证文档租约；全局 OSS 保留全部历史，否则沿用 100 条上限。区域模式只创建历史，不创建整图预览。构造失败不留下半建的预览或历史条目。

执行器在每个异步阶段之后检查租约，在派发付费请求之前再次检查；模型 Promise 完成/失败后关闭进度回调，防止迟到进度改写已完成历史。失效不会物理取消已发出的网络请求。调用者必须在 finally 中释放任务占用，并负责成功/失败发布。

## 本阶段保留的职责

- InputImageNode 仍负责 UI 参数采集与调用编排；初始化委托 editImageStart，忙碌/进度/生成选区来自节点级任务订阅，不再另存三份本地状态。
- editResult 模块仍负责最终图层/预览/历史发布。
- 工具面板开关、错误文案及图层选择仍属于叶子 UI；不自动打开用户关闭的面板。图层撤销已迁到 inputImage/layerHistory 的文档级命令历史，任务快照恢复不等于所有编辑 UI 已完成迁移。
- 不承诺跨进程恢复、原生任务取消或不同项目间的生成结果自动找回。

历史、节点和连线仍使用既有独立 React setter，本模块没有宣称跨集合数据库式事务。局部结果追加已接入文档级图层命令；图层面板已独立，App 的节点状态边界已支持提交确认与冲突反馈。后续按编辑覆盖层和异步合成业务继续分离，不要把剩余 UI 状态原样打包成巨型 Hook。

验证：15 项执行器测试、5 项任务身份测试；tests/browser/edit-execution-routing.html 使用真实 React、DOM 事件与图片解码，模型/磁盘/OSS 为替身。

任务状态与初始化追加 10 + 8 项单测；tests/browser/edit-task-state.html 验证真实 React StrictMode、重挂载恢复、100 次进度更新的节点隔离、任务启动和连续事件路由。完整报告：docs/EDIT-TASK-STATE-REVIEW-2026-09-06.md。
