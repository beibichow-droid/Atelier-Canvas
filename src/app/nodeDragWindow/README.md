# 节点窗口拖拽会话

createNodeDragWindowSession 只拥有五个原生 window 监听及 pointer/mouse 去重记忆；useNodeDragWindowSession 对接 App 的已提交回调、dragNodeIdRef 和文档生命周期。没有节点数组、坐标草稿、rAF 或高频 React 状态，位置计算和落盘仍由原 handleCanvasMouseMove/Up 执行。

- 起手回调在 dragNodeIdRef 写入后同步 attach，不等 React dragNodeId 提交。首次状态提交不拆除已有会话，避免丢失 pointer/mouse 的 12ms 去重记忆。
- pointermove 使用捕获与 non-passive，保留触控/数位笔 buttons=0 时按 1 转发的规则。兼容鼠标释放判断继续使用 canvasTouchTarget 的原守卫。
- 画布合成 move 通过 owns 检查窗口归属；同坐标、12ms 内的兼容 mousemove 不再转发一次。新会话会清空旧去重记录。
- 外部松手、pointercancel 和 released-buttons 兜底结束时先移除监听，再调用原 release；后续兼容 mouseup 不重复完成同一手势。
- 节点叶子重挂载不结束 App 所拥有的会话。拖拽 ref 失效、文档换代、加载/销毁或 Hook 卸载会清理；文档换代只清理，不向新项目提交旧 release。卸载后的旧 attach 引用不能重新订阅。
- 没有新增 window blur 行为；应用已有失焦重置仍由原交互逻辑处理。本模块不实现多指 pointerId 仲裁或全画布拖拽事务。

验证：17 项单元测试；tests/browser/node-drag-window.html 使用真实 Hook、window 事件和 React StrictMode，测试提前挂载、重复提交、节点叶子卸载、触控兼容、窗口外释放、项目换代和卸载保护。位置提交为测试回调，非完整 Tauri 拖动链路验收。
