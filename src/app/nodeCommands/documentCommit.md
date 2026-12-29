# React 文档提交回执

useCanvasDocumentState 替换 App 原节点 useState，保留 [nodes, setNodes] 接口与稳定 setter 身份。节点数组仍是唯一事实来源；没有第二份节点 store，也没有改变项目 JSON 结构。

setNodes 额外带有模块私有 Symbol 命令端口，commitCanvasNodes 可提交纯节点变换与接收回执。React state envelope 保存 nodes 和临时回执，不向节点、settings、历史条目写入回执。无变化/冲突命令也会产生一次回执，以便解除 pending。

副作用边界：

- 命令 token 和已确认回执的清理快照在进入 updater 前生成；updater 仅生成节点数组和回执数据，不通知 store、不移动撤销游标。
- layout effect 在已提交状态上交付回执，以 token WeakSet 防止 StrictMode 重放。同批交付顺序与节点变换顺序一致。
- 下次正常节点变化或命令写入会移除已确认回执；不单独 setState 清空回执，避免为清理再渲染 App。最近一批回执可保留到下一次写入或文档组件卸载，不持久化。
- 普通 updater 仍保持原来的 Object.is 无变化行为；既有函数式 setter、直接替换数组、删除与项目打开无需改签名。
- 单个接收器异常会记录错误，但不会阻止本批其他回执交付。接收器应执行轻量、同步的内存状态更新，不做网络请求。

注意：将 setter 再包成一个新函数会丢失 Symbol 端口；需要确认语义的调用链应传递原 writer。独立组件的普通 React setter/updateNode 兼容路径仍不承诺提交确认。本能力不是跨 nodes/history/connections 的原子事务，也不为已发出模型请求提供取消。

tests/browser/edit-layer-commit.html 验证同帧冲突、无变化回执、200 项批量回执、StrictMode 去重、项目切换和普通 setter 兼容；node-commands、project-open、media-publication 回归也已改用此文档状态边界。
