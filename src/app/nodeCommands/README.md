# 节点文档命令边界

本轮从 App 拆出更新、设置更新、单删 / 多删和删除前 MJ 历史保留。App 保留现有节点 / 连线 / 选择状态，未新增第二份文档 store。

## 职责与依赖

| 模块 | 职责 |
| --- | --- |
| nodePatchPlan | 纯 patch 合并；批次只建一次索引、至多复制一次节点数组；agent 展开后重新维护索引 |
| createNodePatchQueue | 稳定命令、rAF 合帧、即时交互先排空旧更新、项目租约与节点取消版本 |
| nodeDeletionPlan | 纯删除集合、存活节点共享轮询检查、撤销恢复后的清理目标选择 |
| createNodeDeletionCommands | 删除提交、一次性轮询取消 / 历史保留 / 清理编排 |
| preserveDeletedNodeHistory | 保留既有 MJ 槽位匹配与 OSS 原图规则 |
| nodeCommandPorts / defaultNodeCommandIO | 类型化依赖；React 提交、运行态、持久化、资源清理适配 |
| useCanvasNodeCommands | 稳定命令对象与挂载 / 卸载 / 项目切换连接 |

业务编排依赖显式端口，不依赖 App 或节点组件。默认 IO 延续 taskRuntimeStore、canvasDragState、nodeCleanup 和 historyPersistence，不复制这些系统的状态或资源登记逻辑。

## 保持的行为

- settings 合并、updateNode 显式 undefined 删字段、agent 展开置顶。
- updateNodeSettings 保留原有浅合并契约（显式 undefined 仍保留键），不擅自合并两个接口。
- 提示词 / 折叠 / 纯设置即时提交，普通回填走 rAF。
- 纯生成视觉写运行态；无运行态所有者的旧节点仍写 settings.progress。
- 删除清理输入 / 输出连线、单选、多选；保留共享远端任务；保留 MJ 同组完整原图历史。
- 分组删除仍由 App 的既有分组命令负责，未改变分组格式或撤销协议。

## 明确的行为修正与取舍

1. 删除是低频文档命令，以 flushSync 明确提交边界，才返回同步 boolean 回执。原实现直接在 setNodes 返回后读取 updater 内赋值，React 已有排队更新时可能得到空结果并漏做清理。IO 不放进 updater，StrictMode 重放不重复 IO。不要把此同步边界用于拖动、平移或进度 tick。
2. 按帧回填复用项目租约；换项目 / 卸载时清空队列，已经送入 React 队列的更新也检查有效性。删除使对应节点已排队更新失效。
3. 新即时编辑先提交较早排队写入，防止旧 rAF 在编辑之后覆盖新字段。
4. lazy import 完成后再读取当前节点资源占用；同 id 已恢复节点不清理。文档已切换则跳过旧清理，优先保证不误释放；这不等于解决所有跨项目资源回收。
5. 历史持久化延迟加载后读取最新 historyRef，避免用过期数组覆盖期间产生的新历史。
6. 不保证接入 updateNode 之前已经失去项目身份的外部异步调用：调用方仍须使用原项目租约。该队列只能约束“调用命令后”的生命周期。

## 验证

- 22 个新增单元测试；包含纯更新 / 调度、React 延迟执行模型与重放、共享任务、MJ 四槽历史、真实清理适配器（URL.revokeObjectURL 替身）。
- tests/browser/node-commands.html：真实 React StrictMode、CanvasNodeRenderer / NodeContent / 节点壳，8/8。
- 输入与删除使用真实组件控件；生成回传是模拟 patch，持久化 / 资源 IO 隔离。撤销验证为恢复同 id 文档快照，不是整套键盘撤销端到端。
- 没有改模型渠道、发付费请求、删除用户项目或验证 Tauri 原生 IO / FPS。

## 后续

App 外部输入适配（扩展建图、3D 截图入画布）仍有大块命令，可复用此文档入口。
InputImageNode 的导入 / 编辑 / 媒体提交职责需要独立边界。
nodeCleanup 目前有按节点 id 的全局去重表；长期撤销重建后的资源回收仍需单独梳理，不应把本轮的迟到清理保护当作完整资源租约体系。

