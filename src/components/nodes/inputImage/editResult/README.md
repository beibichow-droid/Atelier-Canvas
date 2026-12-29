# 改图结果发布边界

editResultPublication 只负责已解析结果的历史、局部图层和整图预览节点发布，以及失败状态发布。不选择模型、不拼提示词、不处理蒙版、不执行上传，不维护第二份节点数组。

- 每次任务使用原文档租约，异步返回和 functional updater 内都检查有效性；缩略图历史回填也使用受保护的 setter。
- 历史可保留源素材被替换后完成的结果，但已删除的历史不被复活。
- 局部图层要求源媒体身份仍一致，追加到最新图层列表，不覆盖期间其他图层编辑。坐标移动不改变媒体身份。
- 整图结果和失败只更新同一开始时间、仍 pending 的预览节点，不覆盖手动替换的目标。
- ID、局部撤销快照和选择操作不在 React functional updater 中执行，避免 StrictMode 重放副作用。
- InputImageNode 已使用文档级 editImageTaskStore 控制任务归属并恢复忙碌、进度和生成选区，不再使用本地 editRunOwnership。发布不使用叶子组件的挂载身份，避免虚拟化卸载直接丢弃已发出的生成结果。

请求素材准备、模型派发、结果解析与任务初始化现已提取到 app/generation/editImage；进行中任务状态由文档会话和节点 ID 管理。InputImageNode 仍负责 UI 参数采集与调用编排。局部结果通过 layerHistory.append 记录追加的逆操作，撤销不再依赖旧组件的本地快照；选择仍属于叶子 UI。未提供该端口的调用者保留原发布路径。这不是完整文档事务，租约不物理取消已经发出的网络请求。

验证：8 项单元测试；tests/browser/edit-paste-focus.html 使用真实 React 发布，但模型与 IO 为替身，不代表原生桌面付费生成验收。
