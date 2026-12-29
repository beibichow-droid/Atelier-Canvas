# 生产运行撤销

`useProductionRunUndo` 只装配既有事件、已提交 refs 和提示；`productionUndoController` 调用原有 `prepareProductionRunUndo` 并提交计划，负责定时器生命周期。不是新增通用撤销栈。

- 保留 `productionRunUndoRequested` / `productionRunUndoApplied` 契约、恢复/删除计数，以及传入 expectedRevision 时的原有二次确认规则。
- 项目加载中不消费撤销基线；卸载清理刷新定时器；延迟刷新再次核验文档会话，不刷新到另一个项目。
- 不改变历史快照算法。跨项目撤销基线归属仍需与生产运行/统一文档身份协同，不能仅凭本模块的加载和定时器保护宣称已全面隔离。
- 六个测试覆盖真实撤销计划、失败不提交、加载不消费基线、切换项目/卸载后的延迟回调和空请求。对应 App 中仅保留 hook 装配。
